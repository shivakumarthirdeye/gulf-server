import crypto from "crypto";

import ApiError from "../../../utils/ApiError.js";

const DEFAULT_TAP_BASE_URL = "https://api.tap.company/v2";
const THREE_DECIMAL_CURRENCIES = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);

const normalizeUrl = (value) => String(value || "").trim().replace(/\/$/, "");

const getTapSecretKey = () => {
  const secretKey = process.env.TAP_SECRET_KEY;

  if (!secretKey) {
    throw ApiError(500, "Tap secret key is not configured");
  }

  return secretKey;
};

const getTapBaseUrl = () =>
  normalizeUrl(process.env.TAP_BASE_URL || DEFAULT_TAP_BASE_URL);

const getExpectedTapMode = () =>
  String(process.env.TAP_MODE || "test")
    .trim()
    .toLowerCase();

const getTapSecretKeyMode = (secretKey = "") => {
  const normalized = String(secretKey).trim().toLowerCase();

  if (normalized.startsWith("sk_live")) {
    return "live";
  }

  if (normalized.startsWith("sk_test")) {
    return "test";
  }

  return "unknown";
};

export const validateTapConfiguration = () => {
  const secretKey = getTapSecretKey();
  const expectedMode = getExpectedTapMode();
  const keyMode = getTapSecretKeyMode(secretKey);

  if (!["live", "test"].includes(expectedMode)) {
    throw ApiError(500, "TAP_MODE/PAYMENT_MODE must be either live or test");
  }

  if (keyMode !== "unknown" && keyMode !== expectedMode) {
    // Fail at boot so live mode cannot silently run with test credentials and
    // later reject webhook signatures in hard-to-debug ways.
    throw ApiError(
      500,
      `Tap secret key mode mismatch: expected ${expectedMode}, received ${keyMode}`,
    );
  }

  return { expectedMode, keyMode };
};

const getCurrencyDecimals = (currency) =>
  THREE_DECIMAL_CURRENCIES.has(String(currency || "").toUpperCase()) ? 3 : 2;

const formatAmountForHash = (amount, currency) =>
  Number(amount || 0).toFixed(getCurrencyDecimals(currency));

const safeEqual = (left = "", right = "") => {
  const leftBuffer = Buffer.from(String(left), "utf8");
  const rightBuffer = Buffer.from(String(right), "utf8");

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const getRequiredUrl = (key) => {
  const url = process.env[key];

  if (!url) {
    throw ApiError(500, `${key} is not configured`);
  }

  return url;
};

const getTapRedirectUrl = () => {
  const configuredUrl = process.env.TAP_REDIRECT_URL;

  if (configuredUrl) {
    return configuredUrl;
  }

  const userFrontendUrl = normalizeUrl(
    process.env.USER_FRONTEND_URL || process.env.FRONTEND_URL,
  );

  if (userFrontendUrl) {
    return `${userFrontendUrl}/payment/tap/return`;
  }

  throw ApiError(500, "Tap redirect URL is not configured");
};

const buildCustomerPayload = (user) => {
  const [firstName = "GulfInCart", ...rest] = String(
    user?.fullName || user?.name || "Customer",
  )
    .trim()
    .split(/\s+/);

  return {
    first_name: firstName,
    last_name: rest.join(" ") || firstName,
    email: user?.email,
    phone: {
      country_code: String(user?.countryCode || "973").replace(/^\+/, ""),
      number: String(user?.phone || "").replace(/\D/g, ""),
    },
  };
};

const tapRequest = async ({ method, path, body, idempotencyKey = "" }) => {
  const response = await fetch(`${getTapBaseUrl()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${getTapSecretKey()}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const responseBody = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw ApiError(
      response.status,
      responseBody?.errors?.[0]?.description ||
        responseBody?.message ||
        "Tap payment request failed",
    );
  }

  return responseBody;
};

export const createTapCharge = async ({ paymentIntent, user, description }) => {
  const payload = {
    amount: paymentIntent.onlineAmount,
    currency: paymentIntent.currency,
    threeDSecure: true,
    save_card: false,
    description,
    statement_descriptor: "GulfInCart",
    metadata: {
      paymentIntentId: String(paymentIntent._id),
      paymentPublicId: paymentIntent.publicId,
      purpose: paymentIntent.purpose,
      targetModel: paymentIntent.targetModel,
      targetId: String(paymentIntent.targetId),
    },
    reference: {
      transaction: paymentIntent.publicId,
      order: paymentIntent.publicId,
    },
    receipt: {
      email: true,
      sms: false,
    },
    customer: buildCustomerPayload(user),
    source: {
      id: process.env.TAP_SOURCE_ID || "src_all",
    },
    post: {
      url: getRequiredUrl("TAP_WEBHOOK_URL"),
    },
    redirect: {
      url: getTapRedirectUrl(),
    },
  };

  const charge = await tapRequest({
    method: "POST",
    path: "/charges/",
    body: payload,
  });

  return { payload, charge };
};

export const retrieveTapCharge = async (chargeId) => {
  if (!chargeId) {
    throw ApiError(400, "Tap charge id is required");
  }

  return tapRequest({
    method: "GET",
    path: `/charges/${encodeURIComponent(chargeId)}`,
  });
};

export const createTapRefund = async ({
  chargeId,
  amount,
  currency,
  reason = "Wallet withdrawal refund",
  metadata = {},
  idempotencyKey = "",
}) => {
  if (!chargeId) {
    throw ApiError(400, "Tap charge id is required for refund");
  }

  const payload = {
    charge_id: chargeId,
    amount,
    currency,
    reason,
    metadata,
    reference: {
      merchant: idempotencyKey || metadata.withdrawalId || "",
    },
  };

  const refund = await tapRequest({
    method: "POST",
    path: "/refunds/",
    body: payload,
    idempotencyKey,
  });

  return { payload, refund };
};

export const retrieveTapRefund = async (refundId) => {
  if (!refundId) {
    throw ApiError(400, "Tap refund id is required");
  }

  return tapRequest({
    method: "GET",
    path: `/refunds/${encodeURIComponent(refundId)}`,
  });
};

export const calculateTapWebhookHash = (payload = {}) => {
  const id = payload.id || "";
  const amount = formatAmountForHash(payload.amount, payload.currency);
  const currency = payload.currency || "";
  const gatewayReference = payload.reference?.gateway || "";
  const paymentReference = payload.reference?.payment || "";
  const status = payload.status || "";
  const created = payload.transaction?.created || payload.created || "";
  const toBeHashed =
    `x_id${id}` +
    `x_amount${amount}` +
    `x_currency${currency}` +
    `x_gateway_reference${gatewayReference}` +
    `x_payment_reference${paymentReference}` +
    `x_status${status}` +
    `x_created${created}`;

  return crypto
    .createHmac("sha256", getTapSecretKey())
    .update(toBeHashed)
    .digest("hex");
};

export const verifyTapWebhookHash = ({ payload, receivedHash }) => {
  const computedHash = calculateTapWebhookHash(payload);
  const isValid = Boolean(receivedHash) && safeEqual(computedHash, receivedHash);

  if (!isValid) {
    const { expectedMode, keyMode } = validateTapConfiguration();

    console.error("[tap:webhook-signature-invalid]", {
      expectedMode,
      keyMode,
      chargeId: payload?.id || payload?.charge_id || "",
      status: payload?.status || "",
      hasReceivedHash: Boolean(receivedHash),
    });
  }

  return {
    computedHash,
    isValid,
  };
};
