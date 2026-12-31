import { buildInvoicePricingSnapshot } from "./invoice.service.js";
import crypto from "crypto";
import mongoose from "mongoose";

import ApiError from "../../utils/ApiError.js";
import Advertisement from "../advertisement/advertisement.model.js";
import { ensureBundleAdvertisementSlotsService } from "../advertisement/advertisement.service.js";
import Dealer from "../dealer/dealer.model.js";
import { generateDealerApplicationId } from "../dealer/dealerApplicationId.service.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import ListingPlanPurchase from "../listingPlanPurchase/listingPlanPurchase.model.js";
import SubscriptionPlan from "../subscriptionPlan/subscriptionPlan.model.js";
import User from "../user/user.model.js";
import UserSubscription, {
  USER_SUBSCRIPTION_SOURCES,
} from "../userSubscription/userSubscription.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import {
  captureWalletPaymentHoldService,
  getOrCreateWalletService,
  holdWalletForPaymentService,
  processTapRefundWebhookService,
  releaseWalletPaymentHoldService,
} from "../wallet/wallet.service.js";
import {
  PAYMENT_EVENT_STATUSES,
  PAYMENT_PROVIDERS,
  PAYMENT_PURPOSES,
  PAYMENT_STATUSES,
} from "./payment.constants.js";
import { PaymentEvent, PaymentIntent } from "./payment.model.js";
import {
  createTapCharge,
  retrieveTapCharge,
  verifyTapWebhookHash,
} from "./providers/tap.provider.js";
import {
  notifySafely,
  sendAdvertisementSubmittedNotification,
  sendBusinessProfileSubmittedNotification,
  sendPaymentStatusNotification,
  sendSubscriptionActivatedNotification,
} from "../notifications/notification.service.js";
import {
  addOfferDays,
  getDealerSubscriptionCycleEndDate,
  getOfferDays,
  initializeDealerSubscriptionCycle,
} from "../dealerSubscription/dealerSubscription.utils.js";
import { assertPlanCountryActiveForUser } from "../subscriptionPlan/subscriptionPlan.countryPricing.js";

const PAYMENT_EXPIRY_MINUTES = 30;
const DEALER_LISTING_MAX_PHOTOS = 20;
const DEALER_LISTING_MAX_VIDEOS = 1;
const SUCCESSFUL_TAP_STATUSES = new Set(["CAPTURED"]);
const FAILED_TAP_STATUSES = new Set([
  "ABANDONED",
  "CANCELLED",
  "DECLINED",
  "FAILED",
  "RESTRICTED",
  "TIMEDOUT",
  "VOID",
]);
const PLAN_AD_BENEFIT_TYPES = {
  HOME_PAGE_BANNER: "HOMEPAGE_BANNER",
  LISTING_BANNER: "LISTING_BANNER",
  SMALL_ADVERTISEMENT_SPACE: "SMALL_ADS_SPACE",
};
const RENEWABLE_DEALER_SUBSCRIPTION_STATUSES = ["ACTIVE", "EXPIRED"];

const roundMoney = (value) => Number(Number(value || 0).toFixed(3));

const FREE_PLAN_UNAVAILABLE_MESSAGE = "Free Plan is unavailable";

const isPaymentGatewayBypassEnabled = () =>
  ["true", "1", "yes", "on"].includes(
    String(process.env.PAYMENT_GATEWAY_BYPASS || "").trim().toLowerCase(),
  );

const buildBypassTapCharge = (paymentIntent) => ({
  id: `BYPASS-${paymentIntent.publicId}`,
  status: "CAPTURED",
  amount: paymentIntent.onlineAmount,
  currency: paymentIntent.currency,
  metadata: {
    paymentIntentId: String(paymentIntent._id),
    paymentPublicId: paymentIntent.publicId,
    bypass: true,
  },
  response: {
    code: "BYPASS",
    message: "Payment gateway bypass enabled",
  },
});

const getNestedValue = (source, path) =>
  path.split(".").reduce((value, key) => value?.[key], source);

const getTapFailureReason = (charge) => {
  const fields = [
    "response.message",
    "response.description",
    "response.code",
    "acquirer.response.message",
    "acquirer.response.code",
    "gateway.response.message",
    "gateway.response.code",
    "source.response.message",
    "source.response.code",
    "transaction.message",
    "status",
  ];

  const parts = fields
    .map((path) => getNestedValue(charge, path))
    .map((value) => String(value || "").trim())
    .filter(Boolean);

  const reason = Array.from(new Set(parts)).join(" | ");
  return reason || "Payment failed";
};

const logTapFailure = ({ context, charge, reason }) => {
  console.warn("[tap:payment-failed]", {
    context,
    chargeId: charge?.id || "",
    status: charge?.status || "",
    reason,
    response: charge?.response || null,
    acquirerResponse: charge?.acquirer?.response || null,
    gatewayResponse: charge?.gateway?.response || null,
    sourceResponse: charge?.source?.response || null,
  });
};

const normalizeEmail = (value = "") => String(value || "").trim().toLowerCase();
const normalizePhone = (value = "") => String(value || "").replace(/[^\d+]/g, "").trim();
const getPhoneVariants = (value = "") =>
  Array.from(new Set([String(value || "").trim(), normalizePhone(value)].filter(Boolean)));

const buildFreeListingIdentityFilters = ({ userId, user }) => {
  const filters = [{ user: userId }];
  const email = normalizeEmail(user?.email);
  const phoneVariants = getPhoneVariants(user?.phone);

  if (email) {
    filters.push({ userEmailSnapshot: email });
  }

  if (user?.countryCode && phoneVariants.length) {
    filters.push({
      userCountryCodeSnapshot: user.countryCode,
      userPhoneSnapshot: { $in: phoneVariants },
    });
  }

  return filters;
};

const buildLegacyFreeUserQuery = (user) => {
  const filters = [];
  const email = normalizeEmail(user?.email);
  const phoneVariants = getPhoneVariants(user?.phone);

  if (email) {
    filters.push({ email });
  }

  if (user?.countryCode && phoneVariants.length) {
    filters.push({
      countryCode: user.countryCode,
      phone: { $in: phoneVariants },
    });
  }

  return filters.length ? { $or: filters } : { _id: user?._id };
};

const FINALIZABLE_PAYMENT_STATUSES = [
  PAYMENT_STATUSES.CREATED,
  PAYMENT_STATUSES.REQUIRES_ACTION,
];

const TERMINAL_PAYMENT_STATUSES = [
  PAYMENT_STATUSES.CAPTURED,
  PAYMENT_STATUSES.FAILED,
  PAYMENT_STATUSES.CANCELLED,
  PAYMENT_STATUSES.EXPIRED,
];

const dispatchPaymentNotification = (task, context) => {
  // Payment finalization should not wait on email/push/SMS delivery; the same
  // notification task is still sent, just outside the critical response path.
  void notifySafely(task, context);
};

const wait = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const isRetryablePaymentTransactionError = (error) =>
  error?.hasErrorLabel?.("TransientTransactionError") ||
  error?.code === 112 ||
  /Write conflict|finalization is still in progress/i.test(error?.message || "");

const retryPaymentTransaction = async (operation, attempts = 5) => {
  let lastError = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (!isRetryablePaymentTransactionError(error) || attempt === attempts) {
        throw error;
      }

      await wait(250 * attempt);
    }
  }

  throw lastError;
};

const claimPaymentIntentForFinalization = async ({
  paymentIntentId,
  session,
}) => {
  const claimedIntent = await PaymentIntent.findOneAndUpdate(
    {
      _id: paymentIntentId,
      status: { $in: FINALIZABLE_PAYMENT_STATUSES },
    },
    {
      // This lightweight processing marker prevents webhook and return-page
      // requests from running the business side effects at the same time.
      $set: { status: PAYMENT_STATUSES.INITIATED },
    },
    { returnDocument: "after", session },
  );

  if (claimedIntent) {
    return { paymentIntent: claimedIntent, alreadyFinalized: false };
  }

  const existingIntent = await PaymentIntent.findById(paymentIntentId).session(
    session,
  );

  return { paymentIntent: existingIntent, alreadyFinalized: true };
};

const generatePaymentPublicId = () =>
  `PAY-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`.toUpperCase();

const generateDealerSubscriptionId = () =>
  `SUB-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`.toUpperCase();

const getPaymentCurrency = (currency = "") =>
  String(currency || process.env.PAYMENT_DEFAULT_CURRENCY || "BHD").trim().toUpperCase();

const sanitizePaymentIntent = (intent) => ({
  id: intent.publicId,
  provider: intent.provider,
  purpose: intent.purpose,
  status: intent.status,
  providerStatus: intent.providerStatus,
  amount: intent.amount,
  walletAmount: intent.walletAmount,
  onlineAmount: intent.onlineAmount,
  currency: intent.currency,
  redirectUrl: intent.redirectUrl,
  targetModel: intent.targetModel,
  targetId: intent.targetId,
  paidAt: intent.paidAt,
  failureReason: intent.failureReason,
  metadata: intent.metadata || {},
});

const normalizePaymentMethod = (method) => {
  const normalized = String(method || "card").trim().toUpperCase();

  if (normalized === "WALLET") {
    return "WALLET";
  }

  return "CARD";
};

const getPaymentMethodFromIntent = (paymentIntent) =>
  paymentIntent.provider === PAYMENT_PROVIDERS.ADMIN
    ? "ADMIN_GRANT"
    :
  paymentIntent.walletAmount > 0 && paymentIntent.onlineAmount > 0
    ? "MIXED"
    : paymentIntent.walletAmount > 0
      ? "WALLET"
      : "CARD";

const getPlanNameSnapshot = (snapshotValue, plan, fallback = "Subscription") =>
  String(snapshotValue || plan?.planName || fallback).trim() || fallback;

const parseDurationDays = (duration) => {
  const days = Number(String(duration || "").match(/\d+/)?.[0]);
  return Number.isFinite(days) && days > 0 ? days : null;
};

const getBusinessPlanActivationWindow = ({
  approvedAt,
  durationDays,
  launchOfferEnabled,
  launchOfferFreeMonths,
  launchOfferFirstPurchaseOnly,
  previousPurchaseCount,
}) => {
  const startDate = new Date(approvedAt);
  const baseDays = Number(durationDays || 30);
  let endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + baseDays);

  const launchOfferApplied =
    Boolean(launchOfferEnabled) &&
    Number(launchOfferFreeMonths || 0) > 0 &&
    (!launchOfferFirstPurchaseOnly || previousPurchaseCount === 0);

  if (launchOfferApplied) {
    endDate = addOfferDays(endDate, getOfferDays(launchOfferFreeMonths));
  }

  return { startDate, endDate, launchOfferApplied };
};

const isIndividualListingPlan = (plan) =>
  !plan?.isAddOn &&
  (plan.planType === "INDIVIDUAL_LISTING" ||
    ["CARS_BIKES", "COMMERCIAL_VEHICLES", "HEAVY_EQUIPMENT"].includes(plan.category));

const isFreeIndividualListingPlan = (plan) =>
  isIndividualListingPlan(plan) && getPlanPriceSnapshot(plan).finalPrice <= 0;

const getPlanPriceSnapshot = (plan) => {
  const tier = plan.pricingTiers?.[0] || {};
  const basePrice = roundMoney(plan.basePrice ?? tier.basePrice ?? tier.price ?? 0);
  const vatEnabled = basePrice > 0 && Boolean(plan.vatEnabled ?? tier.vatEnabled);
  const vatPercentage = vatEnabled ? Number(plan.vatPercentage ?? tier.vatPercentage ?? 0) : 0;
  const taxName = String(plan.taxName ?? tier.taxName ?? "VAT").trim() || "VAT";
  const vatAmount = vatEnabled
    ? roundMoney(plan.vatAmount ?? tier.vatAmount ?? basePrice * (vatPercentage / 100))
    : 0;
  const finalPrice = roundMoney(plan.finalPrice ?? tier.finalPrice ?? tier.price ?? basePrice + vatAmount);

  return {
    basePrice,
    vatEnabled,
    vatPercentage,
    taxName,
    vatAmount,
    finalPrice,
  };
};

const buildUserSubscriptionPayload = ({
  userId,
  plan,
  price,
  paymentIntent = null,
  walletTransaction = null,
}) => ({
  user: userId,
  plan: plan._id,
  category: plan.category,
  isAddOn: plan.isAddOn,
  promotionTypeSnapshot: plan.promotionType || "NONE",
  planNameSnapshot: plan.planName,
  listingDurationSnapshot: plan.listingDuration,
  maxPhotosSnapshot: plan.maxPhotos,
  maxVideosSnapshot: plan.maxVideos,
  activeListingCountSnapshot: plan.activeListingCount,
  validityDaysSnapshot: parseDurationDays(plan.listingDuration),
  homepageBannerSnapshot: plan.homepageBanner,
  listingBannerSnapshot: plan.listingBanner,
  smallAdsSpaceSnapshot: plan.smallAdsSpace,
  featuresSnapshot: plan.features,
  pricePaid: price,
  currency: plan.currency || "BHD",
  paymentMethod: paymentIntent
    ? getPaymentMethodFromIntent(paymentIntent)
    : price > 0
      ? "CARD"
      : "CARD",
  walletAmountUsed: paymentIntent?.walletAmount || 0,
  onlineAmountPaid: paymentIntent?.onlineAmount || 0,
  walletTransaction: walletTransaction?._id || null,
  paymentIntent: paymentIntent?._id || null,
  paymentReference:
    paymentIntent?.providerChargeId ||
    walletTransaction?.transactionId ||
    (price <= 0 ? "FREE_PLAN" : ""),
  status: "ACTIVE",
});

const normalizeObjectIdStrings = (values = []) =>
  Array.from(
    new Set(
      (Array.isArray(values) ? values : [])
        .map((value) => String(value || "").trim())
        .filter((value) => mongoose.Types.ObjectId.isValid(value)),
    ),
  );

