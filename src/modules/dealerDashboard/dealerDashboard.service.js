import mongoose from "mongoose";
import VehicleListing, { LISTING_SOURCES } from "../vehicleListing/vehicleListing.model.js";
import { ViewLog } from "../vehicleListing/vehicleListing.model.js";
import { getListingDaysMeta } from "../vehicleListing/vehicleListing.service.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import { buildDealerSubscriptionDisplayMeta } from "../dealerSubscription/dealerSubscription.utils.js";
import Dealer from "../dealer/dealer.model.js";
import Lead from "../leads/lead.model.js";
import { countDealerLeadsService } from "../leads/lead.service.js";
import UserSubscription, {
  USER_SUBSCRIPTION_SOURCES,
} from "../userSubscription/userSubscription.model.js";
import Advertisement from "../advertisement/advertisement.model.js";
import {
  ACTIVE_ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_CATEGORY_LABELS,
} from "../advertisementSubscription/advertisementSubscription.constants.js";

const WEEKDAY_FORMAT = { weekday: "short" };
const CYCLE_CHANGE_NOTICE_HOURS = 48;
const CYCLE_CHANGE_NOTICE_MS = CYCLE_CHANGE_NOTICE_HOURS * 60 * 60 * 1000;

const buildCycleChangeNotification = (subscription, now = new Date()) => {
  if (
    !subscription?.launchOfferApplied ||
    !subscription?.lastCycleProcessedAt ||
    Number(subscription?.cycleNumber || 1) <= 1
  ) {
    return null;
  }

  const changedAt = new Date(subscription.lastCycleProcessedAt);
  if (Number.isNaN(changedAt.getTime())) return null;

  const expiresAt = new Date(changedAt.getTime() + CYCLE_CHANGE_NOTICE_MS);
  if (expiresAt <= now) return null;

  return {
    visible: true,
    title: "Monthly cycle changed",
    message: "Please renew your listings and advertisements.",
    changedAt,
    expiresAt,
  };
};

const buildEmptyWeeklyViews = () => {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    days.push({
      day: date.toLocaleDateString("en-US", WEEKDAY_FORMAT),
      views: 0,
    });
  }
  return days;
};

// 4 rolling weekly buckets, oldest first, e.g. "Week 1" (22-28 days ago)
// through "Week 4" (last 7 days) — mirrors buildEmptyWeeklyViews' shape so
// the frontend's fallbackData("month") lines up if this is ever empty.
const buildEmptyMonthlyViews = () =>
  ["Week 1", "Week 2", "Week 3", "Week 4"].map((day) => ({ day, views: 0 }));

const getSubscriptionStatus = async (dealer) => {
  if (!dealer) {
    return { daysRemaining: null, daysLabel: "N/A" };
  }

  const dealerSubscription = await DealerSubscription.findOne({
    dealer: dealer._id,
    isAddOn: { $ne: true },
    status: "ACTIVE",
  }).populate("plan");

  if (!dealerSubscription?.endDate) {
    return { daysRemaining: null, daysLabel: "N/A" };
  }

  const displayMeta = buildDealerSubscriptionDisplayMeta(dealerSubscription);
  const businessSubscription = dealer.business?.businessSubscriptionRef
    ? await UserSubscription.findById(dealer.business.businessSubscriptionRef).lean()
    : null;
  const listingLimit =
    businessSubscription?.activeListingCountSnapshot ??
    dealerSubscription.plan?.activeListingCount ??
    dealerSubscription.plan?.listingLimit ??
    null;
  const advertisementLimitsByPlacement = {
    HOME_PAGE_BANNER:
      dealerSubscription.homepageBannerSnapshot ?? dealerSubscription.plan?.homepageBanner ?? null,
    LISTING_BANNER:
      dealerSubscription.listingBannerSnapshot ?? dealerSubscription.plan?.listingBanner ?? null,
    SMALL_ADVERTISEMENT_SPACE:
      dealerSubscription.smallAdsSpaceSnapshot ?? dealerSubscription.plan?.smallAdsSpace ?? null,
  };
  const advertisementLimit = Object.values(advertisementLimitsByPlacement).reduce(
    (sum, value) => sum + Number(value || 0),
    0
  );

  return {
    _id: dealerSubscription._id,
    planNameSnapshot: dealerSubscription.planNameSnapshot,
    status: dealerSubscription.status,
    startDate: dealerSubscription.startDate,
    endDate: dealerSubscription.endDate,
    amount: dealerSubscription.amount,
    currency: dealerSubscription.currency,
    daysRemaining: displayMeta.daysRemaining,
    daysLabel: displayMeta.daysLabel,
    daysTotal: displayMeta.daysTotal,
    daysUsed: displayMeta.daysUsed,
    offerReason: displayMeta.offerReason,
    cycleChangeNotification: buildCycleChangeNotification(dealerSubscription),
    limits: {
      listings: listingLimit,
      advertisements: advertisementLimit || null,
      advertisementsByPlacement: advertisementLimitsByPlacement,
    },
  };
};

