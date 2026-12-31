import mongoose from "mongoose";

import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import ListingPlanPurchase from "../listingPlanPurchase/listingPlanPurchase.model.js";
import SubscriptionPlan from "./subscriptionPlan.model.js";
import UserSubscription from "../userSubscription/userSubscription.model.js";
import ApiError from "../../utils/ApiError.js";
import { translateDocuments } from "../translation/translation.service.js";
import {
  BAHRAIN_COUNTRY_ISO,
  resolvePlanForCountry,
} from "./subscriptionPlan.countryPricing.js";

const ACTIVE_LISTING_ALLOWED_CATEGORIES = ["BULK_LISTING", "BUSINESS_PAGE"];
const AD_SPACE_ALLOWED_CATEGORIES = ["BUSINESS_PAGE", "ADVERTISEMENT"];
const DEFAULT_HISTORY_LIMIT = 20;
const MAX_HISTORY_LIMIT = 100;

const hasProvidedValue = (payload, key) =>
  Object.prototype.hasOwnProperty.call(payload, key) &&
  payload[key] !== null &&
  payload[key] !== undefined &&
  payload[key] !== "";

const normalizeLaunchOfferLabel = (updates = {}) => {
  if (Object.prototype.hasOwnProperty.call(updates, "launchOfferLabel")) {
    updates.launchOfferLabel =
      String(updates.launchOfferLabel || "Launch Offer").trim() || "Launch Offer";
  }
  return updates;
};

const assertPlanFieldRules = ({ existingPlan = null, payload }) => {
  const category = payload.category || existingPlan?.category;
  const isAddOn =
    Object.prototype.hasOwnProperty.call(payload, "isAddOn")
      ? Boolean(payload.isAddOn)
      : Boolean(existingPlan?.isAddOn);
  const promotionType = payload.promotionType || existingPlan?.promotionType;
  const allowsActiveListingCount =
    (!isAddOn && ACTIVE_LISTING_ALLOWED_CATEGORIES.includes(category)) ||
    (isAddOn && category === "BULK_LISTING" && promotionType === "BUMP_TO_TOP");

  if (isAddOn && promotionType === "FEATURED_DEALER" && category !== "BUSINESS_PAGE") {
    throw ApiError(400, "Featured dealer add-on is only allowed for Business Showcase plans");
  }

  if (!allowsActiveListingCount && hasProvidedValue(payload, "activeListingCount")) {
    throw ApiError(
      400,
      "Active listing count is only allowed for Bulk Listing and Business Showcase core plans"
    );
  }

  if (!allowsActiveListingCount && hasProvidedValue(payload, "listingLimit")) {
    throw ApiError(
      400,
      "Listing limit is only allowed for Bulk Listing and Business Showcase core plans"
    );
  }

  if ((category !== "BULK_LISTING" || isAddOn) && hasProvidedValue(payload, "minimumActiveVehicles")) {
    throw ApiError(400, "Minimum active vehicles is only allowed for Bulk Listing plans");
  }

  const allowsAdSpace = !isAddOn && AD_SPACE_ALLOWED_CATEGORIES.includes(category);

  for (const key of ["homepageBanner", "listingBanner", "smallAdsSpace"]) {
    if (!allowsAdSpace && hasProvidedValue(payload, key)) {
      throw ApiError(
        400,
        `${key} is only allowed for Business Showcase and Advertisement core plans`
      );
    }
  }
};

export const createSubscriptionPlanService = async (payload) => {
  try {
    normalizeLaunchOfferLabel(payload);
    assertPlanFieldRules({ payload });

    const existingPlan = await SubscriptionPlan.findOne({
      planNameNormalized: payload.planName.trim().toLowerCase().replace(/\s+/g, ""),
      category: payload.category,
    });

    if (existingPlan) {
      throw ApiError(
        409,
        "A plan with this name already exists in this category"
      );
    }
    const plan = await SubscriptionPlan.create(payload);

    return plan;
  } catch (error) {
    console.error(
      error.stack || "[subscriptionPlan.service.js: createSubscriptionPlanService] Unknown error"
    );
    throw error;
  }
};

