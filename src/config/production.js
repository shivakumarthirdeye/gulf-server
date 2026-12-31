export const validateProductionEnvironment = (env = process.env) => {
  if (env.NODE_ENV !== "production") return;

  if (["true", "1", "yes", "on"].includes(
    String(env.PAYMENT_GATEWAY_BYPASS || "").trim().toLowerCase(),
  )) {
    throw new Error("PAYMENT_GATEWAY_BYPASS must be disabled in production");
  }
  const tapMode = String(env.TAP_MODE || "").trim().toLowerCase();
  if (!["live", "test"].includes(tapMode)) {
    throw new Error("TAP_MODE must be live or test in production");
  }

  for (const key of [
    "FRONTEND_URL", "USER_FRONTEND_URL", "ADMIN_FRONTEND_URL",
    "DEALER_FRONTEND_URL", "TAP_WEBHOOK_URL", "TAP_REDIRECT_URL",
  ]) {
    let url;
    try { url = new URL(env[key]); } catch {
      throw new Error(`${key} must be a valid production HTTPS URL`);
    }
    if (url.protocol !== "https:" || url.username || url.password ||
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
      throw new Error(`${key} must be a production HTTPS URL`);
    }
    if (key.endsWith("FRONTEND_URL") && url.href !== `${url.origin}/`) {
      throw new Error(`${key} must be an origin without a path, query or fragment`);
    }
  }
};