const buildAdPlacementUsage = (usedByPlacement = {}, limitsByPlacement = {}) =>
  ACTIVE_ADVERTISEMENT_CATEGORIES.map((category) => ({
    category,
    label: ADVERTISEMENT_CATEGORY_LABELS[category] || category,
    used: Number(usedByPlacement[category] || 0),
    limit: limitsByPlacement?.[category] ?? null,
  }));

const getFeaturedDealerStatus = async (dealer) => {
  if (!dealer) {
    return {
      purchased: false,
      active: false,
      status: "NONE",
      daysRemaining: null,
      daysLabel: "Not purchased",
    };
  }

  const featuredDealerSubscription = await DealerSubscription.findOne({
    dealer: dealer._id,
    isAddOn: true,
    promotionTypeSnapshot: "FEATURED_DEALER",
  })
    .sort({ createdAt: -1 })
    .lean();

  if (!featuredDealerSubscription) {
    return {
      purchased: false,
      active: false,
      status: "NONE",
      daysRemaining: null,
      daysLabel: "Not purchased",
    };
  }

  const now = new Date();
  const hasEndDate = Boolean(featuredDealerSubscription.endDate);
  const isActive =
    featuredDealerSubscription.status === "ACTIVE" &&
    (!hasEndDate || new Date(featuredDealerSubscription.endDate) > now);
  const displayMeta = buildDealerSubscriptionDisplayMeta(featuredDealerSubscription);

  return {
    _id: featuredDealerSubscription._id,
    planNameSnapshot:
      featuredDealerSubscription.planNameSnapshot || "Featured Dealer",
    purchased: true,
    active: isActive,
    status: isActive ? "ACTIVE" : featuredDealerSubscription.status || "INACTIVE",
    startDate: featuredDealerSubscription.startDate,
    endDate: featuredDealerSubscription.endDate,
    amount: featuredDealerSubscription.amount,
    currency: featuredDealerSubscription.currency,
    daysRemaining: isActive ? displayMeta.daysRemaining : 0,
    daysLabel: isActive ? displayMeta.daysLabel : "Expired",
    daysTotal: displayMeta.daysTotal,
    daysUsed: displayMeta.daysUsed,
  };
};

// Real per-day view counts from ViewLog, scoped to this dealer, last 7 days.
// Falls back to zeroed days if there's no dealer profile yet.
const getWeeklyViews = async (dealer) => {
  if (!dealer) return buildEmptyWeeklyViews();

  const sevenDaysAgo = new Date();
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
  sevenDaysAgo.setHours(0, 0, 0, 0);

  const results = await ViewLog.aggregate([
    {
      $match: {
        dealerId: dealer._id,
        counted: { $ne: false },
        viewedAt: { $gte: sevenDaysAgo },
      },
    },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$viewedAt" } },
        views: { $sum: 1 },
      },
    },
  ]);

  const countsByDate = new Map(results.map((r) => [r._id, r.views]));

  const weeklyViews = [];
  for (let i = 6; i >= 0; i--) {
    const date = new Date();
    date.setDate(date.getDate() - i);
    const key = date.toISOString().slice(0, 10);
    weeklyViews.push({
      day: date.toLocaleDateString("en-US", WEEKDAY_FORMAT),
      views: countsByDate.get(key) || 0,
    });
  }

  return weeklyViews;
};