const normalizeAdvertisementSelection = (selection = {}) =>
  Object.fromEntries(
    Object.keys(PLAN_AD_BENEFIT_TYPES).map((category) => [
      category,
      normalizeObjectIdStrings(selection?.[category] || []),
    ]),
  );

const attachBulkDraftsToSubscription = async ({
  userId,
  planId,
  subscriptionId,
  draftListingIds = [],
  session = null,
}) => {
  const normalizedDraftIds = normalizeObjectIdStrings(draftListingIds);

  if (!normalizedDraftIds.length) {
    return { matchedCount: 0, modifiedCount: 0 };
  }

  return VehicleListing.updateMany(
    {
      _id: { $in: normalizedDraftIds },
      owner: userId,
      subscriptionUsed: planId,
      isBulkListing: true,
      status: "DRAFT",
      isDeleted: false,
    },
    {
      $set: {
        subscriptionUsed: subscriptionId,
      },
    },
    { session },
  );
};

const isBulkListingPricingComplete = (listing) => {
  if (listing.listingType === "RENT") {
    const rental = listing.pricing?.rentalPrices || {};
    return Boolean(rental.daily || rental.weekly || rental.monthly);
  }

  return Boolean(listing.pricing?.price);
};

const validatePaidBulkDraftForSubmit = (listing) => {
  if (!listing.vehicleInfo?.title) {
    throw ApiError(400, `Draft listing #${listing.listingId} is missing a listing title`);
  }
  if (!isBulkListingPricingComplete(listing)) {
    throw ApiError(400, `"${listing.vehicleInfo.title}" is missing a price`);
  }
  if (!listing.media?.featuredImage) {
    throw ApiError(400, `"${listing.vehicleInfo.title}" is missing a featured image`);
  }
  if (!listing.location?.country) {
    throw ApiError(400, `"${listing.vehicleInfo.title}" is missing a location`);
  }
};

const assertBulkDraftsReadyForPurchase = async ({
  userId,
  plan,
  addOnPlanIds = [],
  draftListingIds = [],
}) => {
  const normalizedDraftIds = normalizeObjectIdStrings(draftListingIds);

  if (!normalizedDraftIds.length || plan.category !== "BULK_LISTING" || plan.isAddOn) {
    return;
  }

  const drafts = await VehicleListing.find({
    _id: { $in: normalizedDraftIds },
    owner: userId,
    subscriptionUsed: plan._id,
    isBulkListing: true,
    status: "DRAFT",
    isDeleted: false,
  });

  if (drafts.length !== normalizedDraftIds.length) {
    throw ApiError(400, "One or more bulk draft listings are no longer available");
  }

  drafts.forEach(validatePaidBulkDraftForSubmit);

  const selectedBumpCount = drafts.filter((draft) => draft.bumpToTop?.isActive).length;
  if (!selectedBumpCount) {
    return;
  }

  const bumpAddOnPlan = await SubscriptionPlan.findOne({
    _id: { $in: normalizeObjectIdStrings(addOnPlanIds) },
    category: "BULK_LISTING",
    status: "ACTIVE",
    isAddOn: true,
    promotionType: "BUMP_TO_TOP",
  });

  if (!bumpAddOnPlan) {
    throw ApiError(400, "Bump to Top add-on is required for selected bulk listings");
  }

  const bumpLimit = bumpAddOnPlan.activeListingCount;
  if (bumpLimit !== null && bumpLimit !== undefined && selectedBumpCount > bumpLimit) {
    throw ApiError(403, "Bump to Top can be applied to the allowed number of vehicles only");
  }
};

const applyBulkPromotionSnapshot = (listing) => {
  const bumpActive = Boolean(listing.bumpToTop?.isActive);
  listing.promotions = {
    ...(listing.promotions || {}),
    isBumpedToTop: bumpActive,
    bumpToTop: bumpActive
      ? {
          isActive: true,
          source: "ADD_ON",
          planId: null,
          subscriptionId: listing.bumpToTop?.subscriptionId || null,
          activatedAt: listing.bumpToTop?.activatedAt || listing.submittedAt || new Date(),
          expiresAt: null,
        }
      : {
          isActive: false,
          source: "",
          planId: null,
          subscriptionId: null,
          activatedAt: null,
          expiresAt: null,
        },
  };
};

const submitPaidBulkDraftsForReview = async ({
  userId,
  subscription,
  addOnSubscriptions = [],
  draftListingIds = [],
  session,
}) => {
  const normalizedDraftIds = normalizeObjectIdStrings(draftListingIds);

  if (!normalizedDraftIds.length) {
    return { submittedCount: 0 };
  }

  const drafts = await VehicleListing.find({
    _id: { $in: normalizedDraftIds },
    owner: userId,
    subscriptionUsed: subscription._id,
    isBulkListing: true,
    status: "DRAFT",
    isDeleted: false,
  }).session(session);

  if (!drafts.length) {
    return { submittedCount: 0 };
  }

  drafts.forEach(validatePaidBulkDraftForSubmit);

  const selectedBumpDrafts = drafts.filter((draft) => draft.bumpToTop?.isActive);
  if (selectedBumpDrafts.length) {
    const bumpAddOn = addOnSubscriptions.find((subscriptionDoc) =>
      isBumpToTopAddOn(subscriptionDoc)
    );

    if (!bumpAddOn) {
      throw ApiError(400, "Bump to Top add-on is not active for this bulk package");
    }

    const maxUses = bumpAddOn.activeListingCountSnapshot;
    const remaining =
      maxUses === null || maxUses === undefined
        ? selectedBumpDrafts.length
        : maxUses - bumpAddOn.listingsUsed;

    if (remaining < selectedBumpDrafts.length) {
      throw ApiError(403, "This Bump to Top add-on has already been used on its allowed number of listings");
    }

    bumpAddOn.listingsUsed += selectedBumpDrafts.length;
    if (maxUses !== null && maxUses !== undefined && bumpAddOn.listingsUsed >= maxUses) {
      bumpAddOn.status = "EXHAUSTED";
    }
    await bumpAddOn.save({ session });

    selectedBumpDrafts.forEach((draft) => {
      draft.bumpToTop = {
        isActive: true,
        subscriptionId: bumpAddOn._id,
        activatedAt: new Date(),
      };
    });
  }

  for (const draft of drafts) {
    draft.status = "PENDING_REVIEW";
    draft.subscriptionUsed = subscription._id;
    draft.submittedAt = new Date();
    draft.currentStep = 11;
    applyBulkPromotionSnapshot(draft);
    await draft.save({ session });
  }

  return { submittedCount: drafts.length };
};

const buildListingPlanPurchasePayload = ({
  userId,
  listingId,
  plan,
  user = null,
  paymentIntent = null,
  walletTransaction = null,
}) => {
  const price = getPlanPriceSnapshot(plan);

  return {
    user: userId,
    listing: listingId,
    plan: plan._id,
    category: plan.category,
    planNameSnapshot: plan.planName,
    listingDurationSnapshot: plan.listingDuration,
    maxPhotosSnapshot: plan.maxPhotos,
    maxVideosSnapshot: plan.maxVideos,
    visibilitySnapshot: plan.visibility,
    hasFeaturedListingSnapshot: Boolean(plan.hasFeaturedListing),
    hasAutomaticListingRefreshSnapshot: Boolean(plan.hasAutomaticListingRefresh),
    hasWhatsappPhoneEnquiriesSnapshot: plan.hasWhatsappPhoneEnquiries !== false,
    requiresAdminApprovalSnapshot: plan.requiresAdminApproval !== false,
    basePrice: price.basePrice,
    vatEnabled: price.vatEnabled,
    vatPercentage: price.vatPercentage,
    taxName: price.taxName,
    vatAmount: price.vatAmount,
    finalPrice: price.finalPrice,
    currency: plan.currency || "BHD",
    isFreePlan: price.finalPrice <= 0,
    userCountryIsoSnapshot: user?.countryIso || "",
    userCountryCodeSnapshot: user?.countryCode || "",
    userPhoneSnapshot: normalizePhone(user?.phone),
    userEmailSnapshot: normalizeEmail(user?.email),
    paymentMethod: paymentIntent ? getPaymentMethodFromIntent(paymentIntent) : "CARD",
    walletAmountUsed: paymentIntent?.walletAmount || 0,
    onlineAmountPaid: paymentIntent?.onlineAmount || price.finalPrice,
    walletTransaction: walletTransaction?._id || null,
    paymentIntent: paymentIntent?._id || null,
    paymentReference:
      paymentIntent?.providerChargeId ||
      walletTransaction?.transactionId ||
      (price.finalPrice <= 0 ? "FREE_LISTING_PLAN" : ""),
    status: "PAID",
  };
};

const inferListingPurchasePromotionType = (purchase) =>
  purchase?.hasFeaturedListingSnapshot
    ? "FEATURED_LISTING"
    : "NONE";

const LISTING_PROMOTION_TYPES = Object.freeze({
  BUMP_TO_TOP: "BUMP_TO_TOP",
  HOMEPAGE_FEATURED: "HOMEPAGE_FEATURED",
});

const isHomepageFeaturedAddOn = (addOn = {}) =>
  addOn.promotionTypeSnapshot === LISTING_PROMOTION_TYPES.HOMEPAGE_FEATURED ||
  /homepage/i.test(addOn.planNameSnapshot || "");

const isBumpToTopAddOn = (addOn = {}) =>
  addOn.promotionTypeSnapshot === LISTING_PROMOTION_TYPES.BUMP_TO_TOP ||
  /bump/i.test(addOn.planNameSnapshot || "");

const emptyListingPromotionDetail = () => ({
  isActive: false,
  source: "",
  planId: null,
  subscriptionId: null,
  activatedAt: null,
  expiresAt: null,
});

const buildListingAddOnPromotionDetail = ({ listing, purchase, addOn }) => ({
  isActive: true,
  source: "ADD_ON",
  planId: addOn.planId || null,
  subscriptionId: addOn.subscriptionId || null,
  activatedAt:
    listing.submittedAt ||
    purchase.purchasedAt ||
    purchase.createdAt ||
    listing.createdAt ||
    new Date(),
  expiresAt: null,
});

const buildListingSnapshotFromPurchase = (purchase) => ({
  planId: purchase.plan || null,
  planNameSnapshot: purchase.planNameSnapshot,
  listingDurationSnapshot: purchase.listingDurationSnapshot,
  maxPhotosSnapshot: purchase.maxPhotosSnapshot,
  maxVideosSnapshot: purchase.maxVideosSnapshot,
  priceSnapshot: purchase.finalPrice,
  basePriceSnapshot: purchase.basePrice,
  vatEnabledSnapshot: Boolean(purchase.vatEnabled),
  vatPercentageSnapshot: purchase.vatPercentage,
  taxNameSnapshot: purchase.taxName || "VAT",
  vatAmountSnapshot: purchase.vatAmount,
  finalPriceSnapshot: purchase.finalPrice,
  hasFeaturedListingSnapshot: Boolean(purchase.hasFeaturedListingSnapshot),
  promotionTypeSnapshot: inferListingPurchasePromotionType(purchase),
});

const syncListingToPaidPurchase = async ({ listing, purchase, session = null }) => {
  const addOns = Array.isArray(listing.addOns) ? listing.addOns : [];
  const featuredAddOn = addOns.find(isHomepageFeaturedAddOn);
  const bumpAddOn = addOns.find(isBumpToTopAddOn);

  listing.listingPlanPurchase = purchase._id;
  listing.subscriptionUsed = null;
  listing.planLimitsSnapshot = buildListingSnapshotFromPurchase(purchase);
  listing.resubmissionPaymentRequired = false;
  listing.promotions = {
    isFeatured: Boolean(featuredAddOn),
    isBumpedToTop: Boolean(bumpAddOn),
    featured: featuredAddOn
      ? buildListingAddOnPromotionDetail({ listing, purchase, addOn: featuredAddOn })
      : emptyListingPromotionDetail(),
    bumpToTop: bumpAddOn
      ? buildListingAddOnPromotionDetail({ listing, purchase, addOn: bumpAddOn })
      : emptyListingPromotionDetail(),
  };
  await listing.save({ session });
};

const assertChargeMatchesIntent = ({ charge, paymentIntent }) => {
  const chargeAmount = roundMoney(charge.amount);

  if (!paymentIntent.providerChargeId && charge.id) {
    paymentIntent.providerChargeId = charge.id;
  }

  if (charge.id !== paymentIntent.providerChargeId) {
    throw ApiError(400, "Tap charge does not match this payment");
  }

  if (charge.currency !== paymentIntent.currency) {
    throw ApiError(400, "Tap charge currency mismatch");
  }

  if (chargeAmount !== roundMoney(paymentIntent.onlineAmount)) {
    throw ApiError(400, "Tap charge amount mismatch");
  }
};

const syncTapChargeSnapshotToIntent = ({ paymentIntent, charge }) => {
  if (!charge) {
    return;
  }

  if (charge.id && !paymentIntent.providerChargeId) {
    paymentIntent.providerChargeId = charge.id;
  }

  paymentIntent.providerStatus = charge.status || paymentIntent.providerStatus;
  paymentIntent.providerResponse = charge;
};

const findPaymentIntentForCharge = async (charge) => {
  const metadataIntentId = charge?.metadata?.paymentIntentId;

  if (metadataIntentId && mongoose.Types.ObjectId.isValid(metadataIntentId)) {
    const intent = await PaymentIntent.findById(metadataIntentId);

    if (intent) {
      return intent;
    }
  }

  return PaymentIntent.findOne({
    provider: PAYMENT_PROVIDERS.TAP,
    providerChargeId: charge.id,
  });
};