const PLAN_PROJECTION = {
  planName: 1,
  planNameNormalized: 1,
  category: 1,
  planType: 1,
  pricingGroup: 1,
  applicableCategories: 1,
  description: 1,
  pricingTiers: 1,
  activeListingCount: 1,
  listingLimit: 1,
  listingDuration: 1,
  themeColor: 1,
  maxPhotos: 1,
  maxVideos: 1,
  promotionType: 1,
  minimumActiveVehicles: 1,
  homepageBanner: 1,
  listingBanner: 1,
  smallAdsSpace: 1,
  isAddOn: 1,
  status: 1,
  displayOrder: 1,
  hasVehicleVideo: 1,
  visibility: 1,
  hasFeaturedListing: 1,
  hasAutomaticListingRefresh: 1,
  hasWhatsappPhoneEnquiries: 1,
  requiresAdminApproval: 1,
  features: 1,
  businessFeatures: 1,
  basePrice: 1,
  vatEnabled: 1,
  vatPercentage: 1,
  taxName: 1,
  vatAmount: 1,
  finalPrice: 1,
  isMostPopular: 1,
  launchOfferEnabled: 1,
  launchOfferLabel: 1,
  launchOfferFreeMonths: 1,
  launchOfferFirstPurchaseOnly: 1,
  countryPricing: 1,
  createdAt: 1,
  updatedAt: 1,
  translations: 1,
};

export const getPlansByCategoryService = async (category, country = BAHRAIN_COUNTRY_ISO) => {
  try {
    const plans = await SubscriptionPlan.aggregate([
      { $match: { category } },
      { $sort: { displayOrder: 1, createdAt: 1 } },
      { $project: PLAN_PROJECTION },
    ]);

    return plans.map((plan) => resolvePlanForCountry(plan, country));
  } catch (error) {
    console.error(
      error.stack || "[subscriptionPlan.service.js: getPlansByCategoryService] Unknown error"
    );
    throw error;
  }
};

export const getTrialSubscriptionPlans = async ({ planCategory, addOn, id, search, page, limit }) => {
  const filter = { category: planCategory, status: "ACTIVE" };
  if (addOn) {
    filter.isAddOn = true;
    filter.$or = [
      { promotionType: { $in: ["BUMP_TO_TOP", "HOMEPAGE_FEATURED"] } },
      { planName: /bump|homepage/i },
    ];
  } else {
    filter.isAddOn = { $ne: true };
  }
  if (id) filter._id = id;
  if (search) filter.planName = new RegExp(search.replace(/[|\\{}()[\]^$+*?.-]/g, "\\$&"), "i");
  const plans = await SubscriptionPlan.find(filter)
    .sort({ displayOrder: 1, createdAt: 1, _id: 1 })
    .skip((page - 1) * limit)
    .limit(limit + 1)
    .select(PLAN_PROJECTION)
    .lean();
  return plans.map((plan) => resolvePlanForCountry(plan, BAHRAIN_COUNTRY_ISO));
};

export const getPlanByIdService = async (planId) => {
  try {
    const plan = await SubscriptionPlan.findById(planId);

    if (!plan) {
      throw ApiError(404, "Subscription plan not found");
    }

    return plan;
  } catch (error) {
    console.error(
      error.stack || "[subscriptionPlan.service.js: getPlanByIdService] Unknown error"
    );
    throw error;
  }
};

export const updateSubscriptionPlanService = async (planId, updates) => {
  try {
    normalizeLaunchOfferLabel(updates);
    const plan = await SubscriptionPlan.findById(planId);

    if (!plan) {
      throw ApiError(404, "Subscription plan not found");
    }

    assertPlanFieldRules({ existingPlan: plan, payload: updates });

    Object.assign(plan, updates);

    await plan.save();

    return plan;
  } catch (error) {
    console.error(
      error.stack || "[subscriptionPlan.service.js: updateSubscriptionPlanService] Unknown error"
    );
    throw error;
  }
};

