import mongoose from "mongoose";

import ApiError from "../../utils/ApiError.js";
import {
  notifySafely,
  sendListingLimitReachedNotification,
} from "../notifications/notification.service.js";
import { initiateUserSubscriptionPaymentService } from "../payment/payment.service.js";
import VehicleListing, { LISTING_SOURCES } from "../vehicleListing/vehicleListing.model.js";
import ListingPlanPurchase from "../listingPlanPurchase/listingPlanPurchase.model.js";
import SubscriptionPlan from "../subscriptionPlan/subscriptionPlan.model.js";
import User from "../user/user.model.js";
import Dealer from "../dealer/dealer.model.js";
import { translateDocument, translateDocuments } from "../translation/translation.service.js";
import UserSubscription, {
  USER_SUBSCRIPTION_SOURCES,
} from "./userSubscription.model.js";
import {
  isIndividualListingPlan,
  resolvePlanForCountry,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";

const USER_SUBSCRIPTION_TRANSLATION_PATHS = ["planNameSnapshot", "featuresSnapshot"];

const isPackageExpired = (subscription) =>
  subscription.expiresAt && new Date(subscription.expiresAt) <= new Date();

const hasRemainingSubscriptionQuota = (subscription, reservedCount = 0) => {
  if (isPackageExpired(subscription)) {
    return false;
  }

  if (
    subscription.activeListingCountSnapshot === null ||
    subscription.activeListingCountSnapshot === undefined
  ) {
    return true;
  }

  return (
    subscription.listingsUsed + reservedCount <
    subscription.activeListingCountSnapshot
  );
};

const getDealerBusinessSubscriptionIds = async (userId) => {
  const dealers = await Dealer.find({
    user: userId,
    "business.businessSubscriptionRef": { $ne: null },
  }).select("business.businessSubscriptionRef");

  return dealers
    .map((dealer) => dealer.business?.businessSubscriptionRef)
    .filter(Boolean);
};

const countBulkReservedListings = (userId, subscriptionId) =>
  VehicleListing.countDocuments({
    owner: userId,
    subscriptionUsed: subscriptionId,
    isBulkListing: true,
    listingSource: LISTING_SOURCES.USER_BULK,
    status: { $in: ["DRAFT", "PENDING_REVIEW"] },
    isDeleted: false,
  });

const getBulkQuotaSnapshot = async (userId, subscription) => {
  const [draftCount, pendingReviewCount] = await Promise.all([
    VehicleListing.countDocuments({
      owner: userId,
      subscriptionUsed: subscription._id,
      isBulkListing: true,
      listingSource: LISTING_SOURCES.USER_BULK,
      status: "DRAFT",
      isDeleted: false,
    }),
    VehicleListing.countDocuments({
      owner: userId,
      subscriptionUsed: subscription._id,
      isBulkListing: true,
      listingSource: LISTING_SOURCES.USER_BULK,
      status: "PENDING_REVIEW",
      isDeleted: false,
    }),
  ]);

  const maxListings = subscription.activeListingCountSnapshot;
  const usedListings = subscription.listingsUsed || 0;
  const reservedListings = draftCount + pendingReviewCount;
  const remainingListings =
    maxListings === null || maxListings === undefined
      ? null
      : Math.max(maxListings - usedListings - reservedListings, 0);

  return {
    maxListings,
    usedListings,
    draftCount,
    pendingReviewCount,
    reservedListings,
    remainingListings,
    activatedAt: subscription.activatedAt,
    expiresAt: subscription.expiresAt,
    isAwaitingFirstApproval: !subscription.activatedAt,
  };
};

export const purchasePlanService = async (
  userId,
  planId,
  {
    useWalletBalance = false,
    listingId = null,
    addOnPlanIds = [],
    bulkDraftListingIds = [],
  } = {},
) =>
  initiateUserSubscriptionPaymentService({
    userId,
    planId,
    listingId,
    useWalletBalance,
    addOnPlanIds,
    bulkDraftListingIds,
  });

export const getMySubscriptionsService = async (userId, language = "en") => {
  try {
    const subscriptions = await UserSubscription.aggregate([
      { $match: { user: new mongoose.Types.ObjectId(userId) } },
      { $sort: { purchasedAt: -1 } },
      {
        $project: {
          plan: 1,
          subscriptionSource: 1,
          dealer: 1,
          dealerSubscription: 1,
          planNameSnapshot: 1,
          category: 1,
          status: 1,
          pricingTierSnapshot: 1,
          pricePaid: 1,
          activeListingCountSnapshot: 1,
          listingsUsed: 1,
          listingDurationSnapshot: 1,
          maxPhotosSnapshot: 1,
          maxVideosSnapshot: 1,
          promotionTypeSnapshot: 1,
          isAddOn: 1,
          addOnSubscriptions: 1,
          activatedAt: 1,
          expiresAt: 1,
          purchasedAt: 1,
          payment: 1,
          paymentStatus: 1,
          translations: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ]);

    return translateDocuments({
      documents: subscriptions,
      model: UserSubscription,
      language,
      paths: USER_SUBSCRIPTION_TRANSLATION_PATHS,
    });
  } catch (error) {
    console.error(
      error.stack ||
        "[userSubscription.service.js: getMySubscriptionsService] Unknown error",
    );
    throw error;
  }
};

export const getUsableSubscriptionService = async (userId, category, language = "en") => {
  try {
    const dealerBusinessSubscriptionIds =
      category === "BULK_LISTING" ? await getDealerBusinessSubscriptionIds(userId) : [];
    const candidates = await UserSubscription.find({
      user: userId,
      category,
      status: "ACTIVE",
      ...(category === "BULK_LISTING"
        ? {
            _id: { $nin: dealerBusinessSubscriptionIds },
            subscriptionSource: { $ne: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS },
          }
        : {}),
    }).sort({ purchasedAt: 1 });

    let usable = null;

    if (category === "BULK_LISTING") {
      for (const subscription of candidates) {
        const reservedCount = await countBulkReservedListings(userId, subscription._id);

        if (hasRemainingSubscriptionQuota(subscription, reservedCount)) {
          usable = subscription;
          break;
        }
      }
    } else {
      usable = candidates.find((subscription) => hasRemainingSubscriptionQuota(subscription));
    }

    return translateDocument({
      document: usable || null,
      model: UserSubscription,
      language,
      paths: USER_SUBSCRIPTION_TRANSLATION_PATHS,
    });
  } catch (error) {
    console.error(
      error.stack ||
        "[userSubscription.service.js: getUsableSubscriptionService] Unknown error",
    );
    throw error;
  }
};

export const consumeListingSlotService = async (userId, subscriptionId) => {
  const session = await mongoose.startSession();
  let exhaustedSubscriptionId = null;

  try {
    session.startTransaction();

    const subscription = await UserSubscription.findOne({
      _id: subscriptionId,
      user: userId,
    }).session(session);

    if (!subscription) {
      throw ApiError(404, "Subscription not found");
    }

    if (subscription.status !== "ACTIVE") {
      throw ApiError(400, "This plan is no longer active");
    }

    const hasQuota =
      subscription.activeListingCountSnapshot === null ||
      subscription.activeListingCountSnapshot === undefined ||
      subscription.listingsUsed < subscription.activeListingCountSnapshot;

    if (!hasQuota) {
      throw ApiError(403, "This plan has no remaining listing quota");
    }

    subscription.listingsUsed += 1;

    if (
      subscription.activeListingCountSnapshot !== null &&
      subscription.activeListingCountSnapshot !== undefined &&
      subscription.listingsUsed >= subscription.activeListingCountSnapshot
    ) {
      subscription.status = "EXHAUSTED";
      exhaustedSubscriptionId = subscription._id;
    }

    await subscription.save({ session });
    await session.commitTransaction();

    if (exhaustedSubscriptionId) {
      await notifySafely(
        () =>
          sendListingLimitReachedNotification({
            subscriptionId: exhaustedSubscriptionId,
          }),
        "notification:subscriptions:slot-limit",
      );
    }

    return subscription;
  } catch (error) {
    await session.abortTransaction();

    console.error(
      error.stack ||
        "[userSubscription.service.js: consumeListingSlotService] Unknown error",
    );
    throw error;
  } finally {
    session.endSession();
  }
};

export const getUsableSubscriptionsListService = async (userId, category, language = "en") => {
  try {
    const dealerBusinessSubscriptionIds =
      category === "BULK_LISTING" ? await getDealerBusinessSubscriptionIds(userId) : [];
    const candidates = await UserSubscription.aggregate([
      {
        $match: {
          user: new mongoose.Types.ObjectId(userId),
          category,
          status: "ACTIVE",
          ...(category === "BULK_LISTING"
            ? {
                _id: { $nin: dealerBusinessSubscriptionIds },
                subscriptionSource: { $ne: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS },
              }
            : {}),
        },
      },
      { $sort: { purchasedAt: 1 } },
      {
        $project: {
          plan: 1,
          planNameSnapshot: 1,
          category: 1,
          status: 1,
          pricingTierSnapshot: 1,
          pricePaid: 1,
          activeListingCountSnapshot: 1,
          listingsUsed: 1,
          listingDurationSnapshot: 1,
          maxPhotosSnapshot: 1,
          maxVideosSnapshot: 1,
          promotionTypeSnapshot: 1,
          isAddOn: 1,
          addOnSubscriptions: 1,
          activatedAt: 1,
          expiresAt: 1,
          purchasedAt: 1,
          payment: 1,
          paymentStatus: 1,
          translations: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ]);

    if (category !== "BULK_LISTING") {
      const usableCandidates = candidates.filter((subscription) =>
        hasRemainingSubscriptionQuota(subscription),
      );

      return translateDocuments({
        documents: usableCandidates,
        model: UserSubscription,
        language,
        paths: USER_SUBSCRIPTION_TRANSLATION_PATHS,
      });
    }

    const withRemaining = [];

    for (const subscription of candidates) {
      const reservedCount = await countBulkReservedListings(userId, subscription._id);

      if (hasRemainingSubscriptionQuota(subscription, reservedCount)) {
        const subscriptionObject = { ...subscription };
        subscriptionObject.bulkQuota = await getBulkQuotaSnapshot(userId, subscription);
        withRemaining.push(subscriptionObject);
      }
    }

    return translateDocuments({
      documents: withRemaining,
      model: UserSubscription,
      language,
      paths: USER_SUBSCRIPTION_TRANSLATION_PATHS,
    });
  } catch (error) {
    console.error(
      error.stack ||
        "[userSubscription.service.js: getUsableSubscriptionsListService] Unknown error",
    );
    throw error;
  }
};

const getFreeListingLimitPolicy = async ({ user, category }) => {
  const query = {
    status: "ACTIVE",
    isAddOn: { $ne: true },
  };

  if (category) {
    query.category = category;
  } else {
    query.category = { $in: ["CARS_BIKES", "COMMERCIAL_VEHICLES", "HEAVY_EQUIPMENT"] };
  }

  const plans = await SubscriptionPlan.find(query).lean();
  const freePlans = plans
    .map((plan) => resolvePlanForCountry(plan, user.countryIso))
    .filter(
      (plan) =>
        plan.isSelectable &&
        isIndividualListingPlan(plan) &&
        Number(plan.finalPrice || 0) <= 0,
    );

  const limitedPlans = freePlans.filter((plan) => plan.freeListingLimitEnabled);

  if (!limitedPlans.length) {
    return { enabled: false, limit: null };
  }

  return {
    enabled: true,
    limit: Math.max(
      1,
      ...limitedPlans.map((plan) => Number(plan.freeListingLimitCount || 1)),
    ),
  };
};

const FREE_PLAN_UNAVAILABLE_MESSAGE = "Free Plan is unavailable";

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

export const getFreeListingEligibilityService = async (userId, category = "") => {
  const user = await User.findById(userId).select("countryIso countryCode email phone isPhoneVerified");

  if (!user) {
    throw ApiError(404, "User not found");
  }

  if (!user.isPhoneVerified || !user.countryCode || !user.phone) {
    return {
      eligible: false,
      reason: FREE_PLAN_UNAVAILABLE_MESSAGE,
    };
  }

  user.email = normalizeEmail(user.email);
  user.phone = normalizePhone(user.phone);

  const policy = await getFreeListingLimitPolicy({ user, category });

  if (!policy.enabled) {
    return {
      eligible: true,
      reason: "",
      unlimited: true,
    };
  }

  const usedFreeListingCount = await ListingPlanPurchase.countDocuments({
    isFreePlan: true,
    status: "PAID",
    $or: buildFreeListingIdentityFilters({ userId, user }),
  });

  if (usedFreeListingCount >= policy.limit) {
    return {
      eligible: false,
      reason: FREE_PLAN_UNAVAILABLE_MESSAGE,
    };
  }

  const legacyFreeUserIds = await User.distinct("_id", buildLegacyFreeUserQuery(user));

  const legacyFreeSubscription = await UserSubscription.findOne({
    user: { $in: [...legacyFreeUserIds, userId] },
    pricePaid: 0,
    category: { $in: ["CARS_BIKES", "COMMERCIAL_VEHICLES", "HEAVY_EQUIPMENT"] },
  });

  if (usedFreeListingCount + (legacyFreeSubscription ? 1 : 0) >= policy.limit) {
    return {
      eligible: false,
      reason: FREE_PLAN_UNAVAILABLE_MESSAGE,
    };
  }

  return {
    eligible: true,
    reason: "",
  };
};