const releaseHeldWalletIfNeeded = async ({ paymentIntent, session }) => {
  if (paymentIntent.walletAmount <= 0 || paymentIntent.walletTransaction) {
    return null;
  }

  return releaseWalletPaymentHoldService({
    userId: paymentIntent.user,
    amount: paymentIntent.walletAmount,
    sourceAllocations: paymentIntent.metadata?.walletSourceAllocations || [],
    session,
  });
};

const markAdvertisementPaymentFailed = async ({
  advertisementId,
  paymentIntent,
  reason,
  session,
}) => {
  await Advertisement.findByIdAndUpdate(
    advertisementId,
    {
      paymentStatus: "FAILED",
      status: "DRAFT",
      paymentReference: paymentIntent.publicId,
      paidAt: null,
    },
    { session },
  );

  paymentIntent.status = PAYMENT_STATUSES.FAILED;
  paymentIntent.failureReason = reason || "Payment failed";
  await paymentIntent.save({ session });
};

const finalizeAdvertisementPayment = async ({ paymentIntent, charge }) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const { paymentIntent: lockedIntent, alreadyFinalized } =
      await claimPaymentIntentForFinalization({
        paymentIntentId: paymentIntent._id,
        session,
      });

    if (!lockedIntent) {
      throw ApiError(404, "Payment intent not found");
    }

    if (alreadyFinalized) {
      await session.commitTransaction();
      return lockedIntent;
    }

    const advertisement = await Advertisement.findOne({
      _id: lockedIntent.targetId,
      createdByUser: lockedIntent.user,
      isDeleted: false,
    }).session(session);

    if (!advertisement) {
      throw ApiError(404, "Advertisement not found for payment");
    }

    syncTapChargeSnapshotToIntent({ paymentIntent: lockedIntent, charge });

    if (SUCCESSFUL_TAP_STATUSES.has(charge.status)) {
      let walletPayment = null;

      if (lockedIntent.walletAmount > 0 && !lockedIntent.walletTransaction) {
        walletPayment = await captureWalletPaymentHoldService({
          userId: lockedIntent.user,
          amount: lockedIntent.walletAmount,
          type: "PAYMENT",
          referenceModel: "PaymentIntent",
          referenceId: lockedIntent._id,
          description: `Advertisement payment for ${advertisement.advertisementId}`,
          metadata: {
            paymentIntent: lockedIntent.publicId,
            tapChargeId: charge.id,
            advertisementObjectId: String(advertisement._id),
            advertisementId: advertisement.advertisementId,
            totalAmount: lockedIntent.amount,
            walletAmountUsed: lockedIntent.walletAmount,
            onlineAmountPaid: lockedIntent.onlineAmount,
            walletSourceAllocations:
              lockedIntent.metadata?.walletSourceAllocations || [],
          },
          session,
        });

        lockedIntent.walletTransaction = walletPayment?.transaction?._id || null;
      }

      const isBundleParentAdvertisement =
        advertisement.packageType === "BUNDLE" && !advertisement.bundleParentAdvertisement;

      advertisement.paymentStatus = "PAID";
      advertisement.status = isBundleParentAdvertisement ? "DRAFT" : "PENDING";
      advertisement.paymentMethod =
        lockedIntent.provider === PAYMENT_PROVIDERS.ADMIN
          ? "ADMIN"
          : lockedIntent.walletAmount > 0 && lockedIntent.onlineAmount > 0
          ? "MIXED"
          : lockedIntent.walletAmount > 0
            ? "WALLET"
            : "CARD";
      advertisement.walletAmountUsed = lockedIntent.walletAmount;
      advertisement.onlineAmountPaid = lockedIntent.onlineAmount;
      advertisement.paymentReference = [
        lockedIntent.walletTransaction ? "WALLET_HOLD_CAPTURED" : "",
        charge.id,
      ]
        .filter(Boolean)
        .join("+");
      advertisement.paymentIntent = lockedIntent._id;
      advertisement.walletTransaction =
        lockedIntent.walletTransaction || advertisement.walletTransaction;
      advertisement.paidAt = new Date();
      advertisement.startsAt = null;
      advertisement.endsAt = null;

      lockedIntent.status = PAYMENT_STATUSES.CAPTURED;
      lockedIntent.paidAt = advertisement.paidAt;
      lockedIntent.failureReason = "";

      await advertisement.save({ session });

      let notificationAdvertisement = advertisement;

      if (isBundleParentAdvertisement) {
        const bundleSlots = await ensureBundleAdvertisementSlotsService({
          parentAdvertisement: advertisement,
          session,
          submitFirstSlot: false,
        });
        notificationAdvertisement =
          bundleSlots.find((slot) => slot.status === "PENDING") || bundleSlots[0] || advertisement;
      }

      await lockedIntent.save({ session });
      await session.commitTransaction();

      dispatchPaymentNotification(
        () =>
          sendPaymentStatusNotification({
            userId: lockedIntent.user,
            status: "SUCCESSFUL",
            purpose: lockedIntent.purpose,
            targetId: notificationAdvertisement._id,
            amount: lockedIntent.amount,
            link: `/profile/invoices/${lockedIntent.publicId}`,
          }),
        "notification:payments:advertisement-success"
      );

      dispatchPaymentNotification(
        () =>
          sendAdvertisementSubmittedNotification({
            advertisementId: notificationAdvertisement._id,
          }),
        "notification:advertisements:submitted"
      );

      return lockedIntent;
    }

    if (FAILED_TAP_STATUSES.has(charge.status)) {
      const failureReason = getTapFailureReason(charge);
      logTapFailure({
        context: "advertisement",
        charge,
        reason: failureReason,
      });
      await releaseHeldWalletIfNeeded({ paymentIntent: lockedIntent, session });
      await markAdvertisementPaymentFailed({
        advertisementId: advertisement._id,
        paymentIntent: lockedIntent,
        reason: failureReason,
        session,
      });
      await session.commitTransaction();

      dispatchPaymentNotification(
        () =>
          sendPaymentStatusNotification({
            userId: lockedIntent.user,
            status: "FAILED",
            purpose: lockedIntent.purpose,
            targetId: advertisement._id,
            amount: lockedIntent.amount,
            link: `/profile/advertisements/${advertisement._id}`,
          }),
        "notification:payments:advertisement-failed"
      );

      return lockedIntent;
    }

    lockedIntent.status = PAYMENT_STATUSES.REQUIRES_ACTION;
    await lockedIntent.save({ session });
    await session.commitTransaction();

    return lockedIntent;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const finalizeWalletOnlyAdvertisementPayment = async (paymentIntent) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const advertisement = await Advertisement.findOne({
      _id: paymentIntent.targetId,
      createdByUser: paymentIntent.user,
      isDeleted: false,
    }).session(session);

    if (!advertisement) {
      throw ApiError(404, "Advertisement not found for payment");
    }

    const walletPayment =
      Number(paymentIntent.walletAmount || 0) > 0
        ? await captureWalletPaymentHoldService({
            userId: paymentIntent.user,
            amount: paymentIntent.walletAmount,
            type: "PAYMENT",
            referenceModel: "PaymentIntent",
            referenceId: paymentIntent._id,
            description: `Advertisement payment for ${advertisement.advertisementId}`,
            metadata: {
              paymentIntent: paymentIntent.publicId,
              advertisementObjectId: String(advertisement._id),
              advertisementId: advertisement.advertisementId,
              totalAmount: paymentIntent.amount,
              walletSourceAllocations:
                paymentIntent.metadata?.walletSourceAllocations || [],
            },
            session,
          })
        : null;
    const walletTransaction = walletPayment?.transaction || null;
    const isFreeSettlement = Number(paymentIntent.amount || 0) <= 0;

    const isBundleParentAdvertisement =
      advertisement.packageType === "BUNDLE" && !advertisement.bundleParentAdvertisement;

    advertisement.paymentStatus = "PAID";
    advertisement.status = isBundleParentAdvertisement ? "DRAFT" : "PENDING";
    advertisement.paymentMethod = walletTransaction
      ? "WALLET"
      : advertisement.paymentMethod || "CARD";
    advertisement.walletAmountUsed = paymentIntent.walletAmount;
    advertisement.onlineAmountPaid = 0;
    advertisement.paymentReference =
      walletTransaction?.transactionId ||
      (isFreeSettlement ? `FREE-${paymentIntent.publicId}` : "");
    advertisement.paymentIntent = paymentIntent._id;
    advertisement.walletTransaction = walletTransaction?._id || null;
    advertisement.paidAt = new Date();
    advertisement.startsAt = null;
    advertisement.endsAt = null;

    paymentIntent.status = PAYMENT_STATUSES.CAPTURED;
    paymentIntent.provider = PAYMENT_PROVIDERS.INTERNAL_WALLET;
    paymentIntent.providerStatus = "CAPTURED";
    paymentIntent.walletTransaction = walletTransaction?._id || null;
    paymentIntent.paidAt = advertisement.paidAt;

    await advertisement.save({ session });

    let notificationAdvertisement = advertisement;

    if (isBundleParentAdvertisement) {
      const bundleSlots = await ensureBundleAdvertisementSlotsService({
        parentAdvertisement: advertisement,
        session,
        submitFirstSlot: false,
      });
      notificationAdvertisement =
        bundleSlots.find((slot) => slot.status === "PENDING") || bundleSlots[0] || advertisement;
    }

    await paymentIntent.save({ session });
    await session.commitTransaction();

    dispatchPaymentNotification(
      () =>
        sendPaymentStatusNotification({
          userId: paymentIntent.user,
          status: "SUCCESSFUL",
          purpose: paymentIntent.purpose,
          targetId: notificationAdvertisement._id,
          amount: paymentIntent.amount,
          link: `/profile/invoices/${paymentIntent.publicId}`,
        }),
      "notification:payments:wallet-advertisement-success"
    );

    dispatchPaymentNotification(
      () =>
        sendAdvertisementSubmittedNotification({
          advertisementId: notificationAdvertisement._id,
        }),
      "notification:advertisements:wallet-submitted"
    );

    return paymentIntent;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const assertUserCanPurchasePlan = async ({ userId, plan, session = null }) => {
  if (!plan) {
    throw ApiError(404, "Subscription plan not found");
  }

  if (plan.status !== "ACTIVE") {
    throw ApiError(400, "This plan is not currently available for purchase");
  }

  const user = await User.findById(userId)
    .select("countryIso countryCode isEmailVerified")
    .session(session);

  if (!user) {
    throw ApiError(404, "User not found");
  }

  const resolvedPlan = assertPlanCountryActiveForUser({ plan, user });
  const isFreePlan = roundMoney(getPlanPriceSnapshot(resolvedPlan).finalPrice) === 0;

  if (isFreePlan) {
    if (!user?.isEmailVerified) {
      throw ApiError(
        403,
        "Please verify your email address before purchasing a Free plan",
      );
    }

    const hasUsedFreePlanBefore = await UserSubscription.findOne({
      user: userId,
      plan: plan._id,
    }).session(session);

    if (hasUsedFreePlanBefore) {
      throw ApiError(409, "The Free plan can only be used once per account");
    }
  }

  const existingActiveSubscription = await UserSubscription.findOne({
    user: userId,
    plan: plan._id,
    status: "ACTIVE",
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  }).session(session);

  if (existingActiveSubscription) {
    throw ApiError(
      409,
      "You already have an active subscription for this plan. Wait until it's used up before purchasing again.",
    );
  }

  return resolvedPlan;
};

const assertGlobalFreeListingEligibility = async ({ userId, plan, session = null }) => {
  if (!isFreeIndividualListingPlan(plan)) {
    return null;
  }

  const user = await User.findById(userId)
    .select("countryIso countryCode email phone isPhoneVerified")
    .session(session);

  if (!user) {
    throw ApiError(404, "User not found");
  }

  if (!user.isPhoneVerified || !user.countryCode || !user.phone) {
    throw ApiError(403, FREE_PLAN_UNAVAILABLE_MESSAGE);
  }

  user.email = normalizeEmail(user.email);
  user.phone = normalizePhone(user.phone);

  if (!plan.freeListingLimitEnabled) {
    return user;
  }

  const limit = Math.max(1, Number(plan.freeListingLimitCount || 1));

  const usedFreeListingCount = await ListingPlanPurchase.countDocuments({
    isFreePlan: true,
    status: "PAID",
    $or: buildFreeListingIdentityFilters({ userId, user }),
  }).session(session);

  const legacyFreeUserIds = await User.distinct(
    "_id",
    buildLegacyFreeUserQuery(user),
  ).session(session);

  const legacyFreeSubscription = await UserSubscription.findOne({
    user: { $in: [...legacyFreeUserIds, userId] },
    pricePaid: 0,
    category: { $in: ["CARS_BIKES", "COMMERCIAL_VEHICLES", "HEAVY_EQUIPMENT"] },
  }).session(session);

  const totalUsedFreeListings =
    usedFreeListingCount + (legacyFreeSubscription ? 1 : 0);

  if (totalUsedFreeListings >= limit) {
    throw ApiError(
      409,
      FREE_PLAN_UNAVAILABLE_MESSAGE,
    );
  }

  return user;
};

