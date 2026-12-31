import mongoose from "mongoose";

import User from "../user/user.model.js";
import Admin from "../admin/admin.model.js";
import ApiError from "../../utils/ApiError.js";
import {
  getCurrentSequence,
  getNextSequence,
  setCounterSequence,
} from "../../shared/counter/counter.service.js";
import {
  Wallet,
  WalletRefundSource,
  WalletTransaction,
  WalletWithdrawalRequest,
} from "./wallet.model.js";
import { PaymentIntent } from "../payment/payment.model.js";
import Advertisement from "../advertisement/advertisement.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import ListingPlanPurchase from "../listingPlanPurchase/listingPlanPurchase.model.js";
import {
  ADVERTISEMENT_CATEGORY_LABELS,
} from "../advertisementSubscription/advertisementSubscription.constants.js";
import { createTapRefund } from "../payment/providers/tap.provider.js";
import {
  notifySafely,
  sendWithdrawalStatusNotification,
} from "../notifications/notification.service.js";
import { translateDocuments } from "../translation/translation.service.js";
import { getNormalizedAdminCountry } from "../../utils/adminCountryFilter.js";

const roundMoney = (value) => Number(Number(value || 0).toFixed(3));
const WALLET_TRANSACTION_COUNTER_KEY = "WALLET_TRANSACTION";
const WALLET_TRANSACTION_ID_PREFIX = "WTX";
const WALLET_TRANSACTION_ID_PATTERN = /^WTX-(\d{8})$/;
const WALLET_SOURCE_ALLOCATION_KEY = "walletSourceAllocations";

export const getWalletCurrency = () =>
  String(process.env.PAYMENT_DEFAULT_CURRENCY || "BHD").trim().toUpperCase();