export const bulkUpdateSubscriptionPlansService = async (plans) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const updatedPlans = [];

    for (const item of plans) {
      const plan = await SubscriptionPlan.findById(item.id).session(session);

      if (!plan) {
        throw ApiError(404, `Subscription plan not found: ${item.id}`);
      }

      const { id, ...updates } = item;
      normalizeLaunchOfferLabel(updates);
      assertPlanFieldRules({ existingPlan: plan, payload: updates });
      Object.assign(plan, updates);
      await plan.save({ session });

      updatedPlans.push(plan);
    }

    await session.commitTransaction();

    return updatedPlans;
  } catch (error) {
    await session.abortTransaction();

    console.error(
      error.stack || "[subscriptionPlan.service.js: bulkUpdateSubscriptionPlansService] Unknown error"
    );
    throw error;
  } finally {
    session.endSession();
  }
};

export const deleteSubscriptionPlanService = async (planId) => {
  try {
    const plan = await SubscriptionPlan.findById(planId);

    if (!plan) {
      throw ApiError(404, "Subscription plan not found");
    }

    await plan.deleteOne();

    return { id: planId };
  } catch (error) {
    console.error(
      error.stack || "[subscriptionPlan.service.js: deleteSubscriptionPlanService] Unknown error"
    );
    throw error;
  }
};

export const bulkDeleteSubscriptionPlansService = async (ids) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const existingCount = await SubscriptionPlan.countDocuments({
      _id: { $in: ids },
    }).session(session);

    if (existingCount !== ids.length) {
      throw ApiError(404, "One or more plans not found");
    }

    await SubscriptionPlan.deleteMany({ _id: { $in: ids } }).session(session);

    await session.commitTransaction();

    return { deletedIds: ids };
  } catch (error) {
    await session.abortTransaction();

    console.error(
      error.stack || "[subscriptionPlan.service.js: bulkDeleteSubscriptionPlansService] Unknown error"
    );
    throw error;
  } finally {
    session.endSession();
  }
};

export const getPublicPlansByCategoryService = async (
  category,
  country,
  language = "en",
) => {
  try {
    const plans = await SubscriptionPlan.aggregate([
      {
        $match: {
          category,
          status: "ACTIVE",
        },
      },
      { $sort: { displayOrder: 1, createdAt: 1 } },
      { $project: PLAN_PROJECTION },
    ]);
    const resolvedPlans = plans.map((plan) => resolvePlanForCountry(plan, country));

    return translateDocuments({
      documents: resolvedPlans,
      model: SubscriptionPlan,
      language,
      paths: ["planName", "description", "features"],
    });
  } catch (error) {
    console.error(
      error.stack || "[subscriptionPlan.service.js: getPublicPlansByCategoryService] Unknown error"
    );
    throw error;
  }
};

const clampHistoryLimit = (limit) =>
  Math.min(Math.max(Number(limit) || DEFAULT_HISTORY_LIMIT, 1), MAX_HISTORY_LIMIT);

const getSubscriberName = ({ user, dealer }) =>
  dealer?.business?.name ||
  dealer?.user?.fullName ||
  user?.fullName ||
  user?.email ||
  "Unknown subscriber";

const getSubscriberCountry = ({ user, dealer }) =>
  dealer?.location?.country || user?.countryIso || dealer?.user?.countryIso || "";

const formatHistoryItem = (item, source) => {
  const user = item.user || null;
  const dealer = item.dealer || null;
  const amount =
    source === "dealer"
      ? item.amount
      : source === "listing"
        ? item.finalPrice
        : item.pricePaid;
  const purchasedAt = item.purchasedAt || item.createdAt;

  return {
    id: String(item._id),
    subId: item.subId || String(item._id).slice(-8).toUpperCase(),
    source,
    subscriber: getSubscriberName({ user, dealer }),
    country: getSubscriberCountry({ user, dealer }),
    plan: item.planNameSnapshot || "Subscription",
    category: item.category || (source === "dealer" ? "BUSINESS_PAGE" : ""),
    amount: Number(amount || 0),
    currency: item.currency || "BHD",
    status: item.status || "-",
    startDate: item.startDate || item.activatedAt || purchasedAt || null,
    endDate: item.endDate || item.expiresAt || null,
    purchasedAt,
  };
};