const assertListingPlanCanBePurchased = async ({
  userId,
  plan,
  listingId,
  session = null,
}) => {
  if (!plan) {
    throw ApiError(404, "Subscription plan not found");
  }

  if (plan.status !== "ACTIVE") {
    throw ApiError(400, "This plan is not currently available for purchase");
  }

  if (!isIndividualListingPlan(plan)) {
    throw ApiError(400, "This plan is not an individual listing package");
  }

  const user = await User.findById(userId)
    .select("countryIso countryCode email phone isPhoneVerified")
    .session(session);

  if (!user) {
    throw ApiError(404, "User not found");
  }

  const resolvedPlan = assertPlanCountryActiveForUser({
    plan,
    user,
    allowNonBahrainFreeIndividual: true,
  });

  await assertGlobalFreeListingEligibility({ userId, plan: resolvedPlan, session });

  if (!listingId || !mongoose.Types.ObjectId.isValid(listingId)) {
    throw ApiError(400, "Listing id is required for individual listing plan purchase");
  }

  const listing = await VehicleListing.findOne({
    _id: listingId,
    owner: userId,
    isDeleted: false,
  }).session(session);

  if (!listing) {
    throw ApiError(404, "Listing not found for this plan purchase");
  }

  if (
    listing.status !== "DRAFT" &&
    !(listing.resubmissionPaymentRequired && ["REJECTED", "PENDING_REVIEW"].includes(listing.status))
  ) {
    throw ApiError(400, "This listing has already been submitted");
  }

  if (String(listing.planLimitsSnapshot?.planId || "") !== String(plan._id)) {
    throw ApiError(400, "Please select this plan on the listing before payment");
  }

  const existingPurchase = await ListingPlanPurchase.findOne({
    listing: listing._id,
    status: "PAID",
  }).session(session);

  if (existingPurchase) {
    throw ApiError(409, "This listing plan has already been purchased");
  }

  return { listing, plan: resolvedPlan, user };
};

const finalizeListingPlanPurchasePayment = async ({ paymentIntent, charge = null }) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const { paymentIntent: lockedIntent, alreadyFinalized } =
      await claimPaymentIntentForFinalization({
        paymentIntentId: paymentIntent._id,
        session,
      });

    if (!lockedIntent) {
      throw ApiError(404, "Payment intent not found");
    }

    if (alreadyFinalized) {
      const existing = await ListingPlanPurchase.findOne({
        paymentIntent: lockedIntent._id,
      }).session(session);

      await session.commitTransaction();
      return { paymentIntent: lockedIntent, listingPlanPurchase: existing };
    }

    const plan = await SubscriptionPlan.findById(lockedIntent.metadata?.planId).session(session);
    const purchaseContext = await assertListingPlanCanBePurchased({
      userId: lockedIntent.user,
      plan,
      listingId: lockedIntent.targetId,
      session,
    });
    const listing = purchaseContext.listing;
    const resolvedPlan = purchaseContext.plan;

    if (charge) {
      syncTapChargeSnapshotToIntent({ paymentIntent: lockedIntent, charge });
    }

    const isSuccessful =
      lockedIntent.provider === PAYMENT_PROVIDERS.INTERNAL_WALLET ||
      SUCCESSFUL_TAP_STATUSES.has(charge?.status);

    if (!isSuccessful) {
      if (FAILED_TAP_STATUSES.has(charge?.status)) {
        const failureReason = getTapFailureReason(charge);
        logTapFailure({
          context: "listing-plan",
          charge,
          reason: failureReason,
        });
        await releaseHeldWalletIfNeeded({ paymentIntent: lockedIntent, session });
        lockedIntent.status = PAYMENT_STATUSES.FAILED;
        lockedIntent.failureReason = failureReason;
        await lockedIntent.save({ session });
        await session.commitTransaction();
        return { paymentIntent: lockedIntent, listingPlanPurchase: null };
      }

      lockedIntent.status = PAYMENT_STATUSES.REQUIRES_ACTION;
      await lockedIntent.save({ session });
      await session.commitTransaction();
      return { paymentIntent: lockedIntent, listingPlanPurchase: null };
    }

    let walletPayment = null;

    if (lockedIntent.walletAmount > 0 && !lockedIntent.walletTransaction) {
      walletPayment = await captureWalletPaymentHoldService({
        userId: lockedIntent.user,
        amount: lockedIntent.walletAmount,
        type: "PAYMENT",
        referenceModel: "ListingPlanPurchase",
        referenceId: null,
        description: `Listing plan payment for ${resolvedPlan.planName}`,
          metadata: {
            paymentIntent: lockedIntent.publicId,
            tapChargeId: charge?.id || "",
            listingId: String(listing._id),
          planId: String(resolvedPlan._id),
          planName: resolvedPlan.planName,
          category: resolvedPlan.category,
          totalAmount: lockedIntent.amount,
          walletAmountUsed: lockedIntent.walletAmount,
            onlineAmountPaid: lockedIntent.onlineAmount,
            paymentMethod: getPaymentMethodFromIntent(lockedIntent),
            walletSourceAllocations:
              lockedIntent.metadata?.walletSourceAllocations || [],
          },
        session,
      });

      lockedIntent.walletTransaction = walletPayment?.transaction?._id || null;
    }

    const purchasePayload = buildListingPlanPurchasePayload({
      userId: lockedIntent.user,
      listingId: listing._id,
      plan: resolvedPlan,
      user: purchaseContext.user,
      paymentIntent: lockedIntent,
      walletTransaction: walletPayment?.transaction || null,
    });
    const existingListingPurchase = await ListingPlanPurchase.findOne({
      listing: listing._id,
      user: lockedIntent.user,
    }).session(session);
    let listingPlanPurchase = existingListingPurchase;

    if (listingPlanPurchase) {
      listingPlanPurchase.set({
        ...purchasePayload,
        purchasedAt: new Date(),
      });
      await listingPlanPurchase.save({ session });
    } else {
      [listingPlanPurchase] = await ListingPlanPurchase.create(
        [purchasePayload],
        { session },
      );
    }

    if (walletPayment?.transaction) {
      walletPayment.transaction.referenceId = listingPlanPurchase._id;
      await walletPayment.transaction.save({ session });
    }

    await syncListingToPaidPurchase({
      listing,
      purchase: listingPlanPurchase,
      session,
    });

    lockedIntent.targetModel = "ListingPlanPurchase";
    lockedIntent.targetId = listingPlanPurchase._id;
    lockedIntent.status = PAYMENT_STATUSES.CAPTURED;
    lockedIntent.providerStatus =
      lockedIntent.provider === PAYMENT_PROVIDERS.INTERNAL_WALLET
        ? "CAPTURED"
        : charge?.status || "CAPTURED";
    lockedIntent.paidAt = new Date();
    lockedIntent.failureReason = "";
    await lockedIntent.save({ session });

    await session.commitTransaction();

    dispatchPaymentNotification(
      () =>
        sendPaymentStatusNotification({
          userId: lockedIntent.user,
          status: "SUCCESSFUL",
          purpose: lockedIntent.purpose,
          targetId: listing._id,
          amount: lockedIntent.amount,
          link: `/profile/invoices/${lockedIntent.publicId}`,
        }),
      "notification:payments:listing-plan-success",
    );

    return { paymentIntent: lockedIntent, listingPlanPurchase };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const finalizeUserSubscriptionPaymentOnce = async ({ paymentIntent, charge = null }) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const { paymentIntent: lockedIntent, alreadyFinalized } =
      await claimPaymentIntentForFinalization({
        paymentIntentId: paymentIntent._id,
        session,
      });

    if (!lockedIntent) {
      throw ApiError(404, "Payment intent not found");
    }

    if (alreadyFinalized) {
      if (
        lockedIntent.status === PAYMENT_STATUSES.INITIATED &&
        lockedIntent.targetModel !== "UserSubscription"
      ) {
        throw ApiError(409, "Payment finalization is still in progress");
      }

      const existing = await UserSubscription.findOne({
        paymentIntent: lockedIntent._id,
        isAddOn: { $ne: true },
      }).session(session);

      if (existing && lockedIntent.metadata?.category === "BULK_LISTING") {
        const addOnSubscriptions = await UserSubscription.find({
          paymentIntent: lockedIntent._id,
          isAddOn: true,
        }).session(session);

        await submitPaidBulkDraftsForReview({
          userId: lockedIntent.user,
          subscription: existing,
          addOnSubscriptions,
          draftListingIds: lockedIntent.metadata?.bulkDraftListingIds,
          session,
        });
      }

      await session.commitTransaction();
      return { paymentIntent: lockedIntent, subscription: existing };
    }

    const plan = await SubscriptionPlan.findById(lockedIntent.targetId).session(session);
    const resolvedPlan = await assertUserCanPurchasePlan({
      userId: lockedIntent.user,
      plan,
      session,
    });
    const bundledAddOnPlanIds = Array.isArray(lockedIntent.metadata?.addOnPlanIds)
      ? lockedIntent.metadata.addOnPlanIds
      : [];
    const bundledAddOnPlans = bundledAddOnPlanIds.length
      ? await SubscriptionPlan.find({
          _id: { $in: bundledAddOnPlanIds },
          category: resolvedPlan.category,
          status: "ACTIVE",
          isAddOn: true,
        }).session(session)
      : [];
    const user = await User.findById(lockedIntent.user)
      .select("countryIso countryCode")
      .session(session);
    const resolvedBundledAddOnPlans = bundledAddOnPlans.map((addOnPlan) =>
      assertPlanCountryActiveForUser({ plan: addOnPlan, user })
    );

    if (charge) {
      syncTapChargeSnapshotToIntent({ paymentIntent: lockedIntent, charge });
    }

    const isSuccessful =
      lockedIntent.provider === PAYMENT_PROVIDERS.INTERNAL_WALLET ||
      SUCCESSFUL_TAP_STATUSES.has(charge?.status);

    if (!isSuccessful) {
      if (FAILED_TAP_STATUSES.has(charge?.status)) {
        const failureReason = getTapFailureReason(charge);
        logTapFailure({
          context: "user-subscription",
          charge,
          reason: failureReason,
        });
        await releaseHeldWalletIfNeeded({ paymentIntent: lockedIntent, session });
        lockedIntent.status = PAYMENT_STATUSES.FAILED;
        lockedIntent.failureReason = failureReason;
        await lockedIntent.save({ session });
        await session.commitTransaction();
        return { paymentIntent: lockedIntent, subscription: null };
      }

      lockedIntent.status = PAYMENT_STATUSES.REQUIRES_ACTION;
      await lockedIntent.save({ session });
      await session.commitTransaction();
      return { paymentIntent: lockedIntent, subscription: null };
    }

    let walletPayment = null;

    if (lockedIntent.walletAmount > 0 && !lockedIntent.walletTransaction) {
      walletPayment = await captureWalletPaymentHoldService({
        userId: lockedIntent.user,
        amount: lockedIntent.walletAmount,
        type: "PAYMENT",
        referenceModel: "UserSubscription",
        referenceId: null,
        description: `Plan purchase wallet payment for ${resolvedPlan.planName}`,
          metadata: {
            paymentIntent: lockedIntent.publicId,
            tapChargeId: charge?.id || "",
            planId: String(resolvedPlan._id),
          planName: resolvedPlan.planName,
          category: resolvedPlan.category,
          totalAmount: lockedIntent.amount,
          walletAmountUsed: lockedIntent.walletAmount,
            onlineAmountPaid: lockedIntent.onlineAmount,
            paymentMethod: getPaymentMethodFromIntent(lockedIntent),
            walletSourceAllocations:
              lockedIntent.metadata?.walletSourceAllocations || [],
          },
        session,
      });

      lockedIntent.walletTransaction = walletPayment?.transaction?._id || null;
    }

    const [subscription] = await UserSubscription.create(
      [
        buildUserSubscriptionPayload({
          userId: lockedIntent.user,
            plan: resolvedPlan,
          price: Number(lockedIntent.metadata?.coreAmount ?? lockedIntent.amount),
          paymentIntent: lockedIntent,
          walletTransaction: walletPayment?.transaction || null,
        }),
      ],
      { session },
    );

    await attachBulkDraftsToSubscription({
      userId: lockedIntent.user,
      planId: resolvedPlan._id,
      subscriptionId: subscription._id,
      draftListingIds: lockedIntent.metadata?.bulkDraftListingIds,
      session,
    });

    let addOnSubscriptions = [];
    if (resolvedBundledAddOnPlans.length) {
      addOnSubscriptions = await UserSubscription.create(
        resolvedBundledAddOnPlans.map((addOnPlan) =>
          buildUserSubscriptionPayload({
            userId: lockedIntent.user,
            plan: addOnPlan,
            price: getPlanPriceSnapshot(addOnPlan).finalPrice,
            paymentIntent: lockedIntent,
            walletTransaction: null,
          }),
        ),
        { session },
      );
    }

    await submitPaidBulkDraftsForReview({
      userId: lockedIntent.user,
      subscription,
      addOnSubscriptions,
      draftListingIds: lockedIntent.metadata?.bulkDraftListingIds,
      session,
    });

    if (walletPayment?.transaction) {
      walletPayment.transaction.referenceId = subscription._id;
      await walletPayment.transaction.save({ session });
    }

    lockedIntent.targetModel = "UserSubscription";
    lockedIntent.targetId = subscription._id;
    lockedIntent.status = PAYMENT_STATUSES.CAPTURED;
    lockedIntent.providerStatus =
      lockedIntent.provider === PAYMENT_PROVIDERS.INTERNAL_WALLET
        ? "CAPTURED"
        : charge?.status || "CAPTURED";
    lockedIntent.paidAt = new Date();
    lockedIntent.failureReason = "";
    await lockedIntent.save({ session });

    await session.commitTransaction();

    dispatchPaymentNotification(
      () =>
        sendSubscriptionActivatedNotification({
          subscriptionId: subscription._id,
        }),
      "notification:subscriptions:activated",
    );

    dispatchPaymentNotification(
      () =>
        sendPaymentStatusNotification({
          userId: lockedIntent.user,
          status: "SUCCESSFUL",
          purpose: lockedIntent.purpose,
          targetId: subscription._id,
          amount: lockedIntent.amount,
          link: `/profile/invoices/${lockedIntent.publicId}`,
        }),
      "notification:payments:user-subscription-success",
    );

    return { paymentIntent: lockedIntent, subscription };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

const finalizeUserSubscriptionPayment = async (args) =>
  retryPaymentTransaction(() => finalizeUserSubscriptionPaymentOnce(args));