const escapeRegex = (value = "") => {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const createPaginationResponse = ({ items, page, limit, totalItems }) => ({
  items,
  pagination: {
    page,
    limit,
    totalItems,
    totalPages: Math.ceil(totalItems / limit),
    hasNextPage: page < Math.ceil(totalItems / limit),
    hasPreviousPage: page > 1,
  },
});

const getFacetPage = async ({
  model,
  match,
  sort,
  skip,
  limit,
  preFacetStages = [],
  itemStages = [],
}) => {
  const [result = {}] = await model.aggregate([
    { $match: match },
    ...preFacetStages,
    {
      $facet: {
        items: [
          { $sort: sort },
          { $skip: skip },
          { $limit: limit },
          ...itemStages,
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);

  return {
    items: result.items || [],
    totalItems: result.metadata?.[0]?.totalItems || 0,
  };
};

const getWithdrawalFeeRate = () => {
  const configuredRate = Number(process.env.WALLET_WITHDRAWAL_FEE_RATE || 0);

  if (!Number.isFinite(configuredRate) || configuredRate < 0) {
    return 0;
  }

  if (configuredRate > 1) {
    return 1;
  }

  return configuredRate;
};

const formatWalletTransactionId = (sequence) =>
  `${WALLET_TRANSACTION_ID_PREFIX}-${String(sequence).padStart(8, "0")}`;

const getMaxExistingWalletTransactionSequence = async () => {
  const latestTransaction = await WalletTransaction.findOne({
    transactionId: WALLET_TRANSACTION_ID_PATTERN,
  })
    .select("transactionId")
    .sort({ transactionId: -1 })
    .lean();

  const sequence = Number(
    latestTransaction?.transactionId?.match(WALLET_TRANSACTION_ID_PATTERN)?.[1],
  );

  return Number.isInteger(sequence) ? sequence : 0;
};

const syncWalletTransactionCounter = async () => {
  const [currentSequence, maxExistingSequence] = await Promise.all([
    getCurrentSequence(WALLET_TRANSACTION_COUNTER_KEY),
    getMaxExistingWalletTransactionSequence(),
  ]);

  if (currentSequence < maxExistingSequence) {
    await setCounterSequence(WALLET_TRANSACTION_COUNTER_KEY, maxExistingSequence);
  }
};

const generateTransactionId = async () => {
  await syncWalletTransactionCounter();

  const sequence = await getNextSequence(WALLET_TRANSACTION_COUNTER_KEY);
  return formatWalletTransactionId(sequence);
};

const generateWithdrawalId = async () => {
  const sequence = await getNextSequence("WALLET_WITHDRAWAL");
  return `WWD-${String(sequence).padStart(8, "0")}`;
};

const normalizeSourceAllocation = (source) => ({
  source: source.source ? String(source.source) : null,
  tapChargeId: String(source.tapChargeId || "").trim(),
  amount: roundMoney(source.amount),
  currency: String(source.currency || getWalletCurrency()).trim().toUpperCase(),
});

const buildSourceStatus = (source) =>
  roundMoney(source.availableAmount) + roundMoney(source.heldAmount) > 0
    ? "ACTIVE"
    : "EXHAUSTED";

const getWithdrawableWalletBalance = async ({
  userId,
  currency = getWalletCurrency(),
  session = null,
}) => {
  const [result = {}] = await WalletRefundSource.aggregate([
    {
      $match: {
        user: new mongoose.Types.ObjectId(userId),
        currency,
        tapChargeId: { $ne: "" },
        availableAmount: { $gt: 0 },
      },
    },
    { $group: { _id: null, amount: { $sum: "$availableAmount" } } },
  ]).session(session);

  return roundMoney(result.amount || 0);
};

const createWalletRefundSources = async ({
  wallet,
  transaction,
  advertisement = null,
  paymentIntent = null,
  sources = [],
  metadata = {},
  session = null,
}) => {
  const validSourcesMap = sources
    .map(normalizeSourceAllocation)
    .filter((source) => source.tapChargeId && source.amount > 0)
    .reduce((accumulator, source) => {
      const existingSource = accumulator.get(source.tapChargeId);
      accumulator.set(source.tapChargeId, {
        ...source,
        amount: roundMoney((existingSource?.amount || 0) + source.amount),
      });
      return accumulator;
    }, new Map());
  const validSources = [...validSourcesMap.values()];

  if (!validSources.length) {
    return [];
  }

  const createdSources = [];

  for (const source of validSources) {
    const existingSource = await WalletRefundSource.findOne({
      sourceTransaction: transaction._id,
      tapChargeId: source.tapChargeId,
    }).session(session);

    if (existingSource) {
      createdSources.push(existingSource);
      continue;
    }

    const [createdSource] = await WalletRefundSource.create(
      [
        {
          wallet: wallet._id,
          user: wallet.user,
          sourceTransaction: transaction._id,
          advertisement: advertisement?._id || null,
          paymentIntent: paymentIntent?._id || null,
          tapChargeId: source.tapChargeId,
          currency: source.currency,
          amount: source.amount,
          availableAmount: source.amount,
          metadata: {
            ...(advertisement
              ? { advertisementId: advertisement.advertisementId || "" }
              : {}),
            ...(paymentIntent
              ? { paymentIntent: paymentIntent.publicId || String(paymentIntent._id) }
              : {}),
            ...(metadata || {}),
          },
        },
      ],
      { session },
    );

    createdSources.push(createdSource);
  }

  return createdSources;
};

export const allocateWalletRefundSourcesForHold = async ({
  userId,
  amount,
  currency = getWalletCurrency(),
  session = null,
}) => {
  let remainingAmount = roundMoney(amount);

  if (remainingAmount <= 0) {
    return [];
  }

  const sources = await WalletRefundSource.find({
    user: userId,
    currency,
    tapChargeId: { $ne: "" },
    availableAmount: { $gt: 0 },
  })
    .sort({ createdAt: 1, _id: 1 })
    .session(session);

  const allocations = [];

  for (const source of sources) {
    if (remainingAmount <= 0) {
      break;
    }

    const amountFromSource = roundMoney(
      Math.min(remainingAmount, Number(source.availableAmount || 0)),
    );

    if (amountFromSource <= 0) {
      continue;
    }

    source.availableAmount = roundMoney(source.availableAmount - amountFromSource);
    source.heldAmount = roundMoney(source.heldAmount + amountFromSource);
    source.status = buildSourceStatus(source);
    await source.save({ session });

    allocations.push({
      source: String(source._id),
      tapChargeId: source.tapChargeId,
      amount: amountFromSource,
      currency: source.currency,
    });

    remainingAmount = roundMoney(remainingAmount - amountFromSource);
  }

  if (remainingAmount > 0) {
    throw ApiError(
      400,
      "Requested wallet amount is not available from refundable Tap payments",
    );
  }

  return allocations;
};

const restoreWalletRefundSourceAllocations = async ({
  allocations = [],
  mode = "hold",
  session = null,
}) => {
  for (const allocation of allocations.map(normalizeSourceAllocation)) {
    if (!allocation.source || allocation.amount <= 0) {
      continue;
    }

    const source = await WalletRefundSource.findById(allocation.source).session(session);

    if (!source) {
      continue;
    }

    if (mode === "hold") {
      source.heldAmount = roundMoney(
        Math.max(0, source.heldAmount - allocation.amount),
      );
    }

    source.availableAmount = roundMoney(source.availableAmount + allocation.amount);
    source.status = buildSourceStatus(source);
    await source.save({ session });
  }
};

const consumeWithdrawalSourceAllocations = async ({
  allocations = [],
  session = null,
}) => {
  for (const allocation of allocations.map(normalizeSourceAllocation)) {
    if (!allocation.source || allocation.amount <= 0) {
      continue;
    }

    const source = await WalletRefundSource.findById(allocation.source).session(session);

    if (!source) {
      continue;
    }

    source.heldAmount = roundMoney(Math.max(0, source.heldAmount - allocation.amount));
    source.refundedAmount = roundMoney(source.refundedAmount + allocation.amount);
    source.status = buildSourceStatus(source);
    await source.save({ session });
  }
};

const getPaymentIntentForAdvertisement = async ({ advertisement, session = null }) => {
  if (advertisement.paymentIntent) {
    return PaymentIntent.findById(advertisement.paymentIntent).session(session);
  }

  if (advertisement.paymentReference) {
    return PaymentIntent.findOne({
      providerChargeId: String(advertisement.paymentReference).split("+").pop(),
    }).session(session);
  }

  return null;
};

const buildAdvertisementRefundSources = async ({
  advertisement,
  paymentIntent,
  session = null,
}) => {
  const sources = [];
  const onlineAmount = roundMoney(
    advertisement.onlineAmountPaid || paymentIntent?.onlineAmount || 0,
  );
  const tapChargeId = paymentIntent?.providerChargeId || "";

  if (onlineAmount > 0 && tapChargeId) {
    sources.push({
      tapChargeId,
      amount: onlineAmount,
      currency: paymentIntent.currency || getWalletCurrency(),
    });
  }

  if (advertisement.walletTransaction) {
    const walletTransaction = await WalletTransaction.findById(
      advertisement.walletTransaction,
    )
      .select("metadata")
      .session(session);
    const walletSources =
      walletTransaction?.metadata?.[WALLET_SOURCE_ALLOCATION_KEY] ||
      paymentIntent?.metadata?.[WALLET_SOURCE_ALLOCATION_KEY] ||
      [];

    sources.push(...walletSources);
  }

  return sources;
};

const getPaymentIntentForListingPurchase = async ({ purchase, session = null }) => {
  if (purchase.paymentIntent) {
    if (
      typeof purchase.paymentIntent === "object" &&
      (purchase.paymentIntent.providerChargeId !== undefined ||
        purchase.paymentIntent.publicId !== undefined)
    ) {
      return purchase.paymentIntent;
    }

    return PaymentIntent.findById(purchase.paymentIntent).session(session);
  }

  if (purchase.paymentReference) {
    return PaymentIntent.findOne({
      providerChargeId: String(purchase.paymentReference).split("+").pop(),
    }).session(session);
  }

  return null;
};

const buildListingRefundSources = async ({
  purchase,
  paymentIntent,
  session = null,
}) => {
  const sources = [];
  const onlineAmount = roundMoney(
    purchase.onlineAmountPaid || paymentIntent?.onlineAmount || 0,
  );
  const tapChargeId =
    paymentIntent?.providerChargeId ||
    (purchase.paymentReference && purchase.paymentMethod !== "WALLET"
      ? String(purchase.paymentReference).split("+").pop()
      : "");

  if (onlineAmount > 0 && tapChargeId) {
    sources.push({
      tapChargeId,
      amount: onlineAmount,
      currency: paymentIntent?.currency || getWalletCurrency(),
    });
  }

  if (purchase.walletTransaction) {
    const walletTransaction = await WalletTransaction.findById(
      purchase.walletTransaction,
    )
      .select("metadata")
      .session(session);
    const walletSources =
      walletTransaction?.metadata?.[WALLET_SOURCE_ALLOCATION_KEY] ||
      paymentIntent?.metadata?.[WALLET_SOURCE_ALLOCATION_KEY] ||
      [];

    sources.push(...walletSources);
  }

  return sources;
};

const getListingAddOnRefundAmount = (listing = {}) =>
  roundMoney(
    (Array.isArray(listing.addOns) ? listing.addOns : []).reduce(
      (sum, addOn) =>
        sum +
        Number(
          addOn.finalPriceSnapshot ?? addOn.priceSnapshot ?? addOn.pricePaid ?? 0,
        ),
      0,
    ),
  );

const getListingRefundAmount = ({ listing, purchase }) =>
  roundMoney(Number(purchase?.finalPrice || 0) + getListingAddOnRefundAmount(listing));

const isTapRefundSuccessful = (refund = {}) =>
  ["REFUNDED", "SUCCESS", "SUCCEEDED", "COMPLETED", "CAPTURED"].includes(
    String(refund.status || "").toUpperCase(),
  );

const buildRefundItemsFromAllocations = ({ allocations = [], withdrawalId = "" }) =>
  allocations.map((allocation, index) => ({
    source: allocation.source,
    tapChargeId: allocation.tapChargeId,
    amount: allocation.amount,
    currency: allocation.currency || getWalletCurrency(),
    status: "PENDING",
    idempotencyKey: [
      "wallet-withdrawal",
      withdrawalId || "pending",
      allocation.tapChargeId,
      index,
    ].join(":"),
  }));

const returnFailedWithdrawalAmount = async ({
  withdrawalRequest,
  wallet,
  failedItems,
  session,
}) => {
  const failedAmount = roundMoney(
    failedItems.reduce((sum, item) => sum + Number(item.amount || 0), 0),
  );

  if (failedAmount <= 0) {
    return 0;
  }

  wallet.holdBalance = roundMoney(Math.max(0, wallet.holdBalance - failedAmount));
  wallet.balance = roundMoney(wallet.balance + failedAmount);

  await restoreWalletRefundSourceAllocations({
    allocations: failedItems.map((item) => ({
      source: item.source,
      tapChargeId: item.tapChargeId,
      amount: item.amount,
      currency: item.currency,
    })),
    mode: "hold",
    session,
  });

  withdrawalRequest.returnedAmount = failedAmount;
  await wallet.save({ session });

  return failedAmount;
};

export const getOrCreateWalletService = async (userId, options = {}) => {
  const existingWallet = await Wallet.findOne({ user: userId }).session(
    options.session || null,
  );

  if (existingWallet) {
    const walletCurrency = getWalletCurrency();

    if (existingWallet.currency !== walletCurrency) {
      existingWallet.currency = walletCurrency;
      await existingWallet.save({ session: options.session });
    }

    return existingWallet;
  }

  const [wallet] = await Wallet.create(
    [
      {
        user: userId,
        currency: getWalletCurrency(),
      },
    ],
    {
      session: options.session,
    },
  );

  return wallet;
};

export const getMyWalletService = async (userId) => {
  const wallet = await getOrCreateWalletService(userId);
  const sourceWithdrawableBalance = await getWithdrawableWalletBalance({
    userId,
    currency: wallet.currency,
  });

  const walletData = await Wallet.findById(wallet._id).lean();
  const availableBalance = roundMoney(Math.max(0, Number(walletData?.balance || 0)));

  return {
    ...walletData,
    withdrawableBalance: roundMoney(
      Math.min(sourceWithdrawableBalance, availableBalance),
    ),
  };
};

const getAdminWalletUserLookupStages = (country) => {
  const normalizedCountry = getNormalizedAdminCountry(country);
  const stages = [
    {
      $lookup: {
        from: User.collection.name,
        localField: "user",
        foreignField: "_id",
        as: "user",
        pipeline: [
          {
            $project: {
              fullName: 1,
              name: 1,
              email: 1,
              phone: 1,
              countryCode: 1,
              countryIso: 1,
              accountType: 1,
              isActive: 1,
            },
          },
        ],
      },
    },
    { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
  ];

  if (normalizedCountry) {
    stages.push({ $match: { "user.countryIso": normalizedCountry.iso } });
  }

  return stages;
};

export const getWalletTransactionsService = async ({ userId, query = {}, language = "en" }) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);
  const skip = (page - 1) * limit;

  const filter = {
    user: new mongoose.Types.ObjectId(userId),
  };

  if (query.type) {
    filter.type = query.type;
  }

  if (query.direction) {
    filter.direction = query.direction;
  }

  if (query.status) {
    filter.status = query.status;
  }

  const [result = {}] = await WalletTransaction.aggregate([
    { $match: filter },
    {
      $facet: {
        items: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              transactionId: 1,
              type: 1,
              direction: 1,
              status: 1,
              amount: 1,
              netAmount: 1,
              feeAmount: 1,
              currency: 1,
              description: 1,
              translations: 1,
              referenceType: 1,
              referenceId: 1,
              metadata: 1,
              createdAt: 1,
            },
          },
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);
  const items = result.items || [];
  const totalItems = result.metadata?.[0]?.totalItems || 0;

  await translateDocuments({
    documents: items,
    model: WalletTransaction,
    language,
    paths: ["description"],
  });

  return createPaginationResponse({
    items,
    page,
    limit,
    totalItems,
  });
};

const getReferenceUserSummary = (user = {}) => ({
  name: user.businessName || user.fullName || user.name || user.email || "",
  email: user.email || "",
  phone: [user.countryCode, user.phone].filter(Boolean).join(" "),
  accountType: user.accountType || "",
});

const isValidObjectId = (value) =>
  value && mongoose.Types.ObjectId.isValid(String(value));

const getListingCategoryName = (category) => {
  if (!category) return "";
  if (typeof category === "object") return category.name || "";
  return String(category);
};

const enrichWalletTransactionReferences = async (items = []) => {
  const advertisementIds = new Set();
  const listingIds = new Set();
  const listingPublicIds = new Set();
  const listingPlanPurchaseIds = new Set();

  items.forEach((item) => {
    const metadata = item.metadata || {};

    if (isValidObjectId(metadata.advertisementObjectId)) {
      advertisementIds.add(String(metadata.advertisementObjectId));
    }

    if (item.referenceModel === "Advertisement" && isValidObjectId(item.referenceId)) {
      advertisementIds.add(String(item.referenceId));
    }

    if (isValidObjectId(metadata.listing)) {
      listingIds.add(String(metadata.listing));
    }

    if (isValidObjectId(metadata.listingObjectId)) {
      listingIds.add(String(metadata.listingObjectId));
    }

    if (isValidObjectId(metadata.listingId)) {
      listingIds.add(String(metadata.listingId));
    } else if (metadata.listingId) {
      listingPublicIds.add(String(metadata.listingId));
    }

    if (item.referenceModel === "VehicleListing" && isValidObjectId(item.referenceId)) {
      listingIds.add(String(item.referenceId));
    }

    if (
      item.referenceModel === "ListingPlanPurchase" &&
      isValidObjectId(item.referenceId)
    ) {
      listingPlanPurchaseIds.add(String(item.referenceId));
    }
  });

  const [advertisements, listingPurchases] = await Promise.all([
    advertisementIds.size
      ? Advertisement.find({ _id: { $in: [...advertisementIds] } })
          .select(
            "advertisementId name category categoryLabel status rejectionReason rejectionRemark totalAmount createdByUser details reviewedAt",
          )
          .populate("createdByUser", "fullName name email phone countryCode accountType")
          .lean()
      : [],
    listingPlanPurchaseIds.size
      ? ListingPlanPurchase.find({ _id: { $in: [...listingPlanPurchaseIds] } })
          .select("listing")
          .lean()
      : [],
  ]);

  listingPurchases.forEach((purchase) => {
    if (isValidObjectId(purchase.listing)) {
      listingIds.add(String(purchase.listing));
    }
  });

  const listings = await (listingIds.size || listingPublicIds.size
    ? VehicleListing.find({
        $or: [
          ...(listingIds.size ? [{ _id: { $in: [...listingIds] } }] : []),
          ...(listingPublicIds.size
            ? [{ listingId: { $in: [...listingPublicIds] } }]
            : []),
        ],
      })
        .select(
          "listingId category status vehicleInfo.title owner rejectionReason rejectionReasonCategory planLimitsSnapshot addOns pricing reviewedAt",
        )
        .populate("category", "name parentCategory vehicleFormType")
        .populate("owner", "fullName name email phone countryCode accountType")
        .lean()
    : []);

  const listingIdByPurchaseId = new Map(
    listingPurchases.map((purchase) => [
      String(purchase._id),
      String(purchase.listing || ""),
    ]),
  );
  const advertisementById = new Map(
    advertisements.map((advertisement) => [String(advertisement._id), advertisement]),
  );
  const listingById = new Map(
    listings.map((listing) => [String(listing._id), listing]),
  );
  const listingByPublicId = new Map(
    listings.map((listing) => [String(listing.listingId || ""), listing]),
  );

  return items.map((item) => {
    const metadata = item.metadata || {};
    const advertisement =
      advertisementById.get(String(metadata.advertisementObjectId || "")) ||
      (item.referenceModel === "Advertisement"
        ? advertisementById.get(String(item.referenceId || ""))
        : null);
    const listing =
      listingById.get(
        String(metadata.listing || metadata.listingObjectId || metadata.listingId || ""),
      ) ||
      listingByPublicId.get(String(metadata.listingId || "")) ||
      (item.referenceModel === "VehicleListing"
        ? listingById.get(String(item.referenceId || ""))
        : null) ||
      (item.referenceModel === "ListingPlanPurchase"
        ? listingById.get(String(listingIdByPurchaseId.get(String(item.referenceId)) || ""))
        : null);

    if (advertisement) {
      return {
        ...item,
        referenceSummary: {
          type: "Advertisement",
          publicId: advertisement.advertisementId || metadata.advertisementId || "",
          title: advertisement.name || advertisement.details?.businessName || "",
          category:
            advertisement.categoryLabel ||
            ADVERTISEMENT_CATEGORY_LABELS[advertisement.category] ||
            advertisement.category ||
            "",
          status: advertisement.status || "",
          amount: metadata.refundAmount ?? metadata.totalAmount ?? item.amount,
          reason: advertisement.rejectionReason || "",
          remark: advertisement.rejectionRemark || "",
          reviewedAt: advertisement.reviewedAt || null,
          user: getReferenceUserSummary(advertisement.createdByUser),
        },
      };
    }

    if (listing) {
      return {
        ...item,
        referenceSummary: {
          type: "Listing",
          publicId: listing.listingId || metadata.listingId || "",
          title: listing.vehicleInfo?.title || "",
          category: getListingCategoryName(listing.category),
          status: listing.status || "",
          amount: metadata.refundAmount ?? item.amount,
          reason: listing.rejectionReason || "",
          reasonCategory: listing.rejectionReasonCategory || "",
          reviewedAt: listing.reviewedAt || null,
          planName: listing.planLimitsSnapshot?.planNameSnapshot || metadata.planName || "",
          addOns: (listing.addOns || []).map((addOn) => ({
            name: addOn.planNameSnapshot || "",
            amount: addOn.finalPriceSnapshot ?? addOn.priceSnapshot ?? 0,
          })),
          user: getReferenceUserSummary(listing.owner),
        },
      };
    }

    return item;
  });
};

export const getAdminWalletTransactionsService = async (query = {}) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 50);
  const skip = (page - 1) * limit;
  const search = query.search?.trim();
  const filter = {};

  if (query.category === "REFUND") {
    filter.type = { $in: ["ADVERTISEMENT_REFUND", "LISTING_REFUND"] };
  } else if (query.category === "AD_PURCHASE") {
    filter.type = "PAYMENT";
  } else if (query.category === "WITHDRAWAL_REQUEST") {
    filter.type = "WITHDRAWAL_REQUEST";
  } else if (query.type) {
    filter.type = query.type;
  }

  if (query.excludeType) {
    filter.type =
      filter.type && typeof filter.type === "object"
        ? { ...filter.type, $ne: query.excludeType }
        : filter.type
          ? { $eq: filter.type, $ne: query.excludeType }
          : { $ne: query.excludeType };
  }

  if (query.direction) {
    filter.direction = query.direction;
  }

  if (query.status) {
    filter.status = query.status;
  }

  if (search) {
    const escapedSearch = escapeRegex(search);
    const normalizedCountry = getNormalizedAdminCountry(query.country);
    const users = await User.find({
      $or: [
        { fullName: { $regex: escapedSearch, $options: "i" } },
        { name: { $regex: escapedSearch, $options: "i" } },
        { email: { $regex: escapedSearch, $options: "i" } },
      ],
      ...(normalizedCountry ? { countryIso: normalizedCountry.iso } : {}),
    }).select("_id");

    filter.$or = [
      { transactionId: { $regex: escapedSearch, $options: "i" } },
      { description: { $regex: escapedSearch, $options: "i" } },
      ...(users.length ? [{ user: { $in: users.map((item) => item._id) } }] : []),
    ];
  }

  const { items, totalItems } = await getFacetPage({
    model: WalletTransaction,
    match: filter,
    sort: { createdAt: -1 },
    skip,
    limit,
    preFacetStages: getAdminWalletUserLookupStages(query.country),
    itemStages: [
      {
        $project: {
          transactionId: 1,
          user: 1,
          type: 1,
          direction: 1,
          amount: 1,
          currency: 1,
          balanceAfter: 1,
          status: 1,
          description: 1,
          referenceModel: 1,
          referenceId: 1,
          metadata: 1,
          createdAt: 1,
        },
      },
    ],
  });

  return createPaginationResponse({
    items: await enrichWalletTransactionReferences(items),
    page,
    limit,
    totalItems,
  });
};

export const repairWalletTransactionIdsService = async () => {
  await syncWalletTransactionCounter();

  const transactionsToRepair = await WalletTransaction.find({
    $or: [
      { transactionId: { $exists: false } },
      { transactionId: null },
      { transactionId: "" },
      { transactionId: { $not: WALLET_TRANSACTION_ID_PATTERN } },
    ],
  })
    .select("_id transactionId createdAt")
    .sort({ createdAt: 1, _id: 1 });

  const repaired = [];

  for (const transaction of transactionsToRepair) {
    let nextId = await generateTransactionId();
    let attempts = 0;

    while (await WalletTransaction.exists({ transactionId: nextId })) {
      attempts += 1;

      if (attempts > 10) {
        throw ApiError(500, "Unable to allocate a unique wallet transaction id");
      }

      nextId = await generateTransactionId();
    }

    const previousId = transaction.transactionId || "";
    transaction.transactionId = nextId;
    await transaction.save();

    repaired.push({
      id: transaction._id,
      previousId,
      transactionId: nextId,
    });
  }

  await syncWalletTransactionCounter();

  return {
    repairedCount: repaired.length,
    repaired,
    currentMaxSequence: await getMaxExistingWalletTransactionSequence(),
  };
};

export const creditWalletService = async ({
  userId,
  amount,
  type,
  currency = getWalletCurrency(),
  referenceModel = "",
  referenceId = null,
  description = "",
  metadata = {},
  adminId = null,
  session = null,
}) => {
  const creditAmount = roundMoney(amount);

  if (creditAmount <= 0) {
    throw ApiError(400, "Wallet credit amount must be greater than zero");
  }

  const wallet = await getOrCreateWalletService(userId, { session });
  const walletCurrency = String(currency || wallet.currency || getWalletCurrency())
    .trim()
    .toUpperCase();
  wallet.currency = walletCurrency;

  if (referenceId) {
    const existingTransaction = await WalletTransaction.findOne({
      user: userId,
      type,
      direction: "CREDIT",
      referenceModel,
      referenceId,
      status: { $in: ["PENDING", "COMPLETED"] },
    }).session(session);

    if (existingTransaction) {
      return {
        wallet,
        transaction: existingTransaction,
        alreadyProcessed: true,
      };
    }
  }

  wallet.balance = roundMoney(wallet.balance + creditAmount);
  wallet.totalCredited = roundMoney(wallet.totalCredited + creditAmount);

  await wallet.save({ session });

  const [transaction] = await WalletTransaction.create(
    [
      {
        transactionId: await generateTransactionId(),
        wallet: wallet._id,
        user: userId,
        type,
        direction: "CREDIT",
        currency: walletCurrency,
        amount: creditAmount,
        netAmount: creditAmount,
        balanceAfter: wallet.balance,
        status: "COMPLETED",
        referenceModel,
        referenceId,
        description,
        metadata,
        createdByAdmin: adminId,
      },
    ],
    {
      session,
    },
  );

  return {
    wallet,
    transaction,
    alreadyProcessed: false,
  };
};

export const creditAdvertisementRefundService = async ({
  advertisement,
  adminId,
  session = null,
}) => {
  if (!advertisement.createdByUser || advertisement.totalAmount <= 0) {
    return null;
  }

  const paymentIntent = await getPaymentIntentForAdvertisement({
    advertisement,
    session,
  });
  const sources = await buildAdvertisementRefundSources({
    advertisement,
    paymentIntent,
    session,
  });
  const refundReferenceModel = paymentIntent?._id ? "PaymentIntent" : "Advertisement";
  const refundReferenceId = paymentIntent?._id || advertisement._id;
  const creditResult = await creditWalletService({
    userId: advertisement.createdByUser,
    amount: advertisement.totalAmount,
    currency: paymentIntent?.currency || getWalletCurrency(),
    type: "ADVERTISEMENT_REFUND",
    referenceModel: refundReferenceModel,
    referenceId: refundReferenceId,
    description: `Refund for rejected advertisement ${advertisement.advertisementId}`,
    metadata: {
      advertisementObjectId: String(advertisement._id),
      advertisementId: advertisement.advertisementId,
      category: advertisement.category,
      price: advertisement.price,
      vatAmount: advertisement.vatAmount,
      totalAmount: advertisement.totalAmount,
      originalPaymentMethod: advertisement.paymentMethod,
      originalPaymentReference: advertisement.paymentReference,
      tapChargeSources: sources,
    },
    adminId,
    session,
  });

  if (!creditResult.alreadyProcessed) {
    await createWalletRefundSources({
      wallet: creditResult.wallet,
      transaction: creditResult.transaction,
      advertisement,
      paymentIntent,
      sources,
      session,
    });
  }

  return creditResult;
};

export const creditListingRefundService = async ({
  listing,
  purchase,
  adminId,
  session = null,
}) => {
  const refundAmount = getListingRefundAmount({ listing, purchase });

  if (!purchase?.user || refundAmount <= 0) {
    return null;
  }

  const paymentIntent = await getPaymentIntentForListingPurchase({
    purchase,
    session,
  });
  const sources = await buildListingRefundSources({
    purchase,
    paymentIntent,
    session,
  });
  const refundReferenceModel = paymentIntent?._id ? "PaymentIntent" : "ListingPlanPurchase";
  const refundReferenceId = paymentIntent?._id || purchase._id;
  const creditResult = await creditWalletService({
    userId: purchase.user,
    amount: refundAmount,
    currency:
      paymentIntent?.currency ||
      listing?.pricing?.currency ||
      getWalletCurrency(),
    type: "LISTING_REFUND",
    referenceModel: refundReferenceModel,
    referenceId: refundReferenceId,
    description: `Refund for rejected listing ${listing?.listingId || listing?._id}`,
    metadata: {
      listingId: listing?.listingId,
      listing: listing?._id,
      purchase: purchase._id,
      paymentIntent: paymentIntent?._id || null,
      plan: purchase.plan,
      planName: purchase.planNameSnapshot,
      basePrice: purchase.basePrice,
      vatAmount: purchase.vatAmount,
      finalPrice: purchase.finalPrice,
      addOnAmount: getListingAddOnRefundAmount(listing),
      refundAmount,
      originalPaymentMethod: purchase.paymentMethod,
      walletAmountUsed: purchase.walletAmountUsed,
      onlineAmountPaid: purchase.onlineAmountPaid,
      paymentReference: purchase.paymentReference,
      tapChargeSources: sources,
    },
    adminId,
    session,
  });

  if (!creditResult.alreadyProcessed) {
    await createWalletRefundSources({
      wallet: creditResult.wallet,
      transaction: creditResult.transaction,
      paymentIntent,
      sources,
      metadata: {
        listingId: listing?.listingId || "",
        listing: listing?._id ? String(listing._id) : "",
        purchase: String(purchase._id),
        plan: purchase.plan ? String(purchase.plan) : "",
      },
      session,
    });
  }

  return creditResult;
};

export const debitWalletForPaymentService = async ({
  userId,
  amount,
  type = "PAYMENT",
  currency = getWalletCurrency(),
  referenceModel = "",
  referenceId = null,
  description = "",
  metadata = {},
  session = null,
}) => {
  const debitAmount = roundMoney(amount);

  if (debitAmount <= 0) {
    throw ApiError(400, "Wallet debit amount must be greater than zero");
  }

  const wallet = await getOrCreateWalletService(userId, { session });
  const walletCurrency = String(currency || wallet.currency || getWalletCurrency())
    .trim()
    .toUpperCase();

  if (wallet.balance < debitAmount) {
    throw ApiError(400, "Insufficient wallet balance");
  }

  wallet.balance = roundMoney(wallet.balance - debitAmount);
  wallet.totalDebited = roundMoney(wallet.totalDebited + debitAmount);

  await wallet.save({ session });

  const [transaction] = await WalletTransaction.create(
    [
      {
        transactionId: await generateTransactionId(),
        wallet: wallet._id,
        user: userId,
        type,
        direction: "DEBIT",
        currency: walletCurrency,
        amount: debitAmount,
        netAmount: debitAmount,
        balanceAfter: wallet.balance,
        status: "COMPLETED",
        referenceModel,
        referenceId,
        description,
        metadata,
      },
    ],
    {
      session,
    },
  );

  return {
    wallet,
    transaction,
  };
};

export const holdWalletForPaymentService = async ({
  userId,
  amount,
  currency = getWalletCurrency(),
  requireRefundSourceAllocation = false,
  session = null,
}) => {
  const holdAmount = roundMoney(amount);

  if (holdAmount <= 0) {
    return null;
  }

  const wallet = await getOrCreateWalletService(userId, { session });
  const walletCurrency = String(currency || wallet.currency || getWalletCurrency())
    .trim()
    .toUpperCase();

  if (wallet.balance < holdAmount) {
    throw ApiError(400, "Insufficient wallet balance");
  }

  const sourceAllocations = requireRefundSourceAllocation
    ? await allocateWalletRefundSourcesForHold({
        userId,
        amount: holdAmount,
        currency: walletCurrency,
        session,
      })
    : [];

  wallet.balance = roundMoney(wallet.balance - holdAmount);
  wallet.holdBalance = roundMoney(wallet.holdBalance + holdAmount);

  await wallet.save({ session });

  return {
    wallet,
    sourceAllocations,
  };
};

export const releaseWalletPaymentHoldService = async ({
  userId,
  amount,
  sourceAllocations = [],
  session = null,
}) => {
  const releaseAmount = roundMoney(amount);

  if (releaseAmount <= 0) {
    return null;
  }

  const wallet = await getOrCreateWalletService(userId, { session });

  wallet.holdBalance = roundMoney(Math.max(0, wallet.holdBalance - releaseAmount));
  wallet.balance = roundMoney(wallet.balance + releaseAmount);

  await restoreWalletRefundSourceAllocations({
    allocations: sourceAllocations,
    mode: "hold",
    session,
  });

  await wallet.save({ session });

  return wallet;
};

export const captureWalletPaymentHoldService = async ({
  userId,
  amount,
  type = "PAYMENT",
  currency = getWalletCurrency(),
  referenceModel = "",
  referenceId = null,
  description = "",
  metadata = {},
  session = null,
}) => {
  const captureAmount = roundMoney(amount);

  if (captureAmount <= 0) {
    return null;
  }

  const wallet = await getOrCreateWalletService(userId, { session });
  const walletCurrency = String(currency || wallet.currency || getWalletCurrency())
    .trim()
    .toUpperCase();

  if (wallet.holdBalance < captureAmount) {
    throw ApiError(400, "Wallet hold balance is not enough for this payment");
  }

  if (referenceId) {
    const existingTransaction = await WalletTransaction.findOne({
      user: userId,
      type,
      direction: "DEBIT",
      referenceModel,
      referenceId,
      status: { $in: ["PENDING", "COMPLETED"] },
    }).session(session);

    if (existingTransaction) {
      return {
        wallet,
        transaction: existingTransaction,
        alreadyProcessed: true,
      };
    }
  }

  wallet.holdBalance = roundMoney(wallet.holdBalance - captureAmount);
  wallet.totalDebited = roundMoney(wallet.totalDebited + captureAmount);

  await wallet.save({ session });

  const [transaction] = await WalletTransaction.create(
    [
      {
        transactionId: await generateTransactionId(),
        wallet: wallet._id,
        user: userId,
        type,
        direction: "DEBIT",
        currency: walletCurrency,
        amount: captureAmount,
        netAmount: captureAmount,
        balanceAfter: wallet.balance,
        status: "COMPLETED",
        referenceModel,
        referenceId,
        description,
        metadata,
      },
    ],
    {
      session,
    },
  );

  return {
    wallet,
    transaction,
    alreadyProcessed: false,
  };
};

export const createWithdrawalRequestService = async ({ userId, payload }) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const amount = roundMoney(payload.amount);
    const feeRate = getWithdrawalFeeRate();
    const feeAmount = roundMoney(amount * feeRate);
    const netAmount = roundMoney(amount - feeAmount);
    const wallet = await getOrCreateWalletService(userId, { session });
    const currency = wallet.currency || getWalletCurrency();

    if (wallet.balance < amount) {
      throw ApiError(400, "Insufficient wallet balance for withdrawal");
    }

    const withdrawableBalance = await getWithdrawableWalletBalance({
      userId,
      currency,
      session,
    });

    if (withdrawableBalance < amount) {
      throw ApiError(
        400,
        "Withdrawal is available only for wallet credits linked to Tap payments",
      );
    }

    const sourceAllocations = await allocateWalletRefundSourcesForHold({
      userId,
      amount,
      currency,
      session,
    });

    wallet.balance = roundMoney(wallet.balance - amount);
    wallet.holdBalance = roundMoney(wallet.holdBalance + amount);

    await wallet.save({ session });

    const [transaction] = await WalletTransaction.create(
      [
        {
          transactionId: await generateTransactionId(),
          wallet: wallet._id,
          user: userId,
          type: "WITHDRAWAL_REQUEST",
          direction: "DEBIT",
          currency,
          amount,
          feeAmount,
          netAmount,
          balanceAfter: wallet.balance,
          status: "PENDING",
          description: "Wallet withdrawal requested",
          metadata: {
            refundMethod: "TAP_ORIGINAL_PAYMENT_METHOD",
            sourceAllocations,
          },
        },
      ],
      { session },
    );

    const [withdrawalRequest] = await WalletWithdrawalRequest.create(
      [
        {
          withdrawalId: await generateWithdrawalId(),
          wallet: wallet._id,
          user: userId,
          transaction: transaction._id,
          amount,
          currency,
          feeRate,
          feeAmount,
          netAmount,
          payoutMethod: "OTHER",
          payoutDetails: {
            note:
              payload.note ||
              "Refund will be sent to the original Tap payment method.",
          },
          refundItems: buildRefundItemsFromAllocations({
            allocations: sourceAllocations,
          }),
        },
      ],
      { session },
    );

    withdrawalRequest.refundItems = buildRefundItemsFromAllocations({
      allocations: sourceAllocations,
      withdrawalId: withdrawalRequest.withdrawalId,
    });
    await withdrawalRequest.save({ session });

    await session.commitTransaction();

    await notifySafely(
      () => sendWithdrawalStatusNotification({ withdrawalId: withdrawalRequest._id }),
      "notification:wallet:withdrawal-submitted"
    );

    return withdrawalRequest;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const getMyWithdrawalRequestsService = async ({
  userId,
  query = {},
  language = "en",
}) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);
  const skip = (page - 1) * limit;

  const [result = {}] = await WalletWithdrawalRequest.aggregate([
    { $match: { user: new mongoose.Types.ObjectId(userId) } },
    {
      $facet: {
        items: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              withdrawalId: 1,
              amount: 1,
              currency: 1,
              feeAmount: 1,
              netAmount: 1,
              completedAmount: 1,
              failedAmount: 1,
              returnedAmount: 1,
              status: 1,
              payoutMethod: 1,
              payoutDetails: 1,
              refundItems: 1,
              paymentReference: 1,
              adminNote: 1,
              translations: 1,
              reviewedAt: 1,
              paidAt: 1,
              createdAt: 1,
            },
          },
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);
  const items = result.items || [];
  const totalItems = result.metadata?.[0]?.totalItems || 0;

  await translateDocuments({
    documents: items,
    model: WalletWithdrawalRequest,
    language,
    paths: ["payoutDetails.note", "adminNote"],
  });

  return createPaginationResponse({
    items,
    page,
    limit,
    totalItems,
  });
};

export const getAdminWalletsService = async (query = {}) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);
  const skip = (page - 1) * limit;
  const filter = {};
  const preFacetStages = getAdminWalletUserLookupStages(query.country);
  const search = query.search?.trim();

  if (search) {
    const escapedSearch = escapeRegex(search);
    preFacetStages.push({
      $match: {
        $or: [
          { "user.fullName": { $regex: escapedSearch, $options: "i" } },
          { "user.name": { $regex: escapedSearch, $options: "i" } },
          { "user.email": { $regex: escapedSearch, $options: "i" } },
          { "user.phone": { $regex: escapedSearch, $options: "i" } },
          { "user.countryCode": { $regex: escapedSearch, $options: "i" } },
        ],
      },
    });
  }

  const { items, totalItems } = await getFacetPage({
    model: Wallet,
    match: filter,
    sort: { updatedAt: -1 },
    skip,
    limit,
    preFacetStages,
    itemStages: [
      {
        $project: {
          user: 1,
          balance: 1,
          holdBalance: 1,
          currency: 1,
          totalCredited: 1,
          totalDebited: 1,
          totalWithdrawn: 1,
          totalFees: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ],
  });
  const enrichedItems = await Promise.all(
    items.map(async (wallet) => {
      const sourceWithdrawableBalance = await getWithdrawableWalletBalance({
        userId: wallet.user?._id || wallet.user,
        currency: wallet.currency,
      });
      const availableBalance = roundMoney(Math.max(0, Number(wallet.balance || 0)));

      return {
        ...wallet,
        withdrawableBalance: roundMoney(
          Math.min(sourceWithdrawableBalance, availableBalance),
        ),
      };
    }),
  );

  return createPaginationResponse({
    items: enrichedItems,
    page,
    limit,
    totalItems,
  });
};

export const getAdminUserWalletService = async (userId, country = "") => {
  const normalizedCountry = getNormalizedAdminCountry(country);
  const userFilter = normalizedCountry
    ? { _id: userId, countryIso: normalizedCountry.iso }
    : { _id: userId };

  const user = await User.findOne(userFilter).select(
    "fullName email phone countryCode accountType isActive",
  );

  if (!user) {
    throw ApiError(404, "User not found");
  }

  const wallet = await getOrCreateWalletService(userId);

  return {
    user,
    wallet,
  };
};

export const getAdminWithdrawalRequestsService = async (query = {}) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);
  const skip = (page - 1) * limit;
  const search = query.search?.trim();
  const filter = {};

  if (query.status) {
    filter.status = query.status;
  }

  if (search) {
    const escapedSearch = escapeRegex(search);
    const normalizedCountry = getNormalizedAdminCountry(query.country);
    const users = await User.find({
      $or: [
        { fullName: { $regex: escapedSearch, $options: "i" } },
        { name: { $regex: escapedSearch, $options: "i" } },
        { email: { $regex: escapedSearch, $options: "i" } },
        { phone: { $regex: escapedSearch, $options: "i" } },
      ],
      ...(normalizedCountry ? { countryIso: normalizedCountry.iso } : {}),
    }).select("_id");

    filter.$or = [
      { withdrawalId: { $regex: escapedSearch, $options: "i" } },
      { paymentReference: { $regex: escapedSearch, $options: "i" } },
      { "payoutDetails.accountHolderName": { $regex: escapedSearch, $options: "i" } },
      { "payoutDetails.bankName": { $regex: escapedSearch, $options: "i" } },
      ...(users.length ? [{ user: { $in: users.map((item) => item._id) } }] : []),
    ];
  }

  const { items, totalItems } = await getFacetPage({
    model: WalletWithdrawalRequest,
    match: filter,
    sort: { createdAt: -1 },
    skip,
    limit,
    preFacetStages: getAdminWalletUserLookupStages(query.country),
    itemStages: [
      {
        $lookup: {
          from: Admin.collection.name,
          localField: "reviewedBy",
          foreignField: "_id",
          as: "reviewedBy",
          pipeline: [{ $project: { name: 1, email: 1 } }],
        },
      },
      {
        $lookup: {
          from: Admin.collection.name,
          localField: "paidBy",
          foreignField: "_id",
          as: "paidBy",
          pipeline: [{ $project: { name: 1, email: 1 } }],
        },
      },
      { $unwind: { path: "$reviewedBy", preserveNullAndEmptyArrays: true } },
      { $unwind: { path: "$paidBy", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          withdrawalId: 1,
          user: 1,
          wallet: 1,
          transaction: 1,
          amount: 1,
          currency: 1,
          feeAmount: 1,
          netAmount: 1,
          completedAmount: 1,
          failedAmount: 1,
          returnedAmount: 1,
          status: 1,
          payoutMethod: 1,
          payoutDetails: 1,
          refundItems: 1,
          paymentReference: 1,
          adminNote: 1,
          reviewedBy: 1,
          reviewedAt: 1,
          paidBy: 1,
          paidAt: 1,
          createdAt: 1,
        },
      },
    ],
  });

  return createPaginationResponse({
    items,
    page,
    limit,
    totalItems,
  });
};

