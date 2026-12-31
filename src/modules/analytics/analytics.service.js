import Advertisement from "../advertisement/advertisement.model.js";
import Category from "../catalog/models/category.model.js";
import Dealer from "../dealer/dealer.model.js";
import Lead from "../leads/lead.model.js";
import ListingPlanPurchase from "../listingPlanPurchase/listingPlanPurchase.model.js";
import { PaymentIntent } from "../payment/payment.model.js";
import { adminUserTypeLookupStages } from "../user/adminUserType.service.js";
import User from "../user/user.model.js";
import UserSubscription from "../userSubscription/userSubscription.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import {
  WalletTransaction,
  WalletRefundSource,
  WalletWithdrawalRequest,
} from "../wallet/wallet.model.js";
import { getNormalizedAdminCountry } from "../../utils/adminCountryFilter.js";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COUNTRY_LABELS = {
  AE: "UAE",
  SA: "KSA",
  KW: "Kuwait",
  BH: "Bahrain",
  QA: "Qatar",
  OM: "Oman",
};
const SUCCESSFUL_PAYMENT_STATUSES = ["CAPTURED"];
const REVENUE_WITHDRAWAL_STATUSES = [
  "COMPLETED",
  "PARTIALLY_COMPLETED",
  "PAID",
];
const DEFAULT_ANALYTICS_TIMEZONE = { name: "Asia/Bahrain", offsetMinutes: 180 };
const ANALYTICS_TIMEZONES = {
  AE: { name: "Asia/Dubai", offsetMinutes: 240 },
  SA: { name: "Asia/Riyadh", offsetMinutes: 180 },
  KW: { name: "Asia/Kuwait", offsetMinutes: 180 },
  BH: DEFAULT_ANALYTICS_TIMEZONE,
  QA: { name: "Asia/Qatar", offsetMinutes: 180 },
  OM: { name: "Asia/Muscat", offsetMinutes: 240 },
};
const COUNTRY_CURRENCY_MAP = {
  BH: "BHD",
  SA: "SAR",
  AE: "AED",
  QA: "QAR",
  KW: "KWD",
  OM: "OMR",
};

const toMoney = (value) => Number(Number(value || 0).toFixed(3));
const compactNumber = (value) => Number(value || 0);

const formatMonthLabel = (year, month) => `${MONTH_NAMES[month - 1]} ${year}`;

const ACTIVITY_LIMIT_DEFAULT = 8;
const ACTIVITY_LIMIT_MAX = 200;

const clampActivityLimit = (limit) => {
  const parsed = Number(limit || ACTIVITY_LIMIT_DEFAULT);

  if (!Number.isFinite(parsed)) return ACTIVITY_LIMIT_DEFAULT;

  return Math.min(ACTIVITY_LIMIT_MAX, Math.max(1, Math.trunc(parsed)));
};

const prettifyStatus = (status = "") =>
  String(status || "")
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ") || "Active";

const getCountry = (country) => getNormalizedAdminCountry(country);

const getAnalyticsCurrency = (country) => {
  const normalizedCountry = getCountry(country);

  return normalizedCountry ? COUNTRY_CURRENCY_MAP[normalizedCountry.iso] || "BHD" : null;
};

const normalizeCurrency = (currency) =>
  String(currency || "BHD").trim().toUpperCase() || "BHD";

const getCurrencyBreakdown = (rows = [], valueKey = "total") =>
  rows
    .map((row) => ({
      currency: normalizeCurrency(row._id?.currency || row._id),
      amount: toMoney(row[valueKey]),
    }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => a.currency.localeCompare(b.currency));

const getTotalFromBreakdown = (breakdown = []) =>
  toMoney(breakdown.reduce((sum, row) => sum + Number(row.amount || 0), 0));

const getNetCurrencyBreakdown = (revenueRows = [], withdrawalRows = []) => {
  const currencyMap = new Map();

  revenueRows.forEach((row) => {
    const currency = normalizeCurrency(row._id?.currency || row._id);
    currencyMap.set(
      currency,
      toMoney((currencyMap.get(currency) || 0) + Number(row.total || 0)),
    );
  });

  withdrawalRows.forEach((row) => {
    const currency = normalizeCurrency(row._id?.currency || row._id);
    currencyMap.set(
      currency,
      toMoney((currencyMap.get(currency) || 0) - Number(row.total || 0)),
    );
  });

  return [...currencyMap.entries()]
    .map(([currency, amount]) => ({
      currency,
      amount: toMoney(Math.max(0, amount)),
    }))
    .filter((row) => row.amount > 0)
    .sort((a, b) => a.currency.localeCompare(b.currency));
};

const getWithdrawalCompletedDateExpression = () => ({
  $ifNull: ["$paidAt", "$updatedAt"],
});

const getAnalyticsTimezone = (country) => {
  const normalizedCountry = getCountry(country);

  return ANALYTICS_TIMEZONES[normalizedCountry?.iso] || DEFAULT_ANALYTICS_TIMEZONE;
};

const getDatePartsForTimezone = (date, timezone) => {
  const shiftedDate = new Date(date.getTime() + timezone.offsetMinutes * 60 * 1000);

  return {
    year: shiftedDate.getUTCFullYear(),
    month: shiftedDate.getUTCMonth(),
    day: shiftedDate.getUTCDate(),
  };
};

const parseDateParts = (value, fallbackDate, timezone) => {
  if (typeof value === "string") {
    const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);

    if (match) {
      return {
        year: Number(match[1]),
        month: Number(match[2]) - 1,
        day: Number(match[3]),
      };
    }
  }

  const date = value ? new Date(value) : fallbackDate;

  if (Number.isNaN(date.getTime())) return null;

  return getDatePartsForTimezone(date, timezone);
};