const finalizeDealerSubscriptionPayment = async ({ paymentIntent, charge = null }) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const { paymentIntent: lockedIntent, alreadyFinalized } =
      await claimPaymentIntentForFinalization({
        paymentIntentId: paymentIntent._id,
        session,
      });

    if (!lockedIntent) {
      throw ApiError(404, "Payment intent not found");
    }

    if (alreadyFinalized) {
      const existing = await DealerSubscription.findOne({
        paymentIntent: lockedIntent._id,
      }).session(session);

      await session.commitTransaction();
      return { paymentIntent: lockedIntent, subscription: existing };
    }

    const dealer = await Dealer.findOne({
      _id: lockedIntent.targetId,
      user: lockedIntent.user,
    }).session(session);

    if (!dealer) {
      throw ApiError(404, "Dealer profile not found");
    }

    if (dealer.status === "PENDING_VERIFICATION") {
      throw ApiError(409, "Dealer profile has already been submitted.");
    }

    const wasApprovedDealer = dealer.status === "APPROVED";

    if (!dealer.selectedPlan?.plan) {
      throw ApiError(400, "No plan selected");
    }

    const planDoc = await SubscriptionPlan.findById(dealer.selectedPlan.plan).session(session);
    const user = await User.findById(lockedIntent.user)
      .select("countryIso countryCode")
      .session(session);
    const resolvedPlanDoc = assertPlanCountryActiveForUser({
      plan: planDoc,
      user,
    });

    if (charge) {
      syncTapChargeSnapshotToIntent({ paymentIntent: lockedIntent, charge });
    }

    const isSuccessful =
      lockedIntent.provider === PAYMENT_PROVIDERS.ADMIN ||
      lockedIntent.provider === PAYMENT_PROVIDERS.INTERNAL_WALLET ||
      SUCCESSFUL_TAP_STATUSES.has(charge?.status);

    if (!isSuccessful) {
      if (FAILED_TAP_STATUSES.has(charge?.status)) {
        const failureReason = getTapFailureReason(charge);
        logTapFailure({
          context: "dealer-subscription",
          charge,
          reason: failureReason,
        });
        await releaseHeldWalletIfNeeded({ paymentIntent: lockedIntent, session });
        lockedIntent.status = PAYMENT_STATUSES.FAILED;
        lockedIntent.failureReason = failureReason;
        dealer.payment = {
          ...(dealer.payment || {}),
          status: "FAILED",
          paymentReference: lockedIntent.publicId,
        };
        await dealer.save({ session });
        await lockedIntent.save({ session });
        await session.commitTransaction();
        return { paymentIntent: lockedIntent, subscription: null };
      }

      lockedIntent.status = PAYMENT_STATUSES.REQUIRES_ACTION;
      await lockedIntent.save({ session });
      await session.commitTransaction();
      return { paymentIntent: lockedIntent, subscription: null };
    }

    const selectedDealerAddOns = Array.isArray(dealer.selectedAddOns) ? dealer.selectedAddOns : [];
    const selectedDealerAddOnPlanIds = selectedDealerAddOns
      .map((addOn) => addOn?.plan)
      .filter(Boolean);
    const selectedDealerAddOnPlans = selectedDealerAddOnPlanIds.length
      ? await SubscriptionPlan.find({
          _id: { $in: selectedDealerAddOnPlanIds },
        }).session(session)
      : [];
    const selectedDealerAddOnPlanById = new Map(
      selectedDealerAddOnPlans.map((plan) => [String(plan._id), plan]),
    );
    const selectedPlanNameSnapshot = getPlanNameSnapshot(
      dealer.selectedPlan.planNameSnapshot,
      resolvedPlanDoc,
      "Dealer Plan",
    );
    const selectedDealerAddOnAmount = roundMoney(
      selectedDealerAddOns.reduce((sum, addOn) => sum + Number(addOn.amount || 0), 0),
    );

    let walletPayment = null;

    if (lockedIntent.walletAmount > 0 && !lockedIntent.walletTransaction) {
      walletPayment = await captureWalletPaymentHoldService({
        userId: lockedIntent.user,
        amount: lockedIntent.walletAmount,
        type: "PAYMENT",
        referenceModel: "DealerSubscription",
        referenceId: null,
        description: `Dealer subscription payment for ${selectedPlanNameSnapshot}`,
        metadata: {
          paymentIntent: lockedIntent.publicId,
          tapChargeId: charge?.id || "",
          dealerId: String(dealer._id),
          planId: String(dealer.selectedPlan.plan),
          totalAmount: lockedIntent.amount,
          addOnAmount: selectedDealerAddOnAmount,
          walletAmountUsed: lockedIntent.walletAmount,
          onlineAmountPaid: lockedIntent.onlineAmount,
          walletSourceAllocations:
            lockedIntent.metadata?.walletSourceAllocations || [],
        },
        session,
      });

      lockedIntent.walletTransaction = walletPayment?.transaction?._id || null;
    }

    const currentActiveSubscription = wasApprovedDealer
      ? await DealerSubscription.findOne({
          _id: dealer.subscription,
          dealer: dealer._id,
          status: { $in: RENEWABLE_DEALER_SUBSCRIPTION_STATUSES },
        }).session(session)
      : null;
    const pendingRenewal = dealer.pendingRenewal || {};
    const isFutureRenewal = Boolean(
      wasApprovedDealer &&
        currentActiveSubscription &&
        pendingRenewal.isRenewal &&
        String(pendingRenewal.previousSubscription || "") ===
          String(currentActiveSubscription._id) &&
        currentActiveSubscription.status === "ACTIVE" &&
        currentActiveSubscription.endDate &&
        currentActiveSubscription.endDate > new Date(),
    );
    const isExpiredRenewal = Boolean(
      wasApprovedDealer &&
        currentActiveSubscription &&
        pendingRenewal.isRenewal &&
        String(pendingRenewal.previousSubscription || "") ===
          String(currentActiveSubscription._id) &&
        !isFutureRenewal,
    );

    const previousBusinessPurchaseCount = await DealerSubscription.countDocuments({
      dealer: dealer._id,
      isAddOn: { $ne: true },
    }).session(session);
    const immediateActivation = wasApprovedDealer && !isFutureRenewal;
    const activationStartDate = isFutureRenewal
      ? currentActiveSubscription.endDate
      : new Date();
    const activationWindow = wasApprovedDealer
      ? getBusinessPlanActivationWindow({
          approvedAt: activationStartDate,
          durationDays: dealer.selectedPlan.durationDays,
          launchOfferEnabled: resolvedPlanDoc?.launchOfferEnabled,
          launchOfferFreeMonths: resolvedPlanDoc?.launchOfferFreeMonths,
          launchOfferFirstPurchaseOnly: resolvedPlanDoc?.launchOfferFirstPurchaseOnly,
          previousPurchaseCount: previousBusinessPurchaseCount,
        })
      : { startDate: null, endDate: null, launchOfferApplied: false };
    const selectedRenewalListingIds = normalizeObjectIdStrings(
      pendingRenewal.selectedListingIds || [],
    );
    const selectedRenewalAdvertisementIdsByType = normalizeAdvertisementSelection(
      pendingRenewal.selectedAdvertisementIdsByType || {},
    );

    const [subscription] = await DealerSubscription.create(
      [
        {
          subId: generateDealerSubscriptionId(),
          dealer: dealer._id,
          plan: dealer.selectedPlan.plan,
          planNameSnapshot: selectedPlanNameSnapshot,
          currency: resolvedPlanDoc.currency,
          startDate: activationWindow.startDate,
          endDate: activationWindow.endDate,
          amount: dealer.selectedPlan.amount,
          durationDaysSnapshot: dealer.selectedPlan.durationDays,
          isRenewal: isFutureRenewal || isExpiredRenewal,
          previousSubscription: isFutureRenewal || isExpiredRenewal
            ? currentActiveSubscription._id
            : null,
          renewalSelection: isFutureRenewal || isExpiredRenewal
            ? {
                listingIds: selectedRenewalListingIds,
                advertisementIdsByType: selectedRenewalAdvertisementIdsByType,
              }
            : { listingIds: [], advertisementIdsByType: {} },
          homepageBannerSnapshot: resolvedPlanDoc?.homepageBanner ?? null,
          listingBannerSnapshot: resolvedPlanDoc?.listingBanner ?? null,
          smallAdsSpaceSnapshot: resolvedPlanDoc?.smallAdsSpace ?? null,
          launchOfferEnabledSnapshot: Boolean(resolvedPlanDoc?.launchOfferEnabled),
          launchOfferLabelSnapshot:
            String(resolvedPlanDoc?.launchOfferLabel || "Launch Offer").trim() ||
            "Launch Offer",
          launchOfferFreeMonthsSnapshot: Number(resolvedPlanDoc?.launchOfferFreeMonths || 0),
          launchOfferFirstPurchaseOnlySnapshot:
            resolvedPlanDoc?.launchOfferFirstPurchaseOnly !== false,
          launchOfferApplied: activationWindow.launchOfferApplied,
          activatedAt: activationWindow.startDate,
          paymentMethod: getPaymentMethodFromIntent(lockedIntent),
          walletAmountUsed: lockedIntent.walletAmount,
          onlineAmountPaid: lockedIntent.onlineAmount,
          paymentReference:
            charge?.id || walletPayment?.transaction?.transactionId || lockedIntent.publicId,
          paymentIntent: lockedIntent._id,
          status: immediateActivation ? "ACTIVE" : "PENDING_ACTIVATION",
        },
      ],
      { session },
    );
    initializeDealerSubscriptionCycle(subscription);
    await subscription.save({ session });

    const addOnSubscriptions = selectedDealerAddOns.length
      ? await DealerSubscription.create(
          selectedDealerAddOns.map((addOn) => {
            const addOnPlan = selectedDealerAddOnPlanById.get(String(addOn.plan));

            return {
              subId: generateDealerSubscriptionId(),
              dealer: dealer._id,
              plan: addOn.plan,
              planNameSnapshot: getPlanNameSnapshot(
                addOn.planNameSnapshot,
                addOnPlan,
                "Dealer Add-on",
              ),
              currency: addOnPlan?.currency || resolvedPlanDoc.currency,
              startDate: activationWindow.startDate,
              endDate: activationWindow.endDate,
              amount: Number(addOn.amount || 0),
              durationDaysSnapshot: addOn.durationDays || dealer.selectedPlan.durationDays,
              launchOfferEnabledSnapshot: false,
              launchOfferLabelSnapshot: "Launch Offer",
              launchOfferFreeMonthsSnapshot: 0,
              launchOfferFirstPurchaseOnlySnapshot: true,
              launchOfferApplied: false,
              activatedAt: activationWindow.startDate,
              paymentMethod: getPaymentMethodFromIntent(lockedIntent),
              walletAmountUsed: 0,
              onlineAmountPaid: Number(addOn.amount || 0),
              paymentReference:
                charge?.id || walletPayment?.transaction?.transactionId || lockedIntent.publicId,
              paymentIntent: lockedIntent._id,
              isAddOn: true,
              promotionTypeSnapshot: addOn.promotionType || addOnPlan?.promotionType || "NONE",
              isRenewal: isFutureRenewal || isExpiredRenewal,
              previousSubscription: isFutureRenewal || isExpiredRenewal
                ? currentActiveSubscription._id
                : null,
              status: immediateActivation ? "ACTIVE" : "PENDING_ACTIVATION",
            };
          }),
          { session },
        )
      : [];

    for (const addOnSubscription of addOnSubscriptions) {
      initializeDealerSubscriptionCycle(addOnSubscription);
      await addOnSubscription.save({ session });
    }

    if (walletPayment?.transaction) {
      walletPayment.transaction.referenceId = subscription._id;
      await walletPayment.transaction.save({ session });
    }

    const existingBulkSubscription = isFutureRenewal
      ? null
      : await UserSubscription.findOne({
          user: lockedIntent.user,
          plan: dealer.selectedPlan.plan,
          category: "BULK_LISTING",
          subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
          dealer: dealer._id,
          status: "ACTIVE",
          $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
        }).session(session);

    let newBusinessSubscription = null;

    if (!existingBulkSubscription && resolvedPlanDoc) {
      const [createdBusinessSubscription] = await UserSubscription.create(
        [
          {
            ...buildUserSubscriptionPayload({
              userId: lockedIntent.user,
              plan: resolvedPlanDoc,
              price: dealer.selectedPlan.amount,
              paymentIntent: lockedIntent,
              walletTransaction: walletPayment?.transaction || null,
            }),
            category: "BULK_LISTING",
            subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
            dealer: dealer._id,
            dealerSubscription: subscription._id,
            maxPhotosSnapshot: DEALER_LISTING_MAX_PHOTOS,
            maxVideosSnapshot: DEALER_LISTING_MAX_VIDEOS,
            activatedAt: activationWindow.startDate,
            expiresAt: activationWindow.endDate,
            validityDaysSnapshot: dealer.selectedPlan.durationDays,
            paymentReference: `DEALER-${subscription.subId}`,
            status: immediateActivation ? "ACTIVE" : "PENDING_ACTIVATION",
          },
        ],
        { session },
      );
      newBusinessSubscription = createdBusinessSubscription;
      if (!isFutureRenewal) {
        dealer.business.businessSubscriptionRef = newBusinessSubscription._id;
      }
    } else if (existingBulkSubscription) {
      newBusinessSubscription = existingBulkSubscription;
      dealer.business.businessSubscriptionRef = existingBulkSubscription._id;
    }

    if (isExpiredRenewal && newBusinessSubscription) {
      const renewalCycleEndDate =
        getDealerSubscriptionCycleEndDate(subscription) || activationWindow.endDate;
      currentActiveSubscription.status = "EXPIRED";
      await currentActiveSubscription.save({ session });

      await UserSubscription.updateMany(
        {
          dealer: dealer._id,
          dealerSubscription: currentActiveSubscription._id,
          category: "BULK_LISTING",
          subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
          status: { $in: ["ACTIVE", "EXHAUSTED", "PENDING_ACTIVATION"] },
        },
        { $set: { status: "CANCELLED" } },
        { session },
      );

      if (selectedRenewalListingIds.length) {
        await VehicleListing.updateMany(
          {
            dealer: dealer._id,
            owner: lockedIntent.user,
            listingSource: "DEALER_BUSINESS",
            dealerSubscriptionUsed: currentActiveSubscription._id,
            _id: { $in: selectedRenewalListingIds },
            isDeleted: false,
          },
          {
            $set: {
              subscriptionUsed: newBusinessSubscription._id,
              dealerSubscriptionUsed: subscription._id,
              expiresAt: renewalCycleEndDate,
              status: "PUBLISHED",
              isActive: true,
            },
          },
          { session },
        );
      }

      await Advertisement.updateMany(
        {
          createdByUser: lockedIntent.user,
          dealerSubscription: currentActiveSubscription._id,
          paymentMethod: "DEALER_PLAN",
          paymentStatus: "PAID",
          _id: { $in: Object.values(selectedRenewalAdvertisementIdsByType).flat() },
          isDeleted: false,
        },
        {
          $set: {
            dealerSubscription: subscription._id,
            endsAt: renewalCycleEndDate,
            status: "ACTIVE",
          },
        },
        { session },
      );

      newBusinessSubscription.listingsUsed = selectedRenewalListingIds.length;
      if (
        newBusinessSubscription.activeListingCountSnapshot !== null &&
        newBusinessSubscription.activeListingCountSnapshot !== undefined &&
        newBusinessSubscription.listingsUsed >=
          newBusinessSubscription.activeListingCountSnapshot
      ) {
        newBusinessSubscription.status = "EXHAUSTED";
      }
      await newBusinessSubscription.save({ session });
    }

    if (!dealer.appId) {
      dealer.appId = await generateDealerApplicationId({ session });
    }

    if (!isFutureRenewal) {
      dealer.subscription = subscription._id;
      dealer.addOnSubscriptions = addOnSubscriptions.map((addOnSubscription) => addOnSubscription._id);
    }
    dealer.status = wasApprovedDealer ? "APPROVED" : "PENDING_VERIFICATION";
    dealer.currentStep = 9;
    dealer.submittedAt = dealer.submittedAt || new Date();
    dealer.payment = {
      ...(dealer.payment || {}),
      paymentMethod: getPaymentMethodFromIntent(lockedIntent),
      status: "PAID",
      paymentIntent: lockedIntent._id,
      paymentReference:
        charge?.id || walletPayment?.transaction?.transactionId || lockedIntent.publicId,
    };

    await dealer.save({ session });

    await User.findByIdAndUpdate(
      lockedIntent.user,
      {
        accountType: "DEALER",
        dealer: dealer._id,
        "dealerProfile.businessName": dealer.business?.name || "",
        "dealerProfile.tradeLicenseDocumentUrl": dealer.business?.tradeLicenseUrl || "",
      },
      { session },
    );

    lockedIntent.targetModel = "DealerSubscription";
    lockedIntent.targetId = subscription._id;
    lockedIntent.status = PAYMENT_STATUSES.CAPTURED;
    lockedIntent.providerStatus =
      lockedIntent.provider === PAYMENT_PROVIDERS.INTERNAL_WALLET
        ? "CAPTURED"
        : charge?.status || "CAPTURED";
    lockedIntent.paidAt = new Date();
    lockedIntent.failureReason = "";
    await lockedIntent.save({ session });

    await session.commitTransaction();

    if (!wasApprovedDealer) {
      dispatchPaymentNotification(
        () => sendBusinessProfileSubmittedNotification({ dealerId: dealer._id }),
        "notification:business:submitted",
      );
    }

    dispatchPaymentNotification(
      () =>
        sendPaymentStatusNotification({
          userId: lockedIntent.user,
          status: "SUCCESSFUL",
          purpose: lockedIntent.purpose,
          targetId: subscription._id,
          amount: lockedIntent.amount,
          link: `/invoices/${lockedIntent.publicId}`,
        }),
      "notification:payments:dealer-subscription-success",
    );

    return { paymentIntent: lockedIntent, subscription, dealer };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const grantDealerSubscriptionByAdminService = async ({
  dealerId,
  userId,
  adminUserId,
  note = "",
}) => {
  const dealer = await Dealer.findOne({
    _id: dealerId,
    user: userId,
  });

  if (!dealer) {
    throw ApiError(404, "Dealer profile not found");
  }

  if (!dealer.selectedPlan?.plan) {
    throw ApiError(400, "No plan selected");
  }

  const user = await User.findById(userId).select("countryIso countryCode");
  const selectedPlanDoc = await SubscriptionPlan.findById(dealer.selectedPlan.plan);
  const resolvedPlan = assertPlanCountryActiveForUser({
    plan: selectedPlanDoc,
    user,
  });
  const selectedPlanNameSnapshot = getPlanNameSnapshot(
    dealer.selectedPlan.planNameSnapshot,
    resolvedPlan,
    "Dealer Plan",
  );
  const selectedDealerAddOns = Array.isArray(dealer.selectedAddOns)
    ? dealer.selectedAddOns
    : [];
  const addOnAmount = roundMoney(
    selectedDealerAddOns.reduce((sum, addOn) => sum + Number(addOn.amount || 0), 0),
  );
  const amount = roundMoney(Number(dealer.selectedPlan.amount || 0) + addOnAmount);
  const [paymentIntent] = await PaymentIntent.create([
    {
      publicId: generatePaymentPublicId(),
      provider: PAYMENT_PROVIDERS.ADMIN,
      purpose: PAYMENT_PURPOSES.DEALER_SUBSCRIPTION,
      user: userId,
      targetModel: "Dealer",
      targetId: dealer._id,
      currency: getPaymentCurrency(resolvedPlan.currency),
      amount,
      walletAmount: 0,
      onlineAmount: amount,
      status: PAYMENT_STATUSES.CREATED,
      providerStatus: "ADMIN_GRANT",
      providerChargeId: `ADMIN-GRANT-${Date.now()}-${crypto.randomUUID()}`,
      idempotencyKey: `ADMIN-DEALER:${dealer._id}:${Date.now()}:${crypto.randomUUID()}`,
      metadata: {
        dealerId: String(dealer._id),
        planId: String(dealer.selectedPlan.plan),
        planName: selectedPlanNameSnapshot,
        durationDays: dealer.selectedPlan.durationDays,
        coreAmount: roundMoney(dealer.selectedPlan.amount),
        addOnAmount,
        addOnPlanIds: selectedDealerAddOns.map((addOn) => String(addOn.plan)),
        createdByAdmin: String(adminUserId),
        note,
      },
    },
  ]);

  return finalizeDealerSubscriptionPayment({ paymentIntent });
};