const getRecentHistorySourceItems = async (limit) => {
  const [listingPurchases, userSubscriptions, dealerSubscriptions] = await Promise.all([
    ListingPlanPurchase.find({})
      .sort({ purchasedAt: -1, createdAt: -1 })
      .limit(limit)
      .populate("user", "fullName email countryIso")
      .lean(),
    UserSubscription.find({})
      .sort({ purchasedAt: -1, createdAt: -1 })
      .limit(limit)
      .populate("user", "fullName email countryIso")
      .lean(),
    DealerSubscription.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate({
        path: "dealer",
        select: "business user location",
        populate: { path: "user", select: "fullName email countryIso" },
      })
      .lean(),
  ]);

  return [
    ...listingPurchases.map((item) => formatHistoryItem(item, "listing")),
    ...userSubscriptions.map((item) => formatHistoryItem(item, "user")),
    ...dealerSubscriptions.map((item) => formatHistoryItem(item, "dealer")),
  ];
};

export const getSubscriptionHistoryService = async ({ page = 1, limit = DEFAULT_HISTORY_LIMIT } = {}) => {
  try {
    const resolvedPage = Math.max(Number(page) || 1, 1);
    const resolvedLimit = clampHistoryLimit(limit);
    const sourceLimit = resolvedPage * resolvedLimit;

    const [
      listingPurchaseCount,
      paidListingPurchaseCount,
      userSubscriptionCount,
      dealerSubscriptionCount,
      activeUserSubscriptionCount,
      activeDealerSubscriptionCount,
      listingRevenue,
      userRevenue,
      dealerRevenue,
      sourceItems,
    ] = await Promise.all([
      ListingPlanPurchase.countDocuments({}),
      ListingPlanPurchase.countDocuments({ status: "PAID" }),
      UserSubscription.countDocuments({}),
      DealerSubscription.countDocuments({}),
      UserSubscription.countDocuments({ status: "ACTIVE" }),
      DealerSubscription.countDocuments({ status: "ACTIVE" }),
      ListingPlanPurchase.aggregate([
        { $match: { status: "PAID" } },
        { $group: { _id: null, total: { $sum: "$finalPrice" } } },
      ]),
      UserSubscription.aggregate([
        { $match: { status: { $ne: "CANCELLED" } } },
        { $group: { _id: null, total: { $sum: "$pricePaid" } } },
      ]),
      DealerSubscription.aggregate([
        { $match: { status: { $ne: "CANCELLED" } } },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      getRecentHistorySourceItems(sourceLimit),
    ]);

    const items = sourceItems
      .sort((a, b) => new Date(b.purchasedAt || 0) - new Date(a.purchasedAt || 0))
      .slice((resolvedPage - 1) * resolvedLimit, resolvedPage * resolvedLimit);
    const total =
      listingPurchaseCount + userSubscriptionCount + dealerSubscriptionCount;
    const revenue =
      Number(listingRevenue[0]?.total || 0) +
      Number(userRevenue[0]?.total || 0) +
      Number(dealerRevenue[0]?.total || 0);

    return {
      stats: {
        totalSubscribers: total,
        activeSubscribers:
          paidListingPurchaseCount + activeUserSubscriptionCount + activeDealerSubscriptionCount,
        totalRevenue: revenue,
        currency: "BHD",
      },
      items,
      pagination: {
        page: resolvedPage,
        limit: resolvedLimit,
        total,
        totalPages: Math.max(Math.ceil(total / resolvedLimit), 1),
      },
    };
  } catch (error) {
    console.error(
      error.stack || "[subscriptionPlan.service.js: getSubscriptionHistoryService] Unknown error"
    );
    throw error;
  }
};