export const approveWithdrawalRequestService = async ({
  withdrawalId,
  adminId,
  adminNote = "",
}) => {
  const withdrawalRequest = await WalletWithdrawalRequest.findOne({
    _id: withdrawalId,
  });

  if (!withdrawalRequest) {
    throw ApiError(404, "Withdrawal request not found");
  }

  if (withdrawalRequest.status !== "PENDING") {
    throw ApiError(400, "Only pending withdrawal requests can be approved");
  }

  if (!withdrawalRequest.refundItems?.length) {
    throw ApiError(400, "This withdrawal has no Tap charge sources to refund");
  }

  withdrawalRequest.status = "PROCESSING";
  withdrawalRequest.adminNote = adminNote;
  withdrawalRequest.reviewedBy = adminId;
  withdrawalRequest.reviewedAt = new Date();

  await withdrawalRequest.save();

  await notifySafely(
    () => sendWithdrawalStatusNotification({ withdrawalId: withdrawalRequest._id }),
    "notification:wallet:withdrawal-processing"
  );

  const nextRefundItems = [];

  for (const item of withdrawalRequest.refundItems) {
    if (["SUCCEEDED", "PROCESSING"].includes(item.status)) {
      nextRefundItems.push(item);
      continue;
    }

    const idempotencyKey =
      item.idempotencyKey ||
      [
        "wallet-withdrawal",
        withdrawalRequest.withdrawalId,
        item.tapChargeId,
        String(item._id),
      ].join(":");

    try {
      const { refund } = await createTapRefund({
        chargeId: item.tapChargeId,
        amount: item.amount,
        currency: item.currency || withdrawalRequest.currency || getWalletCurrency(),
        reason: "Wallet withdrawal refund",
        metadata: {
          withdrawalId: withdrawalRequest.withdrawalId,
          withdrawalRequestId: String(withdrawalRequest._id),
          walletId: String(withdrawalRequest.wallet),
          userId: String(withdrawalRequest.user),
          sourceId: item.source ? String(item.source) : "",
        },
        idempotencyKey,
      });

      item.tapRefundId = refund.id || item.tapRefundId || "";
      item.status = isTapRefundSuccessful(refund) ? "SUCCEEDED" : "PROCESSING";
      item.idempotencyKey = idempotencyKey;
      item.failureReason = "";
      item.providerResponse = refund;
      item.processedAt = new Date();
      nextRefundItems.push(item);
    } catch (error) {
      item.status = "FAILED";
      item.idempotencyKey = idempotencyKey;
      item.failureReason = error.message || "Tap refund failed";
      item.processedAt = new Date();
      nextRefundItems.push(item);
    }
  }

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const lockedWithdrawal = await WalletWithdrawalRequest.findById(
      withdrawalRequest._id,
    ).session(session);
    const wallet = await Wallet.findById(withdrawalRequest.wallet).session(session);

    if (!lockedWithdrawal || !wallet) {
      throw ApiError(404, "Withdrawal request or wallet not found");
    }

    lockedWithdrawal.refundItems = nextRefundItems;

    const succeededItems = nextRefundItems.filter(
      (item) => item.status === "SUCCEEDED",
    );
    const failedItems = nextRefundItems.filter((item) => item.status === "FAILED");
    const processingItems = nextRefundItems.filter(
      (item) => item.status === "PROCESSING",
    );
    const completedAmount = roundMoney(
      succeededItems.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    );
    const failedAmount = roundMoney(
      failedItems.reduce((sum, item) => sum + Number(item.amount || 0), 0),
    );

    if (completedAmount > 0) {
      await consumeWithdrawalSourceAllocations({
        allocations: succeededItems.map((item) => ({
          source: item.source,
          tapChargeId: item.tapChargeId,
          amount: item.amount,
          currency: item.currency,
        })),
        session,
      });
      wallet.holdBalance = roundMoney(
        Math.max(0, wallet.holdBalance - completedAmount),
      );
      wallet.totalDebited = roundMoney(wallet.totalDebited + completedAmount);
      wallet.totalWithdrawn = roundMoney(wallet.totalWithdrawn + completedAmount);
    }

    const returnedAmount = await returnFailedWithdrawalAmount({
      withdrawalRequest: lockedWithdrawal,
      wallet,
      failedItems,
      session,
    });

    lockedWithdrawal.completedAmount = completedAmount;
    lockedWithdrawal.failedAmount = failedAmount;
    lockedWithdrawal.returnedAmount = returnedAmount;
    lockedWithdrawal.paymentReference = nextRefundItems
      .map((item) => item.tapRefundId)
      .filter(Boolean)
      .join(",");

    if (processingItems.length) {
      lockedWithdrawal.status =
        completedAmount > 0 || failedAmount > 0 ? "PARTIALLY_COMPLETED" : "PROCESSING";
    } else if (failedAmount > 0 && completedAmount > 0) {
      lockedWithdrawal.status = "PARTIALLY_COMPLETED";
    } else if (failedAmount > 0) {
      lockedWithdrawal.status = "FAILED";
    } else {
      lockedWithdrawal.status = "COMPLETED";
      lockedWithdrawal.paidBy = adminId;
      lockedWithdrawal.paidAt = new Date();
    }

    await wallet.save({ session });
    await lockedWithdrawal.save({ session });
    await WalletTransaction.findByIdAndUpdate(
      lockedWithdrawal.transaction,
      {
        status: lockedWithdrawal.status,
        balanceAfter: wallet.balance,
        metadata: {
          refundMethod: "TAP_ORIGINAL_PAYMENT_METHOD",
          refundItems: nextRefundItems.map((item) => ({
            tapChargeId: item.tapChargeId,
            tapRefundId: item.tapRefundId,
            amount: item.amount,
            currency: item.currency,
            status: item.status,
          })),
        },
      },
      { session },
    );

    await session.commitTransaction();

    await notifySafely(
      () => sendWithdrawalStatusNotification({ withdrawalId: lockedWithdrawal._id }),
      `notification:wallet:withdrawal-${lockedWithdrawal.status.toLowerCase()}`
    );

    return lockedWithdrawal;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const rejectWithdrawalRequestService = async ({
  withdrawalId,
  adminId,
  adminNote = "",
}) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const withdrawalRequest = await WalletWithdrawalRequest.findOne({
      _id: withdrawalId,
    }).session(session);

    if (!withdrawalRequest) {
      throw ApiError(404, "Withdrawal request not found");
    }

    if (withdrawalRequest.status !== "PENDING") {
      throw ApiError(400, "Only pending withdrawal requests can be rejected");
    }

    const wallet = await Wallet.findById(withdrawalRequest.wallet).session(session);

    if (!wallet) {
      throw ApiError(404, "Wallet not found");
    }

    wallet.holdBalance = roundMoney(
      Math.max(0, wallet.holdBalance - withdrawalRequest.amount),
    );
    wallet.balance = roundMoney(wallet.balance + withdrawalRequest.amount);

    await restoreWalletRefundSourceAllocations({
      allocations: withdrawalRequest.refundItems.map((item) => ({
        source: item.source,
        tapChargeId: item.tapChargeId,
        amount: item.amount,
        currency: item.currency,
      })),
      mode: "hold",
      session,
    });

    await wallet.save({ session });

    await WalletTransaction.findByIdAndUpdate(
      withdrawalRequest.transaction,
      {
        status: "REJECTED",
        balanceAfter: wallet.balance,
      },
      { session },
    );

    await WalletTransaction.create(
      [
        {
          transactionId: await generateTransactionId(),
          wallet: wallet._id,
          user: withdrawalRequest.user,
          type: "WITHDRAWAL_REJECTED",
          direction: "CREDIT",
          currency: withdrawalRequest.currency || getWalletCurrency(),
          amount: withdrawalRequest.amount,
          netAmount: withdrawalRequest.amount,
          balanceAfter: wallet.balance,
          status: "COMPLETED",
          referenceModel: "WalletWithdrawalRequest",
          referenceId: withdrawalRequest._id,
          description: "Withdrawal request rejected and amount returned",
          createdByAdmin: adminId,
        },
      ],
      { session },
    );

    withdrawalRequest.status = "REJECTED";
    withdrawalRequest.adminNote = adminNote;
    withdrawalRequest.reviewedBy = adminId;
    withdrawalRequest.reviewedAt = new Date();

    await withdrawalRequest.save({ session });
    await session.commitTransaction();

    await notifySafely(
      () => sendWithdrawalStatusNotification({ withdrawalId: withdrawalRequest._id }),
      "notification:wallet:withdrawal-rejected"
    );

    return withdrawalRequest;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const markWithdrawalRequestPaidService = async ({
  withdrawalId,
  adminId,
  paymentReference = "",
  adminNote = "",
}) => {
  throw ApiError(
    400,
    "Manual withdrawal payout is disabled. Confirm withdrawal to process Tap refunds to original payment methods.",
  );

  // Legacy payout code is intentionally unreachable and kept only to avoid
  // changing old imports/routes until the admin UI fully stops calling it.
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const withdrawalRequest = await WalletWithdrawalRequest.findOne({
      _id: withdrawalId,
    }).session(session);

    if (!withdrawalRequest) {
      throw ApiError(404, "Withdrawal request not found");
    }

    if (withdrawalRequest.status !== "APPROVED") {
      throw ApiError(400, "Only approved withdrawal requests can be marked as paid");
    }

    const wallet = await Wallet.findById(withdrawalRequest.wallet).session(session);

    if (!wallet) {
      throw ApiError(404, "Wallet not found");
    }

    if (wallet.holdBalance < withdrawalRequest.amount) {
      throw ApiError(400, "Wallet hold balance is not enough for this withdrawal");
    }

    wallet.holdBalance = roundMoney(wallet.holdBalance - withdrawalRequest.amount);
    wallet.totalDebited = roundMoney(wallet.totalDebited + withdrawalRequest.amount);
    wallet.totalWithdrawn = roundMoney(
      wallet.totalWithdrawn + withdrawalRequest.netAmount,
    );
    wallet.totalFees = roundMoney(wallet.totalFees + withdrawalRequest.feeAmount);

    await wallet.save({ session });

    await WalletTransaction.findByIdAndUpdate(
      withdrawalRequest.transaction,
      {
        status: "COMPLETED",
        balanceAfter: wallet.balance,
        metadata: {
          payoutMethod: withdrawalRequest.payoutMethod,
          paymentReference,
        },
      },
      { session },
    );

    withdrawalRequest.status = "PAID";
    withdrawalRequest.paymentReference = paymentReference;
    withdrawalRequest.adminNote = adminNote || withdrawalRequest.adminNote;
    withdrawalRequest.paidBy = adminId;
    withdrawalRequest.paidAt = new Date();

    await withdrawalRequest.save({ session });
    await session.commitTransaction();

    await notifySafely(
      () => sendWithdrawalStatusNotification({ withdrawalId: withdrawalRequest._id }),
      "notification:wallet:withdrawal-paid"
    );

    return withdrawalRequest;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const processTapRefundWebhookService = async (payload = {}) => {
  const refundId = payload.id || payload.refund?.id || "";
  const refundStatus = String(payload.status || payload.refund?.status || "")
    .trim()
    .toUpperCase();

  if (!refundId) {
    return null;
  }

  const withdrawalRequest = await WalletWithdrawalRequest.findOne({
    "refundItems.tapRefundId": refundId,
  });

  if (!withdrawalRequest) {
    return null;
  }

  const item = withdrawalRequest.refundItems.find(
    (refundItem) => refundItem.tapRefundId === refundId,
  );

  if (!item || ["SUCCEEDED", "FAILED"].includes(item.status)) {
    return withdrawalRequest;
  }

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const lockedWithdrawal = await WalletWithdrawalRequest.findById(
      withdrawalRequest._id,
    ).session(session);
    const wallet = await Wallet.findById(withdrawalRequest.wallet).session(session);

    if (!lockedWithdrawal || !wallet) {
      throw ApiError(404, "Withdrawal request or wallet not found");
    }

    const lockedItem = lockedWithdrawal.refundItems.find(
      (refundItem) => refundItem.tapRefundId === refundId,
    );

    if (!lockedItem || ["SUCCEEDED", "FAILED"].includes(lockedItem.status)) {
      await session.commitTransaction();
      return lockedWithdrawal;
    }

    if (["REFUNDED", "SUCCESS", "SUCCEEDED", "COMPLETED"].includes(refundStatus)) {
      lockedItem.status = "SUCCEEDED";
      lockedItem.failureReason = "";
      lockedItem.providerResponse = payload;
      lockedItem.processedAt = new Date();

      await consumeWithdrawalSourceAllocations({
        allocations: [
          {
            source: lockedItem.source,
            tapChargeId: lockedItem.tapChargeId,
            amount: lockedItem.amount,
            currency: lockedItem.currency,
          },
        ],
        session,
      });

      wallet.holdBalance = roundMoney(
        Math.max(0, wallet.holdBalance - lockedItem.amount),
      );
      wallet.totalDebited = roundMoney(wallet.totalDebited + lockedItem.amount);
      wallet.totalWithdrawn = roundMoney(
        wallet.totalWithdrawn + lockedItem.amount,
      );
    } else if (["FAILED", "DECLINED", "CANCELLED", "REJECTED"].includes(refundStatus)) {
      lockedItem.status = "FAILED";
      lockedItem.failureReason =
        payload.response?.message || payload.message || "Tap refund failed";
      lockedItem.providerResponse = payload;
      lockedItem.processedAt = new Date();

      await returnFailedWithdrawalAmount({
        withdrawalRequest: lockedWithdrawal,
        wallet,
        failedItems: [lockedItem],
        session,
      });
    }

    const succeededItems = lockedWithdrawal.refundItems.filter(
      (refundItem) => refundItem.status === "SUCCEEDED",
    );
    const failedItems = lockedWithdrawal.refundItems.filter(
      (refundItem) => refundItem.status === "FAILED",
    );
    const processingItems = lockedWithdrawal.refundItems.filter((refundItem) =>
      ["PENDING", "PROCESSING"].includes(refundItem.status),
    );

    lockedWithdrawal.completedAmount = roundMoney(
      succeededItems.reduce((sum, refundItem) => sum + refundItem.amount, 0),
    );
    lockedWithdrawal.failedAmount = roundMoney(
      failedItems.reduce((sum, refundItem) => sum + refundItem.amount, 0),
    );
    lockedWithdrawal.returnedAmount = lockedWithdrawal.failedAmount;

    if (processingItems.length) {
      lockedWithdrawal.status =
        lockedWithdrawal.completedAmount > 0 || lockedWithdrawal.failedAmount > 0
          ? "PARTIALLY_COMPLETED"
          : "PROCESSING";
    } else if (lockedWithdrawal.failedAmount > 0 && lockedWithdrawal.completedAmount > 0) {
      lockedWithdrawal.status = "PARTIALLY_COMPLETED";
    } else if (lockedWithdrawal.failedAmount > 0) {
      lockedWithdrawal.status = "FAILED";
    } else {
      lockedWithdrawal.status = "COMPLETED";
      lockedWithdrawal.paidAt = lockedWithdrawal.paidAt || new Date();
    }

    await wallet.save({ session });
    await lockedWithdrawal.save({ session });
    await WalletTransaction.findByIdAndUpdate(
      lockedWithdrawal.transaction,
      {
        status: lockedWithdrawal.status,
        balanceAfter: wallet.balance,
      },
      { session },
    );

    await session.commitTransaction();

    if (!processingItems.length) {
      await notifySafely(
        () => sendWithdrawalStatusNotification({ withdrawalId: lockedWithdrawal._id }),
        `notification:wallet:withdrawal-webhook-${lockedWithdrawal.status.toLowerCase()}`
      );
    }

    return lockedWithdrawal;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};