export const initiateAdvertisementPaymentService = async ({
  advertisementId,
  userId,
  paymentMethod,
  useWalletBalance = false,
}) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    createdByUser: userId,
    isDeleted: false,
  });

  if (!advertisement) {
    throw ApiError(404, "Advertisement not found");
  }

  if (advertisement.paymentStatus === "PAID") {
    throw ApiError(409, "Advertisement payment is already completed");
  }

  const now = new Date();
  const staleIntents = await PaymentIntent.find({
    purpose: PAYMENT_PURPOSES.ADVERTISEMENT,
    targetId: advertisement._id,
    status: {
      $in: [
        PAYMENT_STATUSES.CREATED,
        PAYMENT_STATUSES.INITIATED,
        PAYMENT_STATUSES.REQUIRES_ACTION,
      ],
    },
    expiresAt: { $lte: now },
  });

  for (const staleIntent of staleIntents) {
    const staleSession = await mongoose.startSession();

    try {
      staleSession.startTransaction();
      await releaseHeldWalletIfNeeded({
        paymentIntent: staleIntent,
        session: staleSession,
      });
      staleIntent.status = PAYMENT_STATUSES.EXPIRED;
      staleIntent.failureReason = "Payment session expired";
      await staleIntent.save({ session: staleSession });
      await staleSession.commitTransaction();
    } catch (error) {
      await staleSession.abortTransaction();
      throw error;
    } finally {
      staleSession.endSession();
    }
  }

  const existingIntent = await PaymentIntent.findOne({
    purpose: PAYMENT_PURPOSES.ADVERTISEMENT,
    targetId: advertisement._id,
    status: {
      $in: [
        PAYMENT_STATUSES.CREATED,
        PAYMENT_STATUSES.INITIATED,
        PAYMENT_STATUSES.REQUIRES_ACTION,
      ],
    },
    expiresAt: { $gt: now },
  }).sort({ createdAt: -1 });

  if (existingIntent?.redirectUrl) {
    if (isPaymentGatewayBypassEnabled()) {
      const capturedIntent = await finalizeAdvertisementPayment({
        paymentIntent: existingIntent,
        charge: buildBypassTapCharge(existingIntent),
      });
      return sanitizePaymentIntent(capturedIntent);
    }

    return sanitizePaymentIntent(existingIntent);
  }

  const normalizedMethod = normalizePaymentMethod(paymentMethod);
  const amount = roundMoney(advertisement.totalAmount);
  const isRejectedResubmissionPayment = Boolean(
    advertisement.rejectionReason ||
      advertisement.rejectionRemark ||
      advertisement.reviewHistory?.some?.((item) => item.status === "REJECTED"),
  );
  const wallet =
    normalizedMethod === "WALLET" || useWalletBalance || isRejectedResubmissionPayment
      ? await getOrCreateWalletService(userId)
      : null;
  const walletAmount = wallet
    ? roundMoney(Math.min(amount, Number(wallet.balance || 0)))
    : 0;
  const onlineAmount = roundMoney(amount - walletAmount);
  const expiresAt = new Date(Date.now() + PAYMENT_EXPIRY_MINUTES * 60 * 1000);
  const user = await User.findById(userId).select(
    "fullName name email phone countryCode countryIso",
  );

  if (!user) {
    throw ApiError(404, "User not found");
  }

  const session = await mongoose.startSession();
  let paymentIntent;

  try {
    session.startTransaction();

    let walletHold = null;

    if (walletAmount > 0) {
      walletHold = await holdWalletForPaymentService({
        userId,
        amount: walletAmount,
        currency: getPaymentCurrency(advertisement.currency),
        session,
      });
    }

    [paymentIntent] = await PaymentIntent.create(
      [
        {
          publicId: generatePaymentPublicId(),
          provider:
            onlineAmount > 0
              ? PAYMENT_PROVIDERS.TAP
              : PAYMENT_PROVIDERS.INTERNAL_WALLET,
          purpose: PAYMENT_PURPOSES.ADVERTISEMENT,
          user: userId,
          targetModel: "Advertisement",
          targetId: advertisement._id,
          currency: getPaymentCurrency(advertisement.currency),
          amount,
          walletAmount,
          onlineAmount,
          status: PAYMENT_STATUSES.CREATED,
          idempotencyKey: `ADVERTISEMENT:${advertisement._id}:${Date.now()}:${crypto.randomUUID()}`,
          expiresAt,
          metadata: {
            advertisementId: advertisement.advertisementId,
            redirectContext: advertisement.source === "DEALER_DASHBOARD"
              ? "DEALER_DASHBOARD" : "USER_APP",
            category: advertisement.category,
            packageType: advertisement.packageType,
            bundleCode: advertisement.bundleCode,
            durationDays: advertisement.durationDays,
            paidDurationDays: advertisement.paidDurationDaysSnapshot,
            freeAdditionalDays: advertisement.freeAdditionalDaysSnapshot,
            isRejectedResubmissionPayment,
            walletSourceAllocations: walletHold?.sourceAllocations || [],
          },
        },
      ],
      { session },
    );

    advertisement.paymentIntent = paymentIntent._id;
    await advertisement.save({ session });

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  if (onlineAmount <= 0) {
    const capturedIntent =
      await finalizeWalletOnlyAdvertisementPayment(paymentIntent);
    return sanitizePaymentIntent(capturedIntent);
  }

  if (isPaymentGatewayBypassEnabled()) {
    const capturedIntent = await finalizeAdvertisementPayment({
      paymentIntent,
      charge: buildBypassTapCharge(paymentIntent),
    });
    return sanitizePaymentIntent(capturedIntent);
  }

  try {
    const { payload, charge } = await createTapCharge({
      paymentIntent,
      user,
      description: `Advertisement payment ${advertisement.advertisementId}`,
    });

    paymentIntent.providerChargeId = charge.id;
    paymentIntent.providerStatus = charge.status || "";
    paymentIntent.redirectUrl = charge.transaction?.url || "";
    paymentIntent.status = paymentIntent.redirectUrl
      ? PAYMENT_STATUSES.REQUIRES_ACTION
      : PAYMENT_STATUSES.INITIATED;
    paymentIntent.requestSnapshot = payload;
    paymentIntent.providerResponse = charge;

    if (!paymentIntent.redirectUrl) {
      throw ApiError(502, "Tap did not return a payment redirect URL");
    }

    await paymentIntent.save();

    return sanitizePaymentIntent(paymentIntent);
  } catch (error) {
    const releaseSession = await mongoose.startSession();

    try {
      releaseSession.startTransaction();
      const failedIntent = await PaymentIntent.findById(paymentIntent._id).session(
        releaseSession,
      );

      if (failedIntent) {
        await releaseHeldWalletIfNeeded({
          paymentIntent: failedIntent,
          session: releaseSession,
        });
        await markAdvertisementPaymentFailed({
          advertisementId: advertisement._id,
          paymentIntent: failedIntent,
          reason: error.message,
          session: releaseSession,
        });
      }

      await releaseSession.commitTransaction();

      if (failedIntent) {
        dispatchPaymentNotification(
          () =>
            sendPaymentStatusNotification({
              userId: failedIntent.user,
              status: "FAILED",
              purpose: failedIntent.purpose,
              targetId: advertisement._id,
              amount: failedIntent.amount,
              link: `/profile/advertisements/${advertisement._id}`,
            }),
          "notification:payments:advertisement-init-failed"
        );
      }
    } catch (releaseError) {
      await releaseSession.abortTransaction();
      console.error("[payment.service.js: release failed payment]", releaseError);
    } finally {
      releaseSession.endSession();
    }

    throw error;
  }
};