// Real view counts from ViewLog for the last 28 days, bucketed into 4
// rolling weeks (Week 1 = oldest, Week 4 = most recent 7 days). Same
// aggregation shape as getWeeklyViews, just grouped further into weeks
// instead of returned as individual days.
const getMonthlyViews = async (dealer) => {
  if (!dealer) return buildEmptyMonthlyViews();

  const windowStart = new Date();
  windowStart.setDate(windowStart.getDate() - 27); // 28-day rolling window
  windowStart.setHours(0, 0, 0, 0);

  const results = await ViewLog.aggregate([
    {
      $match: {
        dealerId: dealer._id,
        counted: { $ne: false },
        viewedAt: { $gte: windowStart },
      },
    },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$viewedAt" } },
        views: { $sum: 1 },
      },
    },
  ]);

  const countsByDate = new Map(results.map((r) => [r._id, r.views]));

  const monthlyViews = [];
  // weekOffset 3 = oldest week (days 21-27 ago), weekOffset 0 = most
  // recent week (days 0-6 ago). Labeled Week 1 (oldest) -> Week 4 (newest).
  for (let weekOffset = 3; weekOffset >= 0; weekOffset--) {
    let weekViews = 0;
    for (let dayInWeek = 0; dayInWeek < 7; dayInWeek++) {
      const date = new Date();
      date.setDate(date.getDate() - (weekOffset * 7 + dayInWeek));
      const key = date.toISOString().slice(0, 10);
      weekViews += countsByDate.get(key) || 0;
    }
    monthlyViews.push({ day: `Week ${4 - weekOffset}`, views: weekViews });
  }

  return monthlyViews;
};

// Top 5 vehicles by views, with brand/model populated (so the UI shows real
// names instead of raw ObjectIds) and leadsCount / daysLabel attached the
// same way getMyListingsService computes them, so both screens agree.
const getTopVehicles = async (userId) => {
  const vehicles = await VehicleListing.find({
    owner: userId,
    status: "PUBLISHED",
    isDeleted: false,
  })
    .sort({ viewCount: -1 })
    .limit(5)
    .populate("vehicleInfo.brand", "name")
    .populate("vehicleInfo.catalogModel", "name")
    .lean();

  if (!vehicles.length) return [];

  const listingIds = vehicles.map((vehicle) => vehicle._id);

  const leadCounts = await Lead.aggregate([
    { $match: { listingId: { $in: listingIds } } },
    { $group: { _id: "$listingId", count: { $sum: 1 } } },
  ]);

  const leadCountByListingId = new Map(
    leadCounts.map((item) => [String(item._id), item.count])
  );

  return vehicles.map((vehicle) => {
    const daysMeta = getListingDaysMeta(vehicle);

    return {
      ...vehicle,
      // DashboardPage.jsx / TopPerformingVehicles.jsx read `vehicle.views`,
      // not `vehicle.viewCount` — alias it here.
      views: vehicle.viewCount || 0,
      leadsCount: leadCountByListingId.get(String(vehicle._id)) || 0,
      daysRemaining: daysMeta.daysRemaining,
      daysLabel: daysMeta.daysLabel,
    };
  });
};