const makeTimezoneDate = (
  { year, month, day },
  timezone,
  hours = 0,
  minutes = 0,
  seconds = 0,
  milliseconds = 0,
) =>
  new Date(
    Date.UTC(year, month, day, hours, minutes, seconds, milliseconds) -
      timezone.offsetMinutes * 60 * 1000,
  );

const withUserCountryStages = (country, localField = "user") => {
  const normalizedCountry = getCountry(country);

  if (!normalizedCountry) return [];

  return [
    {
      $lookup: {
        from: User.collection.name,
        localField,
        foreignField: "_id",
        as: "__countryUser",
        pipeline: [{ $project: { countryIso: 1 } }],
      },
    },
    { $unwind: "$__countryUser" },
    { $match: { "__countryUser.countryIso": normalizedCountry.iso } },
  ];
};

const addLocationCountryMatch = (match, country, field = "location.country") => {
  const normalizedCountry = getCountry(country);

  return normalizedCountry
    ? { ...match, [field]: { $in: normalizedCountry.aliases } }
    : match;
};

const addUserCountryMatch = (match, country, field = "countryIso") => {
  const normalizedCountry = getCountry(country);

  return normalizedCountry ? { ...match, [field]: normalizedCountry.iso } : match;
};

const getDefaultRange = (timezone = DEFAULT_ANALYTICS_TIMEZONE) => {
  const now = getDatePartsForTimezone(new Date(), timezone);

  return {
    from: makeTimezoneDate({ year: now.year, month: 0, day: 1 }, timezone),
    to: makeTimezoneDate({ year: now.year, month: 11, day: 31 }, timezone, 23, 59, 59, 999),
  };
};

const parseRange = (query = {}, timezone = DEFAULT_ANALYTICS_TIMEZONE) => {
  const fallback = getDefaultRange(timezone);
  const fromParts = parseDateParts(query.from, fallback.from, timezone);
  const toParts = parseDateParts(query.to, fallback.to, timezone);

  if (!fromParts || !toParts) {
    return fallback;
  }

  let from = makeTimezoneDate(fromParts, timezone);
  let to = makeTimezoneDate(toParts, timezone, 23, 59, 59, 999);

  if (from > to) {
    from = makeTimezoneDate(toParts, timezone);
    to = makeTimezoneDate(fromParts, timezone, 23, 59, 59, 999);
  }

  return { from, to };
};