export const grantAdvertisementPaymentByAdminService = async ({
  advertisementId,
  userId,
  adminUserId,
  note = "",
}) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    createdByUser: userId,
    isDeleted: false,
  });

  if (!advertisement) {
    throw ApiError(404, "Advertisement not found");
  }

  if (advertisement.paymentStatus === "PAID") {
    return {
      advertisement,
      payment: null,
      alreadyPaid: true,
    };
  }

  const amount = roundMoney(advertisement.totalAmount);
  const providerChargeId = `ADMIN-GRANT-${Date.now()}-${crypto.randomUUID()}`;
  const [paymentIntent] = await PaymentIntent.create([
    {
      publicId: generatePaymentPublicId(),
      provider: PAYMENT_PROVIDERS.ADMIN,
      purpose: PAYMENT_PURPOSES.ADVERTISEMENT,
      user: userId,
      targetModel: "Advertisement",
      targetId: advertisement._id,
      currency: getPaymentCurrency(advertisement.currency),
      amount,
      walletAmount: 0,
      onlineAmount: amount,
      status: PAYMENT_STATUSES.CREATED,
      providerStatus: "ADMIN_GRANT",
      providerChargeId,
      idempotencyKey: `ADMIN-ADVERTISEMENT:${advertisement._id}:${Date.now()}:${crypto.randomUUID()}`,
      metadata: {
        advertisementId: advertisement.advertisementId,
        category: advertisement.category,
        packageType: advertisement.packageType,
        bundleCode: advertisement.bundleCode,
        durationDays: advertisement.durationDays,
        createdByAdmin: String(adminUserId),
        note,
      },
    },
  ]);

  const capturedIntent = await finalizeAdvertisementPayment({
    paymentIntent,
    charge: {
      id: providerChargeId,
      status: "CAPTURED",
      amount,
      currency: getPaymentCurrency(advertisement.currency),
      metadata: {
        paymentIntentId: String(paymentIntent._id),
        paymentPublicId: paymentIntent.publicId,
        createdByAdmin: String(adminUserId),
      },
      response: {
        code: "ADMIN_GRANT",
        message: "Advertisement payment captured by admin grant",
      },
    },
  });

  return {
    advertisement: await Advertisement.findById(advertisement._id),
    payment: sanitizePaymentIntent(capturedIntent),
  };
};

const createAndStartPaymentIntent = async ({
  purpose,
  userId,
  targetModel,
  targetId,
  amount,
  walletAmount,
  metadata,
  user,
  description,
  onWalletOnlyCapture,
  onGatewayBypassCapture,
  currency,
}) => {
  const onlineAmount = roundMoney(amount - walletAmount);
  const expiresAt = new Date(Date.now() + PAYMENT_EXPIRY_MINUTES * 60 * 1000);
  const session = await mongoose.startSession();
  let paymentIntent;

  try {
    session.startTransaction();

    let walletHold = null;

    if (walletAmount > 0) {
      walletHold = await holdWalletForPaymentService({
        userId,
        amount: walletAmount,
        currency: getPaymentCurrency(currency),
        session,
      });
    }

    [paymentIntent] = await PaymentIntent.create(
      [
        {
          publicId: generatePaymentPublicId(),
          provider:
            onlineAmount > 0
              ? PAYMENT_PROVIDERS.TAP
              : PAYMENT_PROVIDERS.INTERNAL_WALLET,
          purpose,
          user: userId,
          targetModel,
          targetId,
          currency: getPaymentCurrency(currency),
          amount,
          walletAmount,
          onlineAmount,
          status: PAYMENT_STATUSES.CREATED,
          idempotencyKey: `${purpose}:${targetId}:${Date.now()}:${crypto.randomUUID()}`,
          expiresAt,
          metadata: {
            ...(metadata || {}),
            walletSourceAllocations: walletHold?.sourceAllocations || [],
          },
        },
      ],
      { session },
    );

    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }

  if (onlineAmount <= 0) {
    return onWalletOnlyCapture(paymentIntent);
  }

  if (isPaymentGatewayBypassEnabled()) {
    return onGatewayBypassCapture(paymentIntent);
  }

  try {
    const { payload, charge } = await createTapCharge({
      paymentIntent,
      user,
      description,
    });

    paymentIntent.providerChargeId = charge.id;
    paymentIntent.providerStatus = charge.status || "";
    paymentIntent.redirectUrl = charge.transaction?.url || "";
    paymentIntent.status = paymentIntent.redirectUrl
      ? PAYMENT_STATUSES.REQUIRES_ACTION
      : PAYMENT_STATUSES.INITIATED;
    paymentIntent.requestSnapshot = payload;
    paymentIntent.providerResponse = charge;

    if (!paymentIntent.redirectUrl) {
      throw ApiError(502, "Tap did not return a payment redirect URL");
    }

    await paymentIntent.save();
    return { paymentIntent, subscription: null, dealer: null };
  } catch (error) {
    const releaseSession = await mongoose.startSession();

    try {
      releaseSession.startTransaction();
      const failedIntent = await PaymentIntent.findById(paymentIntent._id).session(
        releaseSession,
      );

      if (failedIntent) {
        await releaseHeldWalletIfNeeded({
          paymentIntent: failedIntent,
          session: releaseSession,
        });
        failedIntent.status = PAYMENT_STATUSES.FAILED;
        failedIntent.failureReason = error.message;
        await failedIntent.save({ session: releaseSession });
      }

      await releaseSession.commitTransaction();
    } catch (releaseError) {
      await releaseSession.abortTransaction();
      console.error("[payment.service.js: release failed generic payment]", releaseError);
    } finally {
      releaseSession.endSession();
    }

    throw error;
  }
};