export const getDealerDashboardSummary = async (userId) => {
  // Active listings, total views, and the weekly chart are all scoped to
  // this dealer's profile — if the user has no Dealer record yet, every
  // dealer-specific number returns 0 / empty instead of guessing.
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });
  const userObjectId = mongoose.Types.ObjectId.isValid(userId)
    ? new mongoose.Types.ObjectId(userId)
    : userId;

  if (!dealer) {
    return {
      stats: {
        activeListings: 0,
        draftListings: 0,
        pendingApprovalListings: 0,
        totalViews: 0,
        leadsReceived: 0,
        totalListingsUsed: 0,
        advertisementsUsed: 0,
        advertisementPlacements: buildAdPlacementUsage(),
      },
      subscription: { daysRemaining: null, daysLabel: "N/A" },
      featuredDealer: {
        purchased: false,
        active: false,
        status: "NONE",
        daysRemaining: null,
        daysLabel: "Not purchased",
      },
      weeklyViews: buildEmptyWeeklyViews(),
      topVehicles: [],
    };
  }

  const dealerSubscriptionId = dealer.subscription || null;
  const dealerPlanListingMatch = {
    owner: userId,
    dealer: dealer._id,
    listingSource: LISTING_SOURCES.DEALER_BUSINESS,
    dealerSubscriptionUsed: dealerSubscriptionId,
    isDeleted: false,
  };
  const now = new Date();

  const [
    activeListings,
    draftListings,
    pendingApprovalListings,
    dealerBusinessSubscription,
    advertisementsUsedByPlacement,
    viewResult,
    topVehicles,
    subscription,
    featuredDealer,
    weeklyViews,
    leadsReceived,
  ] =
    await Promise.all([
      // Matches the same "counts as active" definition getMyListingsService
      // uses for public active listings while keeping the dashboard scoped to
      // dealer business listings only.
      VehicleListing.countDocuments({
        ...dealerPlanListingMatch,
        status: "PUBLISHED",
        isActive: true,
        isBlocked: false,
        isSold: { $ne: true },
        $or: [
          { expiresAt: null },
          { expiresAt: { $exists: false } },
          { expiresAt: { $gt: now } },
        ],
      }),

      VehicleListing.countDocuments({
        ...dealerPlanListingMatch,
        status: "DRAFT",
      }),

      VehicleListing.countDocuments({
        ...dealerPlanListingMatch,
        status: "PENDING_REVIEW",
      }),

      UserSubscription.findOne({
        user: userId,
        dealer: dealer._id,
        dealerSubscription: dealerSubscriptionId,
        subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
        category: "BULK_LISTING",
        status: { $in: ["ACTIVE", "EXHAUSTED"] },
      }),

      Advertisement.aggregate([
        {
          $match: {
            isDeleted: false,
            createdByUser: userObjectId,
            dealerSubscription: dealerSubscriptionId,
            paymentMethod: "DEALER_PLAN",
            paymentStatus: "PAID",
            status: { $in: ["PENDING", "APPROVED", "ACTIVE"] },
          },
        },
        { $group: { _id: "$category", count: { $sum: 1 } } },
      ]),

      VehicleListing.aggregate([
        { $match: { owner: userId, isDeleted: false } },
        { $group: { _id: null, totalViews: { $sum: "$viewCount" } } },
      ]),

      getTopVehicles(userId),

      getSubscriptionStatus(dealer),
      getFeaturedDealerStatus(dealer),
      getWeeklyViews(dealer),
      countDealerLeadsService(userId),
    ]);

  const totalViews = viewResult.length ? viewResult[0].totalViews : 0;
  const adUsedByPlacement = Object.fromEntries(
    advertisementsUsedByPlacement.map((item) => [item._id, item.count])
  );
  const advertisementPlacements = buildAdPlacementUsage(
    adUsedByPlacement,
    subscription?.limits?.advertisementsByPlacement
  );
  const advertisementsUsed = advertisementPlacements.reduce(
    (sum, item) => sum + Number(item.used || 0),
    0
  );
  const totalListingsUsed = Number(dealerBusinessSubscription?.listingsUsed || 0);

  return {
    stats: {
      activeListings,
      draftListings,
      pendingApprovalListings,
      totalViews,
      leadsReceived,
      totalListingsUsed,
      advertisementsUsed,
      advertisementPlacements,
    },
    subscription,
    featuredDealer,
    weeklyViews,
    topVehicles,
  };
};

// Standalone monthly-views fetch, used by the dashboard's "This Month"
// dropdown option. Kept separate from getDealerDashboardSummary (rather
// than always computed alongside it) since it's only needed on demand.
export const getDealerDashboardMonthlyViews = async (userId) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });
  return getMonthlyViews(dealer);
};