const buildMonthBuckets = (from, to, timezone = DEFAULT_ANALYTICS_TIMEZONE) => {
  const buckets = [];
  const fromParts = getDatePartsForTimezone(from, timezone);
  const toParts = getDatePartsForTimezone(to, timezone);
  const cursor = new Date(Date.UTC(fromParts.year, fromParts.month, 1));
  const end = new Date(Date.UTC(toParts.year, toParts.month, 1));

  while (cursor <= end) {
    buckets.push({
      year: cursor.getUTCFullYear(),
      month: cursor.getUTCMonth() + 1,
      label: formatMonthLabel(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1),
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return buckets;
};

const revenueByPurposePipeline = ({ from, to, country, timezone }) => [
  {
    $match: {
      status: { $in: SUCCESSFUL_PAYMENT_STATUSES },
      paidAt: { $gte: from, $lte: to },
    },
  },
  ...withUserCountryStages(country),
  {
    $group: {
      _id: {
        year: { $year: { date: "$paidAt", timezone: timezone.name } },
        month: { $month: { date: "$paidAt", timezone: timezone.name } },
        purpose: "$purpose",
        currency: "$currency",
      },
      amount: { $sum: "$amount" },
      transactions: { $sum: 1 },
    },
  },
];

const withdrawalsByCurrencyPipeline = ({ from = null, to = null, country }) => [
  {
    $addFields: {
      __completedAt: getWithdrawalCompletedDateExpression(),
    },
  },
  {
    $match: {
      status: { $in: REVENUE_WITHDRAWAL_STATUSES },
      ...(from && to ? { __completedAt: { $gte: from, $lte: to } } : {}),
    },
  },
  ...withUserCountryStages(country),
  { $unwind: "$refundItems" },
  {
    $match: {
      "refundItems.status": "SUCCEEDED",
      "refundItems.amount": { $gt: 0 },
    },
  },
  {
    $group: {
      _id: "$refundItems.currency",
      total: { $sum: "$refundItems.amount" },
    },
  },
];

const withdrawalsByMonthPipeline = ({ from, to, country, timezone }) => [
  {
    $addFields: {
      __completedAt: getWithdrawalCompletedDateExpression(),
    },
  },
  {
    $match: {
      status: { $in: REVENUE_WITHDRAWAL_STATUSES },
      __completedAt: { $gte: from, $lte: to },
    },
  },
  ...withUserCountryStages(country),
  { $unwind: "$refundItems" },
  {
    $match: {
      "refundItems.status": "SUCCEEDED",
      "refundItems.amount": { $gt: 0 },
    },
  },
  {
    $lookup: {
      from: WalletRefundSource.collection.name,
      localField: "refundItems.source",
      foreignField: "_id",
      as: "__refundSource",
      pipeline: [{ $project: { paymentIntent: 1 } }],
    },
  },
  { $unwind: { path: "$__refundSource", preserveNullAndEmptyArrays: true } },
  {
    $lookup: {
      from: PaymentIntent.collection.name,
      localField: "__refundSource.paymentIntent",
      foreignField: "_id",
      as: "__paymentIntent",
      pipeline: [{ $project: { purpose: 1 } }],
    },
  },
  { $unwind: { path: "$__paymentIntent", preserveNullAndEmptyArrays: true } },
  {
    $group: {
      _id: {
        year: { $year: { date: "$__completedAt", timezone: timezone.name } },
        month: { $month: { date: "$__completedAt", timezone: timezone.name } },
        currency: "$refundItems.currency",
        purpose: "$__paymentIntent.purpose",
      },
      amount: { $sum: "$refundItems.amount" },
    },
  },
];

const mergeMonthlyRevenue = (buckets, groupedRows = []) => {
  const map = new Map(
    buckets.map((bucket) => [
      `${bucket.year}-${bucket.month}`,
      {
        ...bucket,
        adRevenue: 0,
        subRevenue: 0,
        total: 0,
        transactions: 0,
        currencyBreakdown: [],
        __currencyMap: new Map(),
      },
    ]),
  );

  groupedRows.forEach((row) => {
    const key = `${row._id.year}-${row._id.month}`;
    const item = map.get(key);

    if (!item) return;

    const amount = toMoney(row.amount);
    const purpose = String(row._id.purpose || "");
    const currency = normalizeCurrency(row._id.currency);
    const currencyItem =
      item.__currencyMap.get(currency) ||
      {
        currency,
        adRevenue: 0,
        subRevenue: 0,
        total: 0,
      };

    if (purpose.includes("ADVERTISEMENT")) {
      item.adRevenue = toMoney(item.adRevenue + amount);
      currencyItem.adRevenue = toMoney(currencyItem.adRevenue + amount);
    } else {
      item.subRevenue = toMoney(item.subRevenue + amount);
      currencyItem.subRevenue = toMoney(currencyItem.subRevenue + amount);
    }

    item.total = toMoney(item.total + amount);
    currencyItem.total = toMoney(currencyItem.total + amount);
    item.transactions += row.transactions || 0;
    item.__currencyMap.set(currency, currencyItem);
  });

  return [...map.values()].map(({ __currencyMap, ...item }) => {
    const currencyBreakdown = [...__currencyMap.values()].sort((a, b) =>
      a.currency.localeCompare(b.currency),
    );

    return {
      ...item,
      currency: currencyBreakdown.length === 1 ? currencyBreakdown[0].currency : null,
      currencyBreakdown,
    };
  });
};

const subtractMonthlyWithdrawals = (monthlyRows = [], withdrawalRows = []) => {
  const withdrawalMap = new Map();

  withdrawalRows.forEach((row) => {
    const key = `${row._id.year}-${row._id.month}`;
    const currency = normalizeCurrency(row._id.currency);
    const amount = toMoney(row.amount);
    const purpose = String(row._id.purpose || "");
    const current = withdrawalMap.get(key) || {
      total: 0,
      currencyMap: new Map(),
    };
    const currencyItem =
      current.currencyMap.get(currency) || {
        adRevenue: 0,
        subRevenue: 0,
        total: 0,
      };

    current.total = toMoney(current.total + amount);
    currencyItem.total = toMoney(currencyItem.total + amount);

    if (purpose.includes("ADVERTISEMENT")) {
      currencyItem.adRevenue = toMoney(currencyItem.adRevenue + amount);
    } else {
      currencyItem.subRevenue = toMoney(currencyItem.subRevenue + amount);
    }

    current.currencyMap.set(currency, currencyItem);
    withdrawalMap.set(key, current);
  });

  return monthlyRows.map((row) => {
    const withdrawal = withdrawalMap.get(`${row.year}-${row.month}`);

    if (!withdrawal) return row;

    const currencyMap = new Map(
      (row.currencyBreakdown || []).map((item) => [
        normalizeCurrency(item.currency),
        {
          ...item,
          adRevenue: Number(item.adRevenue || 0),
          subRevenue: Number(item.subRevenue || 0),
          total: Number(item.total || 0),
        },
      ]),
    );

    withdrawal.currencyMap.forEach((withdrawalItem, currency) => {
      const item =
        currencyMap.get(currency) || {
          currency,
          adRevenue: 0,
          subRevenue: 0,
          total: 0,
        };

      item.adRevenue = toMoney(
        Math.max(0, item.adRevenue - withdrawalItem.adRevenue),
      );
      item.subRevenue = toMoney(
        Math.max(0, item.subRevenue - withdrawalItem.subRevenue),
      );
      item.total = toMoney(Math.max(0, item.total - withdrawalItem.total));
      currencyMap.set(currency, item);
    });

    const currencyBreakdown = [...currencyMap.values()]
      .filter((item) => Number(item.total || 0) > 0)
      .sort((a, b) => a.currency.localeCompare(b.currency));
    const total = toMoney(Math.max(0, Number(row.total || 0) - withdrawal.total));

    return {
      ...row,
      adRevenue: toMoney(
        Math.max(
          0,
          Number(row.adRevenue || 0) -
            [...withdrawal.currencyMap.values()].reduce(
              (sum, item) => sum + Number(item.adRevenue || 0),
              0,
            ),
        ),
      ),
      subRevenue: toMoney(
        Math.max(
          0,
          Number(row.subRevenue || 0) -
            [...withdrawal.currencyMap.values()].reduce(
              (sum, item) => sum + Number(item.subRevenue || 0),
              0,
            ),
        ),
      ),
      total,
      currency: currencyBreakdown.length === 1 ? currencyBreakdown[0].currency : row.currency,
      currencyBreakdown,
    };
  });
};

const buildRecentActivities = async ({
  limit = ACTIVITY_LIMIT_DEFAULT,
  country = "",
} = {}) => {
  const finalLimit = clampActivityLimit(limit);
  const perCollectionLimit = Math.max(finalLimit, 20);
  const userCollection = User.collection.name;

  const [
    dealerActivities,
    listingActivities,
    advertisementActivities,
    userActivities,
    subscriptionActivities,
    walletActivities,
    paymentActivities,
  ] = await Promise.all([
    Dealer.aggregate([
      { $match: addLocationCountryMatch({ status: { $ne: "DRAFT" } }, country) },
      { $sort: { updatedAt: -1 } },
      { $limit: perCollectionLimit },
      {
        $project: {
          type: "dealer",
          name: { $ifNull: ["$business.name", "Dealer"] },
          action: {
            $switch: {
              branches: [
                { case: { $eq: ["$status", "APPROVED"] }, then: "Dealer Approved" },
                { case: { $eq: ["$status", "REJECTED"] }, then: "Dealer Rejected" },
                { case: { $eq: ["$status", "INCOMPLETE"] }, then: "Dealer Marked Incomplete" },
                { case: { $eq: ["$status", "PENDING_VERIFICATION"] }, then: "Dealer Registered" },
              ],
              default: "Dealer Updated",
            },
          },
          status: "$status",
          at: "$updatedAt",
        },
      },
    ]),
    VehicleListing.aggregate([
      {
        $match: addLocationCountryMatch(
          { isDeleted: { $ne: true }, status: { $ne: "DRAFT" } },
          country,
        ),
      },
      { $sort: { updatedAt: -1 } },
      { $limit: perCollectionLimit },
      {
        $lookup: {
          from: userCollection,
          localField: "owner",
          foreignField: "_id",
          as: "owner",
        },
      },
      { $unwind: { path: "$owner", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          type: "vehicle",
          name: {
            $ifNull: [
              "$vehicleInfo.title",
              { $ifNull: ["$owner.fullName", "$listingId"] },
            ],
          },
          action: {
            $switch: {
              branches: [
                { case: { $eq: ["$status", "PENDING_REVIEW"] }, then: "Vehicle Submitted" },
                { case: { $eq: ["$status", "PUBLISHED"] }, then: "Vehicle Approved" },
                { case: { $eq: ["$status", "REJECTED"] }, then: "Vehicle Rejected" },
                { case: { $eq: ["$status", "EXPIRED"] }, then: "Vehicle Expired" },
              ],
              default: "Vehicle Updated",
            },
          },
          status: "$status",
          at: "$updatedAt",
        },
      },
    ]),
    Advertisement.aggregate([
      { $match: { isDeleted: { $ne: true }, status: { $ne: "DRAFT" } } },
      ...withUserCountryStages(country, "createdByUser"),
      { $sort: { updatedAt: -1 } },
      { $limit: perCollectionLimit },
      {
        $lookup: {
          from: userCollection,
          localField: "createdByUser",
          foreignField: "_id",
          as: "createdByUser",
        },
      },
      { $unwind: { path: "$createdByUser", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          type: "advertisement",
          name: {
            $ifNull: [
              "$details.businessName",
              { $ifNull: ["$name", { $ifNull: ["$createdByUser.fullName", "$advertisementId"] }] },
            ],
          },
          action: {
            $switch: {
              branches: [
                { case: { $eq: ["$status", "PENDING"] }, then: "Advertisement Created" },
                { case: { $eq: ["$status", "APPROVED"] }, then: "Advertisement Approved" },
                { case: { $eq: ["$status", "ACTIVE"] }, then: "Advertisement Activated" },
                { case: { $eq: ["$status", "REJECTED"] }, then: "Advertisement Rejected" },
                { case: { $eq: ["$status", "EXPIRED"] }, then: "Advertisement Expired" },
              ],
              default: "Advertisement Updated",
            },
          },
          status: "$status",
          at: "$updatedAt",
        },
      },
    ]),
    User.aggregate([
      {
        $match: addUserCountryMatch(
          { "accountDeletion.isDeleted": { $ne: true } },
          country,
        ),
      },
      { $sort: { createdAt: -1 } },
      { $limit: perCollectionLimit },
      {
        $project: {
          type: "user",
          name: "$fullName",
          action: "User Registered",
          status: {
            $cond: [
              "$isActive",
              {
                $cond: [
                  "$isEmailVerified",
                  "VERIFIED",
                  "PENDING",
                ],
              },
              "BLOCKED",
            ],
          },
          at: "$createdAt",
        },
      },
    ]),
    UserSubscription.aggregate([
      ...withUserCountryStages(country),
      { $sort: { updatedAt: -1 } },
      { $limit: perCollectionLimit },
      {
        $lookup: {
          from: userCollection,
          localField: "user",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          type: "subscription",
          name: { $ifNull: ["$user.fullName", "$planNameSnapshot"] },
          action: "Subscription Purchased",
          status: "$status",
          at: { $ifNull: ["$purchasedAt", "$updatedAt"] },
        },
      },
    ]),
    WalletTransaction.aggregate([
      ...withUserCountryStages(country),
      { $sort: { updatedAt: -1 } },
      { $limit: perCollectionLimit },
      {
        $lookup: {
          from: userCollection,
          localField: "user",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          type: "wallet",
          name: { $ifNull: ["$user.fullName", "$transactionId"] },
          action: {
            $concat: [
              "Wallet ",
              {
                $cond: [
                  { $eq: ["$direction", "CREDIT"] },
                  "Credited",
                  "Debited",
                ],
              },
            ],
          },
          status: "$status",
          at: "$updatedAt",
        },
      },
    ]),
    PaymentIntent.aggregate([
      ...withUserCountryStages(country),
      { $sort: { updatedAt: -1 } },
      { $limit: perCollectionLimit },
      {
        $lookup: {
          from: userCollection,
          localField: "user",
          foreignField: "_id",
          as: "user",
        },
      },
      { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          type: "revenue",
          name: { $ifNull: ["$user.fullName", "$providerReference"] },
          action: "Payment Captured",
          status: "$status",
          at: { $ifNull: ["$paidAt", "$updatedAt"] },
        },
      },
    ]),
  ]);

  return [
    ...dealerActivities,
    ...listingActivities,
    ...advertisementActivities,
    ...userActivities,
    ...subscriptionActivities,
    ...walletActivities,
    ...paymentActivities,
  ]
    .filter((activity) => activity.at)
    .map((activity) => ({
      ...activity,
      name: activity.name || "Platform Activity",
      status: prettifyStatus(activity.status),
    }))
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    .slice(0, finalLimit);
};

export const getAdminAnalyticsOverviewService = async (query = {}) => {
  const timezone = getAnalyticsTimezone(query.country);
  const { from, to } = parseRange(query, timezone);
  const activityLimit = clampActivityLimit(query.limit);
  const [
    users,
    listings,
    advertisements,
    subscriptions,
    revenue,
    withdrawals,
  ] = await Promise.all([
    User.aggregate([
      {
        $match: addUserCountryMatch(
          { "accountDeletion.isDeleted": { $ne: true } },
          query.country,
        ),
      },
      ...adminUserTypeLookupStages(),
      {
        $group: {
          _id: "$adminUserType",
          count: { $sum: 1 },
        },
      },
    ]),
    VehicleListing.aggregate([
      {
        $match: addLocationCountryMatch(
          { isDeleted: { $ne: true } },
          query.country,
        ),
      },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Advertisement.aggregate([
      { $match: { isDeleted: { $ne: true } } },
      ...withUserCountryStages(query.country, "createdByUser"),
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    UserSubscription.aggregate([
      ...withUserCountryStages(query.country),
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    PaymentIntent.aggregate([
      {
        $match: {
          status: { $in: SUCCESSFUL_PAYMENT_STATUSES },
          paidAt: { $gte: from, $lte: to },
        },
      },
      ...withUserCountryStages(query.country),
      {
        $group: {
          _id: "$currency",
          total: { $sum: "$amount" },
          count: { $sum: 1 },
        },
      },
    ]),
    WalletWithdrawalRequest.aggregate(
      withdrawalsByCurrencyPipeline({ from, to, country: query.country }),
    ),
  ]);
  const recentActivities = await buildRecentActivities({
    limit: activityLimit,
    country: query.country,
  });

  const userMap = Object.fromEntries(users.map((row) => [row._id || "CUSTOMER", row.count]));
  const listingMap = Object.fromEntries(listings.map((row) => [row._id, row.count]));
  const adMap = Object.fromEntries(advertisements.map((row) => [row._id, row.count]));
  const subMap = Object.fromEntries(subscriptions.map((row) => [row._id, row.count]));
  const currency = getAnalyticsCurrency(query.country);
  const totalRevenueByCurrency = getNetCurrencyBreakdown(revenue, withdrawals);
  const totalRevenue = getTotalFromBreakdown(totalRevenueByCurrency);

  return {
    currency,
    isMultiCurrency: !currency,
    kpis: {
      totalCustomers: compactNumber(userMap.CUSTOMER || 0),
      totalVendors: compactNumber(userMap.VENDOR || 0),
      totalDealers: compactNumber(userMap.DEALER || 0),
      activeListings: compactNumber(listingMap.PUBLISHED),
      pendingListings: compactNumber(listingMap.PENDING_REVIEW),
      activeAdvertisements: compactNumber((adMap.ACTIVE || 0) + (adMap.APPROVED || 0)),
      totalRevenue: toMoney(totalRevenue),
      totalRevenueByCurrency,
      activeSubscriptions: compactNumber(subMap.ACTIVE),
    },
    recentActivities,
  };
};

export const getAdminAnalyticsRevenueService = async (query = {}) => {
  const timezone = getAnalyticsTimezone(query.country);
  const currency = getAnalyticsCurrency(query.country);
  const { from, to } = parseRange(query, timezone);
  const buckets = buildMonthBuckets(from, to, timezone);
  const todayParts = getDatePartsForTimezone(new Date(), timezone);
  const todayStart = makeTimezoneDate(todayParts, timezone);

  const [monthlyGrouped, withdrawalMonthlyGrouped, totals, withdrawalTotals, refunded] = await Promise.all([
    PaymentIntent.aggregate(revenueByPurposePipeline({ from, to, country: query.country, timezone })),
    WalletWithdrawalRequest.aggregate(
      withdrawalsByMonthPipeline({ from, to, country: query.country, timezone }),
    ),
    PaymentIntent.aggregate([
      { $match: { status: { $in: SUCCESSFUL_PAYMENT_STATUSES }, paidAt: { $gte: from, $lte: to } } },
      ...withUserCountryStages(query.country),
      {
        $group: {
          _id: "$currency",
          totalRevenue: { $sum: "$amount" },
          todaysRevenue: {
            $sum: {
              $cond: [
                {
                  $gte: ["$paidAt", todayStart],
                },
                "$amount",
                0,
              ],
            },
          },
          totalTransactions: { $sum: 1 },
        },
      },
    ]),
    WalletWithdrawalRequest.aggregate([
      {
        $addFields: {
          __completedAt: getWithdrawalCompletedDateExpression(),
        },
      },
      {
        $match: {
          status: { $in: REVENUE_WITHDRAWAL_STATUSES },
          __completedAt: { $gte: from, $lte: to },
        },
      },
      ...withUserCountryStages(query.country),
      { $unwind: "$refundItems" },
      {
        $match: {
          "refundItems.status": "SUCCEEDED",
          "refundItems.amount": { $gt: 0 },
        },
      },
      {
        $group: {
          _id: "$refundItems.currency",
          total: { $sum: "$refundItems.amount" },
          todaysTotal: {
            $sum: {
              $cond: [
                {
                  $gte: ["$__completedAt", todayStart],
                },
                "$refundItems.amount",
                0,
              ],
            },
          },
        },
      },
    ]),
    PaymentIntent.aggregate([
      { $match: { status: { $in: ["REFUNDED", "CANCELLED"] }, updatedAt: { $gte: from, $lte: to } } },
      ...withUserCountryStages(query.country),
      { $group: { _id: "$currency", total: { $sum: "$amount" } } },
    ]),
  ]);

  const monthly = subtractMonthlyWithdrawals(
    mergeMonthlyRevenue(buckets, monthlyGrouped),
    withdrawalMonthlyGrouped,
  ).map((row) => ({
    ...row,
    currency: row.currency || currency,
  }));
  const totalRevenueByCurrency = getNetCurrencyBreakdown(
    totals.map((row) => ({ _id: row._id, total: row.totalRevenue })),
    withdrawalTotals.map((row) => ({ _id: row._id, total: row.total })),
  );
  const todaysRevenueByCurrency = getNetCurrencyBreakdown(
    totals.map((row) => ({ _id: row._id, total: row.todaysRevenue })),
    withdrawalTotals.map((row) => ({ _id: row._id, total: row.todaysTotal })),
  );
  const refundedAmountsByCurrency = getCurrencyBreakdown(refunded);
  const currentMonth = monthly.find(
    (item) => item.year === todayParts.year && item.month === todayParts.month + 1,
  );

  return {
    currency,
    isMultiCurrency: !currency,
    summary: {
      totalRevenue: getTotalFromBreakdown(totalRevenueByCurrency),
      todaysRevenue: getTotalFromBreakdown(todaysRevenueByCurrency),
      monthlyRevenue: toMoney(currentMonth?.total || monthly.at(-1)?.total),
      yearlyRevenue: getTotalFromBreakdown(totalRevenueByCurrency),
      refundedAmounts: getTotalFromBreakdown(refundedAmountsByCurrency),
      totalTransactions: compactNumber(
        totals.reduce((sum, row) => sum + Number(row.totalTransactions || 0), 0),
      ),
      totalRevenueByCurrency,
      todaysRevenueByCurrency,
      monthlyRevenueByCurrency: currentMonth?.currencyBreakdown || monthly.at(-1)?.currencyBreakdown || [],
      yearlyRevenueByCurrency: totalRevenueByCurrency,
      refundedAmountsByCurrency,
    },
    monthly,
  };
};

const planReportPipeline = ({
  match = {},
  revenueField = "$pricePaid",
  activeStatuses = ["ACTIVE"],
  preGroupStages = [],
} = {}) => [
  { $match: { status: { $ne: "CANCELLED" }, ...match } },
  ...preGroupStages,
  {
    $group: {
      _id: {
        planName: "$planNameSnapshot",
        currency: "$currency",
      },
      users: { $sum: 1 },
      active: { $sum: { $cond: [{ $in: ["$status", activeStatuses] }, 1, 0] } },
      revenue: { $sum: revenueField },
    },
  },
  {
    $project: {
      _id: 0,
      planName: { $ifNull: ["$_id.planName", "Unknown"] },
      currency: { $ifNull: ["$_id.currency", "BHD"] },
      users: 1,
      renewal: {
        $cond: [
          { $gt: ["$users", 0] },
          { $round: [{ $multiply: [{ $divide: ["$active", "$users"] }, 100] }, 0] },
          0,
        ],
      },
      revenue: { $round: ["$revenue", 3] },
    },
  },
  { $sort: { users: -1, planName: 1 } },
];

export const getAdminAnalyticsReportsService = async (query = {}) => {
  const timezone = getAnalyticsTimezone(query.country);
  const currency = getAnalyticsCurrency(query.country);
  const { from, to } = parseRange(query, timezone);
  const buckets = buildMonthBuckets(from, to, timezone);

  const [
    revenueGrouped,
    withdrawalRevenueGrouped,
    dealers,
    leads,
    categories,
    advertisements,
    individualPlans,
    bulkPlans,
    businessPlans,
    listingFeedbacks,
  ] = await Promise.all([
    PaymentIntent.aggregate(revenueByPurposePipeline({ from, to, country: query.country, timezone })),
    WalletWithdrawalRequest.aggregate(
      withdrawalsByMonthPipeline({ from, to, country: query.country, timezone }),
    ),
    Dealer.aggregate([
      {
        $match: addLocationCountryMatch(
          { createdAt: { $gte: from, $lte: to } },
          query.country,
        ),
      },
      {
        $group: {
          _id: "$location.country",
          totalDealers: { $sum: 1 },
          approved: { $sum: { $cond: [{ $eq: ["$status", "APPROVED"] }, 1, 0] } },
          pending: { $sum: { $cond: [{ $eq: ["$status", "PENDING_VERIFICATION"] }, 1, 0] } },
          rejected: { $sum: { $cond: [{ $eq: ["$status", "REJECTED"] }, 1, 0] } },
          revenue: { $sum: { $ifNull: ["$selectedPlan.amount", 0] } },
        },
      },
      { $sort: { totalDealers: -1 } },
    ]),
    Lead.aggregate([
      {
        $match: addUserCountryMatch(
          { createdAt: { $gte: from, $lte: to } },
          query.country,
        ),
      },
      {
        $group: {
          _id: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } },
          totalLeads: { $sum: 1 },
          converted: { $sum: { $cond: [{ $eq: ["$status", "closed"] }, 1, 0] } },
        },
      },
    ]),
    VehicleListing.aggregate([
      {
        $match: addLocationCountryMatch(
          { isDeleted: { $ne: true }, createdAt: { $gte: from, $lte: to } },
          query.country,
        ),
      },
      {
        $group: {
          _id: {
            category: "$category",
            currency: "$pricing.currency",
          },
          listings: { $sum: 1 },
          views: { $sum: "$viewCount" },
          avgPrice: { $avg: "$pricing.price" },
        },
      },
      {
        $lookup: {
          from: Category.collection.name,
          localField: "_id.category",
          foreignField: "_id",
          as: "category",
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      { $sort: { listings: -1 } },
    ]),
    Advertisement.aggregate([
      { $match: { isDeleted: { $ne: true }, createdAt: { $gte: from, $lte: to } } },
      ...withUserCountryStages(query.country, "createdByUser"),
      {
        $group: {
          _id: {
            category: "$category",
            currency: "$currency",
          },
          sales: { $sum: 1 },
          revenue: { $sum: "$totalAmount" },
          avgDuration: { $avg: "$durationDays" },
          renewed: { $sum: { $cond: [{ $eq: ["$status", "ACTIVE"] }, 1, 0] } },
        },
      },
      { $sort: { sales: -1 } },
    ]),
    ListingPlanPurchase.aggregate(planReportPipeline({
      match: { purchasedAt: { $gte: from, $lte: to }, category: { $in: ["CARS_BIKES", "COMMERCIAL_VEHICLES", "HEAVY_EQUIPMENT"] } },
      revenueField: "$finalPrice",
      activeStatuses: ["PAID"],
      preGroupStages: withUserCountryStages(query.country),
    })),
    UserSubscription.aggregate(planReportPipeline({
      match: { purchasedAt: { $gte: from, $lte: to }, category: "BULK_LISTING" },
      preGroupStages: withUserCountryStages(query.country),
    })),
    UserSubscription.aggregate(planReportPipeline({
      match: { purchasedAt: { $gte: from, $lte: to }, category: "BUSINESS_PAGE" },
      preGroupStages: withUserCountryStages(query.country),
    })),
    VehicleListing.aggregate([
      {
        $match: addLocationCountryMatch(
          { rejectionReasonCategory: { $ne: null }, reviewedAt: { $gte: from, $lte: to } },
          query.country,
        ),
      },
      { $group: { _id: "$rejectionReasonCategory", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
  ]);

  const monthlyRevenue = subtractMonthlyWithdrawals(
    mergeMonthlyRevenue(buckets, revenueGrouped),
    withdrawalRevenueGrouped,
  ).map((row) => ({
    ...row,
    currency: row.currency || currency,
  }));
  const leadMap = new Map(
    leads.map((row) => [`${row._id.year}-${row._id.month}`, row]),
  );
  const totalFeedbacks = listingFeedbacks.reduce((sum, item) => sum + item.count, 0);

  return {
    currency,
    isMultiCurrency: !currency,
    range: { from, to },
    tabs: {
      revenue: monthlyRevenue,
      dealers: dealers.map((row) => ({
        country: COUNTRY_LABELS[row._id] || row._id || "Unknown",
        currency: COUNTRY_CURRENCY_MAP[getCountry(row._id)?.iso] || "BHD",
        totalDealers: row.totalDealers,
        approved: row.approved,
        pending: row.pending,
        rejected: row.rejected,
        revenue: toMoney(row.revenue),
      })),
      leads: buckets.map((bucket) => {
        const row = leadMap.get(`${bucket.year}-${bucket.month}`);
        return {
          month: bucket.label,
          totalLeads: compactNumber(row?.totalLeads),
          converted: compactNumber(row?.converted),
        };
      }),
      categories: categories.map((row) => ({
        category: row.category?.name || "Unknown",
        currency: normalizeCurrency(row._id?.currency || currency),
        listings: compactNumber(row.listings),
        leads: 0,
        views: compactNumber(row.views),
        avgPrice: toMoney(row.avgPrice),
      })),
      advertisements: advertisements.map((row) => ({
        package: row._id?.category || "Unknown",
        currency: normalizeCurrency(row._id?.currency || currency),
        sales: compactNumber(row.sales),
        revenue: toMoney(row.revenue),
        avgDuration: Math.round(row.avgDuration || 0),
        renewalRate: row.sales ? Math.round((row.renewed / row.sales) * 100) : 0,
      })),
      subscriptions: {
        individual: individualPlans,
        bulk: bulkPlans,
        business: businessPlans,
      },
      feedbacks: listingFeedbacks.map((row) => ({
        reason: row._id.replaceAll("_", " ").toLowerCase(),
        percentage: totalFeedbacks ? Math.round((row.count / totalFeedbacks) * 100) : 0,
      })),
    },
  };
};