export const initiateUserSubscriptionPaymentService = async ({
  userId,
  planId,
  listingId = null,
  useWalletBalance = false,
  addOnPlanIds = [],
  bulkDraftListingIds = [],
}) => {
  const plan = await SubscriptionPlan.findById(planId);

  if (!plan) {
    throw ApiError(404, "Subscription plan not found");
  }

  if (isIndividualListingPlan(plan)) {
    if (!listingId || !mongoose.Types.ObjectId.isValid(listingId)) {
      throw ApiError(400, "Listing id is required for individual listing plan purchase");
    }

    const existingListing = await VehicleListing.findOne({
      _id: listingId,
      owner: userId,
      isDeleted: false,
    });

    if (!existingListing) {
      throw ApiError(404, "Listing not found for this plan purchase");
    }

    const existingPaidPurchase = await ListingPlanPurchase.findOne({
      listing: existingListing._id,
      user: userId,
      status: "PAID",
    });

    if (existingPaidPurchase && !existingListing.resubmissionPaymentRequired) {
      if (
        String(existingListing.listingPlanPurchase || "") !==
        String(existingPaidPurchase._id)
      ) {
        await syncListingToPaidPurchase({
          listing: existingListing,
          purchase: existingPaidPurchase,
        });
      }

      return {
        listingPlanPurchase: existingPaidPurchase,
        payment: null,
        alreadyPurchased: true,
      };
    }

    const purchaseContext = await assertListingPlanCanBePurchased({ userId, plan, listingId });
    const listing = purchaseContext.listing;
    const resolvedPlan = purchaseContext.plan;
    const price = getPlanPriceSnapshot(resolvedPlan);
    const addOns = Array.isArray(listing.addOns) ? listing.addOns : [];
    const addOnAmount = roundMoney(
      addOns.reduce((sum, addOn) => sum + Number(addOn.priceSnapshot || 0), 0)
    );
    const amount = roundMoney(price.finalPrice + addOnAmount);
    const addOnPlanIds = addOns
      .map((addOn) => addOn.planId)
      .filter(Boolean)
      .map((planId) => String(planId));

    if (amount <= 0) {
      await assertGlobalFreeListingEligibility({ userId, plan: resolvedPlan });
      return { listingPlanPurchase: null, payment: null, requiresSubmit: true };
    }

    const user = await User.findById(userId).select("fullName name email phone countryCode countryIso");

    if (!user) {
      throw ApiError(404, "User not found");
    }

    const wallet = useWalletBalance ? await getOrCreateWalletService(userId) : null;
    const walletAmount = wallet
      ? roundMoney(Math.min(amount, Number(wallet.balance || 0)))
      : 0;

    const result = await createAndStartPaymentIntent({
      purpose: PAYMENT_PURPOSES.LISTING_PLAN_PURCHASE,
      userId,
      targetModel: "VehicleListing",
      targetId: listing._id,
      amount,
      walletAmount,
      metadata: {
        listingId: String(listing._id),
        planId: String(plan._id),
        planName: resolvedPlan.planName,
        category: resolvedPlan.category,
        planType: resolvedPlan.planType || "INDIVIDUAL_LISTING",
        invoicePricing: addOns.every((addOn) => addOn.basePriceSnapshot != null)
          ? buildInvoicePricingSnapshot([price, ...addOns.map((addOn) => ({
              finalPrice: Number(addOn.priceSnapshot || 0), vatAmount: Number(addOn.vatAmountSnapshot || 0),
              vatPercentage: Number(addOn.vatPercentageSnapshot || 0),
            }))], amount)
          : null,
        addOnPlanIds,
        addOnAmount,
      },
      currency: resolvedPlan.currency,
      user,
      description:
        addOnAmount > 0
          ? `Listing plan ${resolvedPlan.planName} with add-ons`
          : `Listing plan ${resolvedPlan.planName}`,
      onWalletOnlyCapture: async (paymentIntent) => {
        const finalized = await finalizeListingPlanPurchasePayment({ paymentIntent });
        return finalized;
      },
      onGatewayBypassCapture: async (paymentIntent) => {
        const finalized = await finalizeListingPlanPurchasePayment({
          paymentIntent,
          charge: buildBypassTapCharge(paymentIntent),
        });
        return finalized;
      },
    });

    return {
      listingPlanPurchase: result.listingPlanPurchase || null,
      payment: result.paymentIntent
        ? sanitizePaymentIntent(result.paymentIntent)
        : null,
    };
  }

  const resolvedPlan = await assertUserCanPurchasePlan({ userId, plan });

  await assertBulkDraftsReadyForPurchase({
    userId,
    plan: resolvedPlan,
    addOnPlanIds,
    draftListingIds: bulkDraftListingIds,
  });

  const corePrice = roundMoney(getPlanPriceSnapshot(resolvedPlan).finalPrice);
  const user = await User.findById(userId).select("fullName name email phone countryCode countryIso");

  if (!user) {
    throw ApiError(404, "User not found");
  }

  const bundledAddOnPlans =
    plan.category === "BULK_LISTING" && !plan.isAddOn && addOnPlanIds.length
      ? await SubscriptionPlan.find({
          _id: { $in: addOnPlanIds },
          category: "BULK_LISTING",
          status: "ACTIVE",
          isAddOn: true,
          promotionType: "BUMP_TO_TOP",
        })
      : [];
  const resolvedBundledAddOnPlans = bundledAddOnPlans.map((addOnPlan) =>
    assertPlanCountryActiveForUser({ plan: addOnPlan, user })
  );
  const addOnAmount = roundMoney(
    resolvedBundledAddOnPlans.reduce(
      (sum, addOnPlan) => sum + getPlanPriceSnapshot(addOnPlan).finalPrice,
      0,
    ),
  );
  const amount = roundMoney(corePrice + addOnAmount);

  if (amount <= 0) {
    const session = await mongoose.startSession();

    try {
      session.startTransaction();
      const [subscription] = await UserSubscription.create(
        [
          buildUserSubscriptionPayload({
            userId,
            plan: resolvedPlan,
            price: 0,
          }),
        ],
        { session },
      );

      await attachBulkDraftsToSubscription({
        userId,
        planId: resolvedPlan._id,
        subscriptionId: subscription._id,
        draftListingIds: bulkDraftListingIds,
        session,
      });

      await submitPaidBulkDraftsForReview({
        userId,
        subscription,
        addOnSubscriptions: [],
        draftListingIds: bulkDraftListingIds,
        session,
      });

      await session.commitTransaction();

      dispatchPaymentNotification(
        () => sendSubscriptionActivatedNotification({ subscriptionId: subscription._id }),
        "notification:subscriptions:free-activated",
      );

      return { subscription, payment: null };
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  const wallet = useWalletBalance ? await getOrCreateWalletService(userId) : null;
  const walletAmount = wallet
    ? roundMoney(Math.min(amount, Number(wallet.balance || 0)))
    : 0;

  const result = await createAndStartPaymentIntent({
    purpose: PAYMENT_PURPOSES.USER_SUBSCRIPTION,
    userId,
    targetModel: "SubscriptionPlan",
    targetId: plan._id,
    amount,
    walletAmount,
    metadata: {
      planId: String(plan._id),
      planName: resolvedPlan.planName,
      category: resolvedPlan.category,
      isAddOn: resolvedPlan.isAddOn,
      coreAmount: corePrice,
      invoicePricing: buildInvoicePricingSnapshot(
        [resolvedPlan, ...resolvedBundledAddOnPlans].map(getPlanPriceSnapshot), amount,
      ),
      addOnPlanIds: resolvedBundledAddOnPlans.map((addOnPlan) => String(addOnPlan._id)),
      addOnAmount,
      bulkDraftListingIds: normalizeObjectIdStrings(bulkDraftListingIds),
    },
    currency: resolvedPlan.currency,
    user,
    description: `Plan purchase ${resolvedPlan.planName}`,
    onWalletOnlyCapture: async (paymentIntent) => {
      const finalized = await finalizeUserSubscriptionPayment({ paymentIntent });
      return finalized;
    },
    onGatewayBypassCapture: async (paymentIntent) => {
      const finalized = await finalizeUserSubscriptionPayment({
        paymentIntent,
        charge: buildBypassTapCharge(paymentIntent),
      });
      return finalized;
    },
  });

  return {
    subscription: result.subscription || null,
    payment: result.paymentIntent
      ? sanitizePaymentIntent(result.paymentIntent)
      : null,
  };
};

export const initiateDealerSubscriptionPaymentService = async ({
  dealerId,
  userId,
  paymentMethod,
}) => {
  const dealer = await Dealer.findOne({
    _id: dealerId,
    user: userId,
  });

  if (!dealer) {
    throw ApiError(404, "Dealer profile not found");
  }

  if (dealer.status === "PENDING_VERIFICATION") {
    throw ApiError(409, "Dealer profile has already been submitted.");
  }

  if (!dealer.selectedPlan?.plan) {
    throw ApiError(400, "No plan selected");
  }

  const selectedDealerAddOns = Array.isArray(dealer.selectedAddOns) ? dealer.selectedAddOns : [];
  const addOnAmount = roundMoney(
    selectedDealerAddOns.reduce((sum, addOn) => sum + Number(addOn.amount || 0), 0),
  );
  const amount = roundMoney(Number(dealer.selectedPlan.amount || 0) + addOnAmount);
  const normalizedMethod = normalizePaymentMethod(paymentMethod);
  const user = await User.findById(userId).select("fullName name email phone countryCode countryIso");

  if (!user) {
    throw ApiError(404, "User not found");
  }

  const selectedPlanDoc = await SubscriptionPlan.findById(dealer.selectedPlan.plan);
  const resolvedDealerPlan = assertPlanCountryActiveForUser({
    plan: selectedPlanDoc,
    user,
  });
  let invoicePricing = null;
  const invoiceAddOnDocs = selectedDealerAddOns.length
    ? await SubscriptionPlan.find({ _id: { $in: selectedDealerAddOns.map((addOn) => addOn.plan) } })
    : [];
  if (invoiceAddOnDocs.length === selectedDealerAddOns.length) {
    try {
      const prices = [resolvedDealerPlan, ...invoiceAddOnDocs.map((plan) => assertPlanCountryActiveForUser({ plan, user }))].map(getPlanPriceSnapshot);
      invoicePricing = buildInvoicePricingSnapshot(prices, amount);
    } catch {
      // An old saved add-on quote may no longer have active pricing. Do not invent its tax.
    }
  }
  const selectedPlanNameSnapshot = getPlanNameSnapshot(
    dealer.selectedPlan.planNameSnapshot,
    resolvedDealerPlan,
    "Dealer Plan",
  );

  const wallet = normalizedMethod === "WALLET" ? await getOrCreateWalletService(userId) : null;
  const walletAmount = wallet
    ? roundMoney(Math.min(amount, Number(wallet.balance || 0)))
    : 0;

  const result = await createAndStartPaymentIntent({
    purpose: PAYMENT_PURPOSES.DEALER_SUBSCRIPTION,
    userId,
    targetModel: "Dealer",
    targetId: dealer._id,
    amount,
    walletAmount,
    metadata: {
      dealerId: String(dealer._id),
      planId: String(dealer.selectedPlan.plan),
      planName: selectedPlanNameSnapshot,
      durationDays: dealer.selectedPlan.durationDays,
      coreAmount: roundMoney(dealer.selectedPlan.amount),
      invoicePricing,
      addOnAmount,
      addOnPlanIds: selectedDealerAddOns.map((addOn) => String(addOn.plan)),
      renewal: dealer.pendingRenewal?.isRenewal
        ? {
            previousSubscription: String(dealer.pendingRenewal.previousSubscription || ""),
            listingCount: dealer.pendingRenewal.selectedListingIds?.length || 0,
            advertisementCounts: Object.fromEntries(
              Object.entries(
                dealer.pendingRenewal.selectedAdvertisementIdsByType || {},
              ).map(([category, ids]) => [category, Array.isArray(ids) ? ids.length : 0]),
            ),
          }
        : null,
      redirectContext: dealer.status === "APPROVED" ? "DEALER_DASHBOARD" : "DEALER_ONBOARDING",
    },
    currency: resolvedDealerPlan.currency,
    user,
    description: `Dealer subscription ${selectedPlanNameSnapshot}`,
    onWalletOnlyCapture: async (paymentIntent) => {
      const finalized = await finalizeDealerSubscriptionPayment({ paymentIntent });
      return finalized;
    },
    onGatewayBypassCapture: async (paymentIntent) => {
      const finalized = await finalizeDealerSubscriptionPayment({
        paymentIntent,
        charge: buildBypassTapCharge(paymentIntent),
      });
      return finalized;
    },
  });

  if (result.paymentIntent?._id) {
    dealer.payment = {
      ...(dealer.payment || {}),
      paymentMethod: getPaymentMethodFromIntent(result.paymentIntent),
      status:
        result.paymentIntent.status === PAYMENT_STATUSES.CAPTURED ? "PAID" : "PENDING",
      paymentIntent: result.paymentIntent._id,
      paymentReference: result.paymentIntent.publicId,
    };
    await dealer.save();
  }

  return {
    dealer: result.dealer || dealer,
    subscription: result.subscription || null,
    payment: result.paymentIntent
      ? sanitizePaymentIntent(result.paymentIntent)
      : null,
  };
};

const buildTerminalTapReturnResponse = async (paymentIntent) => {
  const response = sanitizePaymentIntent(paymentIntent);

  if (paymentIntent.purpose === PAYMENT_PURPOSES.USER_SUBSCRIPTION) {
    const subscriptionId =
      paymentIntent.targetModel === "UserSubscription"
        ? paymentIntent.targetId
        : (
            await UserSubscription.findOne({
              paymentIntent: paymentIntent._id,
            }).select("_id")
          )?._id || null;

    return { ...response, subscriptionId };
  }

  if (paymentIntent.purpose === PAYMENT_PURPOSES.LISTING_PLAN_PURCHASE) {
    const purchase =
      paymentIntent.targetModel === "ListingPlanPurchase"
        ? await ListingPlanPurchase.findById(paymentIntent.targetId).select(
            "_id listing",
          )
        : await ListingPlanPurchase.findOne({
            paymentIntent: paymentIntent._id,
          }).select("_id listing");

    return {
      ...response,
      listingPlanPurchaseId: purchase?._id || null,
      listingId: purchase?.listing || null,
    };
  }

  if (paymentIntent.purpose === PAYMENT_PURPOSES.DEALER_SUBSCRIPTION) {
    const subscriptionId =
      paymentIntent.targetModel === "DealerSubscription"
        ? paymentIntent.targetId
        : (
            await DealerSubscription.findOne({
              paymentIntent: paymentIntent._id,
            }).select("_id")
          )?._id || null;
    const dealerId = paymentIntent.metadata?.dealerId || null;

    return { ...response, subscriptionId, dealerId };
  }

  return response;
};

export const processTapReturnService = async (tapChargeId) => {
  const localIntent = await PaymentIntent.findOne({
    provider: PAYMENT_PROVIDERS.TAP,
    providerChargeId: tapChargeId,
  });

  if (localIntent && TERMINAL_PAYMENT_STATUSES.includes(localIntent.status)) {
    // The webhook often wins the race in live mode; returning the local terminal
    // state avoids an extra Tap retrieve call on the user-facing return path.
    return buildTerminalTapReturnResponse(localIntent);
  }

  const charge = await retrieveTapCharge(tapChargeId);
  const paymentIntent = await findPaymentIntentForCharge(charge);

  if (!paymentIntent) {
    throw ApiError(404, "Payment intent not found for Tap charge");
  }

  assertChargeMatchesIntent({ charge, paymentIntent });

  if (paymentIntent.purpose === PAYMENT_PURPOSES.ADVERTISEMENT) {
    const finalizedIntent = await finalizeAdvertisementPayment({
      paymentIntent,
      charge,
    });

    return sanitizePaymentIntent(finalizedIntent);
  }

  if (paymentIntent.purpose === PAYMENT_PURPOSES.USER_SUBSCRIPTION) {
    const result = await finalizeUserSubscriptionPayment({
      paymentIntent,
      charge,
    });

    return {
      ...sanitizePaymentIntent(result.paymentIntent),
      subscriptionId: result.subscription?._id || null,
    };
  }

  if (paymentIntent.purpose === PAYMENT_PURPOSES.LISTING_PLAN_PURCHASE) {
    const result = await finalizeListingPlanPurchasePayment({
      paymentIntent,
      charge,
    });

    return {
      ...sanitizePaymentIntent(result.paymentIntent),
      listingPlanPurchaseId: result.listingPlanPurchase?._id || null,
      listingId: result.listingPlanPurchase?.listing || null,
    };
  }

  if (paymentIntent.purpose === PAYMENT_PURPOSES.DEALER_SUBSCRIPTION) {
    const result = await finalizeDealerSubscriptionPayment({
      paymentIntent,
      charge,
    });

    return {
      ...sanitizePaymentIntent(result.paymentIntent),
      subscriptionId: result.subscription?._id || null,
      dealerId: result.dealer?._id || null,
    };
  }

  throw ApiError(400, "Unsupported payment purpose");
};

export const processTapWebhookService = async ({ payload, headers }) => {
  const receivedHash = headers.hashstring || headers.Hashstring || "";
  const { computedHash, isValid } = verifyTapWebhookHash({
    payload,
    receivedHash,
  });

  const isRefundEvent =
    String(payload?.object || payload?.type || "").toLowerCase().includes("refund") ||
    Boolean(payload?.charge_id || payload?.charge?.id);

  const event = await PaymentEvent.create({
    provider: PAYMENT_PROVIDERS.TAP,
    eventType: payload?.object || payload?.type || "charge",
    providerChargeId: isRefundEvent
      ? payload?.charge_id || payload?.charge?.id || ""
      : payload?.id || "",
    status: isValid
      ? PAYMENT_EVENT_STATUSES.VERIFIED
      : PAYMENT_EVENT_STATUSES.REJECTED,
    signatureValid: isValid,
    receivedHash,
    computedHash,
    payload,
    headers: {
      hashstring: receivedHash,
      "user-agent": headers["user-agent"],
    },
  });

  if (!isValid) {
    throw ApiError(401, "Invalid Tap webhook signature");
  }

  try {
    if (isRefundEvent) {
      await processTapRefundWebhookService(payload);
      event.status = PAYMENT_EVENT_STATUSES.PROCESSED;
      event.processedAt = new Date();
      await event.save();
      return { success: true };
    }

    const charge = await retrieveTapCharge(payload.id);
    const paymentIntent = await findPaymentIntentForCharge(charge);

    if (!paymentIntent) {
      throw ApiError(404, "Payment intent not found for Tap webhook");
    }

    assertChargeMatchesIntent({ charge, paymentIntent });

    event.paymentIntent = paymentIntent._id;

    if (paymentIntent.purpose === PAYMENT_PURPOSES.ADVERTISEMENT) {
      await finalizeAdvertisementPayment({ paymentIntent, charge });
    } else if (paymentIntent.purpose === PAYMENT_PURPOSES.USER_SUBSCRIPTION) {
      await finalizeUserSubscriptionPayment({ paymentIntent, charge });
    } else if (paymentIntent.purpose === PAYMENT_PURPOSES.LISTING_PLAN_PURCHASE) {
      await finalizeListingPlanPurchasePayment({ paymentIntent, charge });
    } else if (paymentIntent.purpose === PAYMENT_PURPOSES.DEALER_SUBSCRIPTION) {
      await finalizeDealerSubscriptionPayment({ paymentIntent, charge });
    } else {
      throw ApiError(400, "Unsupported payment purpose");
    }

    event.status = PAYMENT_EVENT_STATUSES.PROCESSED;
    event.processedAt = new Date();
    await event.save();

    return { success: true };
  } catch (error) {
    event.status = PAYMENT_EVENT_STATUSES.FAILED;
    event.errorMessage = error.message;
    await event.save();
    throw error;
  }
};

export const getPaymentStatusService = async ({ paymentId, userId }) => {
  const paymentIntent = await PaymentIntent.findOne({
    publicId: String(paymentId).toUpperCase(),
    user: userId,
  });

  if (!paymentIntent) {
    throw ApiError(404, "Payment not found");
  }

  return sanitizePaymentIntent(paymentIntent);
};

export const expireStalePaymentIntentsService = async ({
  now = new Date(),
  limit = 100,
} = {}) => {
  const staleIntents = await PaymentIntent.find({
    status: { $in: FINALIZABLE_PAYMENT_STATUSES },
    expiresAt: { $ne: null, $lt: now },
  })
    .sort({ expiresAt: 1 })
    .limit(limit);
  let expired = 0;
  let walletHoldsReleased = 0;

  for (const staleIntent of staleIntents) {
    const session = await mongoose.startSession();

    try {
      session.startTransaction();

      const lockedIntent = await PaymentIntent.findOne({
        _id: staleIntent._id,
        status: { $in: FINALIZABLE_PAYMENT_STATUSES },
        expiresAt: { $ne: null, $lt: now },
      }).session(session);

      if (!lockedIntent) {
        await session.commitTransaction();
        continue;
      }

      // Expiry must release reserved wallet money so abandoned Tap sessions do
      // not leave customer wallet balance locked indefinitely.
      const releasedHold = await releaseHeldWalletIfNeeded({
        paymentIntent: lockedIntent,
        session,
      });

      lockedIntent.status = PAYMENT_STATUSES.EXPIRED;
      lockedIntent.failureReason = "Payment session expired";
      await lockedIntent.save({ session });
      await session.commitTransaction();

      expired += 1;
      if (releasedHold) {
        walletHoldsReleased += 1;
      }
    } catch (error) {
      await session.abortTransaction();
      throw error;
    } finally {
      session.endSession();
    }
  }

  return {
    scanned: staleIntents.length,
    expired,
    walletHoldsReleased,
  };
};
