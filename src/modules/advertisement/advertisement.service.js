import mongoose from "mongoose";

import Advertisement, { ADVERTISEMENT_SOURCES } from "./advertisement.model.js";
import AdvertisementSubscription from "../advertisementSubscription/advertisementSubscription.model.js";
import { resolveAdvertisementSubscriptionForCountry } from "../advertisementSubscription/advertisementSubscription.service.js";
import {
  getActiveAdvertisementLaunchOfferService,
  getAdvertisementBundlePackageService,
} from "../advertisementPromotion/advertisementPromotion.service.js";
import Dealer from "../dealer/dealer.model.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import { getDealerSubscriptionCycleEndDate } from "../dealerSubscription/dealerSubscription.utils.js";
import Lead from "../leads/lead.model.js";
import User from "../user/user.model.js";
import Admin from "../admin/admin.model.js";
import {
  ACTIVE_ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_CATEGORY_LABELS,
  ADVERTISEMENT_CATEGORY_LABELS_BY_LANGUAGE,
} from "../advertisementSubscription/advertisementSubscription.constants.js";
import {
  ADVERTISEMENT_GCC_COUNTRY_ISOS,
  getAdvertisementCountryDialCode,
  getAdvertisementBusinessCategoryLabel,
  getAdvertisementCountryName,
  getAdvertisementCountryPhoneLength,
} from "./advertisementBusiness.constants.js";
import { getDealerProfileMasterOptionsService } from "../catalog/dealerProfileMaster.service.js";
import ApiError from "../../utils/ApiError.js";
import { copyStoredFile, deleteFile } from "../../utils/storage.service.js";
import { getNextSequence } from "../../shared/counter/counter.service.js";
import { creditAdvertisementRefundService } from "../wallet/wallet.service.js";
import {
  sendAdvertisementApprovalEmail,
  sendAdvertisementRejectionEmail,
} from "../../utils/reviewNotification.email.js";
import {
  notifySafely,
  sendAdvertisementStatusNotification,
  sendRefundProcessedNotification,
} from "../notifications/notification.service.js";
import { translateDocuments } from "../translation/translation.service.js";

const escapeRegex = (value = "") => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const parseCsv = (value = "") =>
  String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const createPaginationResponse = ({ items, page, limit, totalItems }) => {
  const totalPages = Math.ceil(totalItems / limit);

  return {
    items,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

const ADVERTISEMENT_TRANSLATION_PATHS = [
  "name",
  "details.businessName",
  "details.businessCategoryLabelSnapshot",
  "details.countryNameSnapshot",
  "details.tagline",
  "rejectionReason",
  "rejectionRemark",
];

const attachCategoryLabel = (advertisement, language = "en") => {
  const labels =
    ADVERTISEMENT_CATEGORY_LABELS_BY_LANGUAGE[language] ||
    ADVERTISEMENT_CATEGORY_LABELS;

  return {
    ...advertisement,
    categoryLabel: labels[advertisement.category],
    isBundleParent:
      advertisement.packageType === "BUNDLE" &&
      !advertisement.bundleParentAdvertisement,
    isBundleSlot: Boolean(advertisement.bundleParentAdvertisement),
  };
};

const normalizeDealerPlanTier = (planName = "") => {
  const normalized = String(planName).trim().toLowerCase();

  if (normalized.includes("premium")) return "premium";
  if (normalized.includes("prestige")) return "prestige";
  if (normalized.includes("pro")) return "pro";

  return "";
};

const buildDealerPlanBadge = (subscription) => {
  const planName =
    subscription?.planNameSnapshot ||
    subscription?.plan?.planName ||
    "";
  const tier = normalizeDealerPlanTier(planName);

  if (!tier) return null;

  return {
    tier,
    planName,
  };
};

const attachDealerPlanBadges = async (advertisements = []) => {
  const userIds = [
    ...new Set(
      advertisements
        .map((advertisement) => advertisement?.createdByUser)
        .filter(Boolean)
        .map((id) => String(id)),
    ),
  ];

  if (!userIds.length) {
    return advertisements.map((advertisement) => ({
      ...advertisement,
      dealerPlanBadge: null,
    }));
  }

  const now = new Date();
  const dealers = await Dealer.find({
    user: { $in: userIds },
    status: "APPROVED",
  })
    .select("user subscription")
    .populate({
      path: "subscription",
      select: "planNameSnapshot status endDate plan",
      populate: {
        path: "plan",
        select: "planName",
      },
    })
    .lean();

  const badgesByUserId = new Map(
    dealers.map((dealer) => {
      const subscription = dealer.subscription;
      const isActive =
        subscription?.status === "ACTIVE" &&
        (!subscription.endDate || new Date(subscription.endDate) >= now);

      return [
        String(dealer.user),
        isActive ? buildDealerPlanBadge(subscription) : null,
      ];
    }),
  );

  return advertisements.map((advertisement) => ({
    ...advertisement,
    dealerPlanBadge: badgesByUserId.get(String(advertisement.createdByUser)) || null,
  }));
};

const getAdvertisementPrice = async ({ category, durationDays, userId = null }) => {
  const user = userId
    ? await User.findById(userId).select("countryIso")
    : null;
  const subscription = await AdvertisementSubscription.findOne({
    category,
    status: "ACTIVE",
    isDeleted: false,
  }).lean();

  if (!subscription) {
    throw ApiError(
      400,
      "Active advertisement subscription pricing is required for this category",
    );
  }

  const resolvedSubscription = resolveAdvertisementSubscriptionForCountry(
    subscription,
    user?.countryIso,
  );

  if (!resolvedSubscription.isSelectable) {
    throw ApiError(
      403,
      `${resolvedSubscription.categoryLabel || "Advertisement"} is coming soon in ${
        resolvedSubscription.countryName || "your country"
      }`,
    );
  }

  const tier = resolvedSubscription.pricingTiers.find(
    (item) => item.durationDays === durationDays,
  );

  if (!tier) {
    throw ApiError(
      400,
      "Advertisement pricing is not configured for the selected duration",
    );
  }

  return {
    price: tier.price,
    currency: resolvedSubscription.currency,
    vatEnabled: Boolean(resolvedSubscription.vatEnabled),
    vatPercentage: resolvedSubscription.vatEnabled
      ? Number(resolvedSubscription.vatPercentage || 0)
      : 0,
    taxName: resolvedSubscription.taxName || "VAT",
  };
};

const resolveAdvertisementPackageForPayload = async ({
  payload,
  userId = null,
  isAdminCreated = false,
  dealerPlanBenefit = null,
}) => {
  const user = userId
    ? await User.findById(userId).select("countryIso")
    : null;
  const packageType = payload.packageType === "BUNDLE" ? "BUNDLE" : "INDIVIDUAL";

  if (isAdminCreated || dealerPlanBenefit) {
    return {
      packageType: "INDIVIDUAL",
      category: payload.category,
      durationDays: payload.durationDays,
      paidDurationDaysSnapshot: payload.durationDays,
      freeAdditionalDaysSnapshot: 0,
      launchOfferApplied: false,
      priceSnapshot: { price: 0, currency: "BHD" },
      originalPriceSnapshot: 0,
      savingsSnapshot: 0,
      bundleCode: "",
      bundleNameSnapshot: "",
      bundleItemsSnapshot: [],
    };
  }

  if (packageType === "BUNDLE") {
    const bundle = await getAdvertisementBundlePackageService({
      bundleCode: payload.bundleCode,
      countryIso: user?.countryIso,
    });
    const firstBundleCategory = bundle.items?.[0]?.category || null;

    return {
      packageType: "BUNDLE",
      category: firstBundleCategory,
      durationDays: bundle.baseDurationDays,
      paidDurationDaysSnapshot: bundle.baseDurationDays,
      freeAdditionalDaysSnapshot: 0,
      launchOfferApplied: false,
      priceSnapshot: {
        price: bundle.bundlePrice,
        currency: bundle.currency,
        vatEnabled: bundle.vatEnabled,
        vatPercentage: bundle.vatPercentage,
        taxName: bundle.taxName,
      },
      originalPriceSnapshot: bundle.originalPrice,
      savingsSnapshot: bundle.savings,
      bundleCode: bundle.code,
      bundleNameSnapshot: bundle.name,
      bundleItemsSnapshot: bundle.items.map((item) => ({
        category: item.category,
        categoryLabel: item.categoryLabel,
        quantity: item.quantity,
        unitPrice: item.unitPrice || 0,
        lineTotal: item.lineTotal || 0,
      })),
    };
  }

  const priceSnapshot = await getAdvertisementPrice({
    category: payload.category,
    durationDays: payload.durationDays,
    userId,
  });
  const offer = await getActiveAdvertisementLaunchOfferService({
    countryIso: user?.countryIso,
    durationDays: payload.durationDays,
  });

  return {
    packageType: "INDIVIDUAL",
    category: payload.category,
    durationDays: payload.durationDays,
    paidDurationDaysSnapshot: payload.durationDays,
    freeAdditionalDaysSnapshot: Number(offer?.freeAdditionalDays || 0),
    launchOfferApplied: Boolean(offer),
    priceSnapshot,
    originalPriceSnapshot: priceSnapshot.price,
    savingsSnapshot: 0,
    bundleCode: "",
    bundleNameSnapshot: "",
    bundleItemsSnapshot: [],
  };
};

const calculateAdvertisementTotals = (price, tax = {}) => {
  const vatRate = tax.vatEnabled ? Number(tax.vatPercentage || 0) / 100 : 0;
  const vatAmount = Number((price * vatRate).toFixed(3));
  const totalAmount = Number((price + vatAmount).toFixed(3));

  return {
    vatRate,
    taxName: tax.taxName || "VAT",
    vatAmount,
    totalAmount,
  };
};

const PLAN_BENEFIT_BY_AD_CATEGORY = {
  HOME_PAGE_BANNER: {
    field: "homepageBannerSnapshot",
    planField: "homepageBanner",
    type: "HOMEPAGE_BANNER",
  },
  LISTING_BANNER: {
    field: "listingBannerSnapshot",
    planField: "listingBanner",
    type: "LISTING_BANNER",
  },
  SMALL_ADVERTISEMENT_SPACE: {
    field: "smallAdsSpaceSnapshot",
    planField: "smallAdsSpace",
    type: "SMALL_ADS_SPACE",
  },
};

const withOptionalSession = (query, session) => (session ? query.session(session) : query);

const getAvailableDealerPlanBenefit = async ({
  userId,
  category,
  session = null,
  excludeAdvertisementId = null,
}) => {
  const benefitConfig = PLAN_BENEFIT_BY_AD_CATEGORY[category];

  if (!benefitConfig || !userId) {
    return null;
  }

  const dealer = await withOptionalSession(
    Dealer.findOne({ user: userId, status: "APPROVED", isDeleted: { $ne: true } }).select("_id subscription"),
    session,
  );

  if (!dealer) {
    return null;
  }

  const now = new Date();
  const subscription = await withOptionalSession(
    DealerSubscription.findOne({
      _id: dealer.subscription,
      dealer: dealer._id,
      status: "ACTIVE",
      $or: [{ endDate: null }, { endDate: { $gte: now } }],
    }).populate("plan"),
    session,
  );

  if (!subscription) {
    return null;
  }

  const includedQuantity = Number(
    subscription[benefitConfig.field] ??
      subscription.plan?.[benefitConfig.planField] ??
      0,
  );

  if (includedQuantity <= 0) {
    return null;
  }

  const usageFilter = {
    createdByUser: userId,
    dealerSubscription: subscription._id,
    planBenefitType: benefitConfig.type,
    paymentMethod: "DEALER_PLAN",
    paymentStatus: "PAID",
    isDeleted: false,
    status: { $in: ["PENDING", "APPROVED", "ACTIVE"] },
  };

  if (excludeAdvertisementId) {
    usageFilter._id = { $ne: excludeAdvertisementId };
  }

  const usedQuantity = await withOptionalSession(
    Advertisement.countDocuments(usageFilter),
    session,
  );

  if (usedQuantity >= includedQuantity) {
    return null;
  }

  return {
    subscription,
    benefitType: benefitConfig.type,
    includedQuantity,
    usedQuantity,
    remainingQuantity: includedQuantity - usedQuantity,
  };
};

const getDealerPlanAdBenefits = async ({ userId }) => {
  const dealer = await Dealer.findOne({ user: userId, status: "APPROVED", isDeleted: { $ne: true } }).select(
    "_id subscription",
  );

  if (!dealer) {
    return {};
  }

  const now = new Date();
  const subscription = await DealerSubscription.findOne({
    _id: dealer.subscription,
    dealer: dealer._id,
    status: "ACTIVE",
    $or: [{ endDate: null }, { endDate: { $gte: now } }],
  }).populate("plan");

  if (!subscription) {
    return {};
  }

  const entries = await Promise.all(
    Object.entries(PLAN_BENEFIT_BY_AD_CATEGORY).map(async ([category, config]) => {
      const included = Number(
        subscription[config.field] ?? subscription.plan?.[config.planField] ?? 0,
      );

      if (included <= 0) {
        return [category, { included: 0, used: 0, remaining: 0 }];
      }

      const used = await Advertisement.countDocuments({
        createdByUser: userId,
        dealerSubscription: subscription._id,
        planBenefitType: config.type,
        paymentMethod: "DEALER_PLAN",
        paymentStatus: "PAID",
        isDeleted: false,
        status: { $in: ["PENDING", "APPROVED", "ACTIVE"] },
      });

      return [
        category,
        {
          included,
          used,
          remaining: Math.max(included - used, 0),
          subscriptionId: subscription._id,
          subscriptionEndsAt: subscription.endDate || null,
        },
      ];
    }),
  );

  return Object.fromEntries(entries);
};

export const searchAdvertisementBehalfDealersService = async ({
  query = {},
}) => {
  const search = String(query.search || "").trim();
  const countryIso = String(query.country || "").trim().toUpperCase();
  const limit = Math.min(Math.max(Number(query.limit || 8), 1), 20);
  const match = {
    status: "APPROVED",
    isDeleted: { $ne: true },
  };

  const pipeline = [
    { $match: match },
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
    { $unwind: "$user" },
    {
      $match: {
        "user.isActive": { $ne: false },
        "user.accountDeletion.isDeleted": { $ne: true },
      },
    },
  ];

  if (countryIso) {
    pipeline.push({
      $match: {
        "user.countryIso": countryIso,
      },
    });
  }

  if (search) {
    const searchRegex = {
      $regex: escapeRegex(search),
      $options: "i",
    };

    pipeline.push({
      $match: {
        $or: [
          { "business.name": searchRegex },
          { "business.email": searchRegex },
          { "business.phone": searchRegex },
          { "user.fullName": searchRegex },
          { "user.name": searchRegex },
          { "user.email": searchRegex },
          { "user.phone": searchRegex },
        ],
      },
    });
  }

  pipeline.push(
    { $sort: { updatedAt: -1 } },
    { $limit: limit },
    {
      $project: {
        _id: "$user._id",
        userId: "$user._id",
        fullName: "$user.fullName",
        name: "$user.name",
        email: "$user.email",
        phone: "$user.phone",
        countryCode: "$user.countryCode",
        countryIso: "$user.countryIso",
        accountType: "$user.accountType",
        dealerId: "$_id",
        businessName: "$business.name",
        businessPhone: "$business.phone",
        businessEmail: "$business.email",
        businessWhatsapp: "$business.whatsapp",
      },
    },
  );

  return Dealer.aggregate(pipeline);
};

export const getAdvertisementBehalfDealerAvailabilityService = async ({
  userId,
}) => {
  const dealer = await Dealer.findOne({
    user: userId,
    status: "APPROVED",
    isDeleted: { $ne: true },
  })
    .select("_id user business subscription")
    .populate("user", "fullName name email phone countryCode countryIso accountType")
    .lean();

  if (!dealer) {
    throw ApiError(404, "Approved dealer profile not found for selected user");
  }

  const now = new Date();
  const subscription = await DealerSubscription.findOne({
    _id: dealer.subscription,
    dealer: dealer._id,
    status: "ACTIVE",
    $or: [{ endDate: null }, { endDate: { $gte: now } }],
  })
    .populate("plan")
    .lean();

  if (!subscription) {
    return {
      dealer,
      subscription: null,
      planAdBenefits: {},
      hasActiveSubscription: false,
    };
  }

  return {
    dealer,
    subscription: {
      _id: subscription._id,
      subId: subscription.subId,
      planNameSnapshot: subscription.planNameSnapshot,
      status: subscription.status,
      startDate: subscription.startDate,
      endDate: subscription.endDate,
    },
    planAdBenefits: await getDealerPlanAdBenefits({ userId }),
    hasActiveSubscription: true,
  };
};

const applyDealerPlanBenefitPayment = (advertisement, benefit) => {
  advertisement.packageType = "INDIVIDUAL";
  advertisement.bundleCode = "";
  advertisement.bundleNameSnapshot = "";
  advertisement.bundleItemsSnapshot = [];
  advertisement.paidDurationDaysSnapshot = advertisement.durationDays || 0;
  advertisement.freeAdditionalDaysSnapshot = 0;
  advertisement.originalPriceSnapshot = 0;
  advertisement.savingsSnapshot = 0;
  advertisement.launchOfferApplied = false;
  advertisement.price = 0;
  advertisement.vatRate = 0;
  advertisement.vatAmount = 0;
  advertisement.totalAmount = 0;
  advertisement.status = "PENDING";
  advertisement.paymentStatus = "PAID";
  advertisement.paymentMethod = "DEALER_PLAN";
  advertisement.walletAmountUsed = 0;
  advertisement.onlineAmountPaid = 0;
  advertisement.paymentReference = `DEALER_PLAN-${benefit.subscription.subId}`;
  advertisement.paymentIntent = null;
  advertisement.walletTransaction = null;
  advertisement.dealerSubscription = benefit.subscription._id;
  advertisement.planBenefitType = benefit.benefitType;
  advertisement.paidAt = new Date();
  advertisement.startsAt = null;
  advertisement.endsAt = null;
};

const generateAdvertisementId = async () => {
  const ADVERTISEMENT_COUNTER_KEY = "ADVERTISEMENT";
  const ADVERTISEMENT_ID_PREFIX = "ADV";
  const ADVERTISEMENT_ID_LENGTH = 6;
  const sequence = await getNextSequence(ADVERTISEMENT_COUNTER_KEY);

  return `${ADVERTISEMENT_ID_PREFIX}-${String(sequence).padStart(ADVERTISEMENT_ID_LENGTH, "0")}`;
};

const getBundleSlotName = ({ parent, item, slotIndex }) => {
  const baseName = parent.name?.trim() || parent.bundleNameSnapshot || "Promotion Bundle";
  return `${baseName} - ${item.categoryLabel || ADVERTISEMENT_CATEGORY_LABELS[item.category] || "Advertisement"} ${slotIndex}`;
};

const buildBundleSlotItems = (bundleItems = []) => {
  const slots = [];

  bundleItems.forEach((item) => {
    const itemObject = item?.toObject?.() || item?._doc || item || {};
    const quantity = Math.max(1, Number(itemObject.quantity || 1));

    for (let index = 1; index <= quantity; index += 1) {
      slots.push({
        category: itemObject.category,
        categoryLabel: itemObject.categoryLabel,
        quantity: itemObject.quantity,
        unitPrice: itemObject.unitPrice,
        lineTotal: itemObject.lineTotal,
        slotInCategory: index,
      });
    }
  });

  return slots;
};

const hasCompleteCreatives = (creatives = {}) =>
  ["desktop", "tablet", "mobile"].every((device) => creatives?.[device]?.url);

const isBundleSlotDraftComplete = (slot = {}) =>
  Boolean(
    slot.name?.trim() &&
      slot.details?.businessName &&
      slot.details?.businessCategoryCode &&
      slot.details?.countryIso &&
      slot.details?.callPhone &&
      slot.details?.whatsappPhone &&
      hasCompleteCreatives(slot.creatives),
  );

const normalizeBundleSlotDrafts = async ({
  payloadSlots = [],
  slotItems = [],
  accountCountryIso = "",
}) => {
  if (!slotItems.length) return [];

  const slotsByIndex = new Map(
    (payloadSlots || []).map((slot) => [Number(slot.slotIndex || 0), slot]),
  );

  return Promise.all(
    slotItems.map(async (item, index) => {
      const slotIndex = index + 1;
      const payloadSlot = slotsByIndex.get(slotIndex) || {};
      const details = await normalizeAdvertisementDetailsWithMaster(
        payloadSlot.details || {},
        { accountCountryIso },
      );
      const slot = {
        slotIndex,
        category: item.category,
        name: payloadSlot.name?.trim?.() || "",
        redirectTo: payloadSlot.redirectTo?.trim?.() || "",
        details,
        creatives: payloadSlot.creatives || {},
        isComplete: false,
      };

      slot.isComplete = Boolean(payloadSlot.isComplete) && isBundleSlotDraftComplete(slot);
      return slot;
    }),
  );
};

const mergeBundleSlotDrafts = async ({
  advertisement,
  payloadSlots = [],
  accountCountryIso = "",
}) => {
  const slotItems = buildBundleSlotItems(advertisement.bundleItemsSnapshot || []);
  const existingByIndex = new Map(
    (advertisement.bundleSlotDrafts || []).map((slot) => [
      Number(slot.slotIndex || 0),
      slot.toObject?.() || slot,
    ]),
  );
  const payloadByIndex = new Map(
    (payloadSlots || []).map((slot) => [Number(slot.slotIndex || 0), slot]),
  );

  const mergedSlots = slotItems.map((item, index) => {
    const slotIndex = index + 1;
    const existing = existingByIndex.get(slotIndex) || {};
    const payloadSlot = payloadByIndex.get(slotIndex);

    if (!payloadSlot) {
      return existing.slotIndex
        ? existing
        : {
            slotIndex,
            category: item.category,
            name: "",
            redirectTo: "",
            details: {},
            creatives: {},
            isComplete: false,
          };
    }

    return {
      slotIndex,
      category: item.category || slotDraftObject.category,
      name: payloadSlot.name?.trim?.() || "",
      redirectTo: payloadSlot.redirectTo?.trim?.() || "",
      details: payloadSlot.details || {},
      creatives: {
        desktop: payloadSlot.creatives?.desktop || existing.creatives?.desktop || null,
        tablet: payloadSlot.creatives?.tablet || existing.creatives?.tablet || null,
        mobile: payloadSlot.creatives?.mobile || existing.creatives?.mobile || null,
      },
      isComplete: Boolean(payloadSlot.isComplete),
    };
  });

  return normalizeBundleSlotDrafts({
    payloadSlots: mergedSlots,
    slotItems,
    accountCountryIso,
  });
};

export const ensureBundleAdvertisementSlotsService = async ({
  parentAdvertisement,
  session = null,
  submitFirstSlot = false,
}) => {
  if (
    !parentAdvertisement ||
    parentAdvertisement.packageType !== "BUNDLE" ||
    parentAdvertisement.bundleParentAdvertisement
  ) {
    return [];
  }

  const existingSlots = await Advertisement.find({
    bundleParentAdvertisement: parentAdvertisement._id,
    isDeleted: false,
  }).session(session);

  const slotItems = buildBundleSlotItems(parentAdvertisement.bundleItemsSnapshot || []);

  if (existingSlots.length >= slotItems.length) {
    return existingSlots;
  }

  const existingIndexes = new Set(
    existingSlots.map((slot) => Number(slot.bundleSlotIndex || 0)),
  );
  const slotsToCreate = [];

  for (let index = 0; index < slotItems.length; index += 1) {
    const slotIndex = index + 1;
    if (existingIndexes.has(slotIndex)) continue;

    const item = slotItems[index];
    const slotDraft = (parentAdvertisement.bundleSlotDrafts || []).find(
      (draft) => Number(draft.slotIndex || 0) === slotIndex,
    );
    const slotDraftObject = slotDraft?.toObject?.() || slotDraft || {};
    const isSubmittedSlot = Boolean(slotDraftObject.isComplete) || (submitFirstSlot && slotIndex === 1);
    const advertisementId = await generateAdvertisementId();

    slotsToCreate.push({
      advertisementId,
      name: isSubmittedSlot
        ? slotDraftObject.name ||
          parentAdvertisement.name ||
          getBundleSlotName({ parent: parentAdvertisement, item, slotIndex })
        : "",
      category: item.category || slotDraftObject.category,
      redirectTo: isSubmittedSlot
        ? slotDraftObject.redirectTo || parentAdvertisement.redirectTo || ""
        : "",
      durationDays: parentAdvertisement.paidDurationDaysSnapshot || parentAdvertisement.durationDays,
      packageType: "INDIVIDUAL",
      bundleCode: parentAdvertisement.bundleCode,
      bundleNameSnapshot: parentAdvertisement.bundleNameSnapshot,
      bundleItemsSnapshot: [],
      bundleParentAdvertisement: parentAdvertisement._id,
      bundleSlotIndex: slotIndex,
      bundleSlotTotal: slotItems.length,
      bundleSlotLabel: item.categoryLabel || ADVERTISEMENT_CATEGORY_LABELS[item.category] || "",
      paidDurationDaysSnapshot:
        parentAdvertisement.paidDurationDaysSnapshot || parentAdvertisement.durationDays || 0,
      freeAdditionalDaysSnapshot: 0,
      launchOfferApplied: false,
      originalPriceSnapshot: 0,
      savingsSnapshot: 0,
      price: 0,
      currency: parentAdvertisement.currency,
      taxName: parentAdvertisement.taxName,
      vatRate: 0,
      vatAmount: 0,
      totalAmount: 0,
      creatives: isSubmittedSlot ? slotDraftObject.creatives || parentAdvertisement.creatives : {},
      details: isSubmittedSlot ? slotDraftObject.details || parentAdvertisement.details : parentAdvertisement.details,
      status: isSubmittedSlot ? "PENDING" : "DRAFT",
      paymentStatus: "PAID",
      paymentMethod: parentAdvertisement.paymentMethod,
      walletAmountUsed: 0,
      onlineAmountPaid: 0,
      paymentReference: `BUNDLE:${parentAdvertisement.advertisementId}`,
      paymentIntent: parentAdvertisement.paymentIntent,
      walletTransaction: parentAdvertisement.walletTransaction,
      paidAt: parentAdvertisement.paidAt || new Date(),
      currentStep: isSubmittedSlot ? 6 : 2,
      startsAt: null,
      endsAt: null,
      createdByUser: parentAdvertisement.createdByUser,
    });
  }

  if (!slotsToCreate.length) {
    return existingSlots;
  }

  const createdSlots = await Advertisement.insertMany(slotsToCreate, { session });

  return [...existingSlots, ...createdSlots];
};

const getAdvertisementEndDate = ({ startsAt, durationDays }) => {
  const endsAt = new Date(startsAt);
  endsAt.setDate(endsAt.getDate() + durationDays);

  return endsAt;
};

const getAdvertisementEndDateForApproval = async (advertisement) => {
  const durationEndDate = getAdvertisementEndDate({
    startsAt: advertisement.startsAt,
    durationDays:
      Number(advertisement.paidDurationDaysSnapshot || advertisement.durationDays || 0) +
      Number(advertisement.freeAdditionalDaysSnapshot || 0),
  });

  if (advertisement.paymentMethod !== "DEALER_PLAN" || !advertisement.dealerSubscription) {
    return durationEndDate;
  }

  const dealerSubscription = await DealerSubscription.findById(
    advertisement.dealerSubscription,
  ).select("cycleEndDate endDate startDate cycleNumber durationDaysSnapshot launchOfferApplied launchOfferFreeMonthsSnapshot status");

  if (!dealerSubscription) {
    throw ApiError(400, "Dealer subscription is no longer available for this advertisement");
  }

  if (dealerSubscription.status !== "ACTIVE") {
    throw ApiError(400, "Dealer subscription is not active for this advertisement");
  }

  const cycleEndDate = getDealerSubscriptionCycleEndDate(dealerSubscription);

  if (!cycleEndDate && !dealerSubscription.endDate) {
    return durationEndDate;
  }

  if ((cycleEndDate || dealerSubscription.endDate) <= advertisement.startsAt) {
    throw ApiError(400, "Dealer subscription has expired for this advertisement");
  }

  return cycleEndDate || dealerSubscription.endDate;
};

const deleteCreativeFiles = async (creatives, devices = ["desktop", "tablet", "mobile"]) => {
  await Promise.all(
    devices.map(async (device) => {
      const key = creatives?.[device]?.key;

      if (!key) {
        return;
      }

      try {
        await deleteFile(key);
      } catch (error) {
        console.error("[advertisement.service.js: delete creative]", error);
      }
    }),
  );
};

const normalizePaymentMethod = (method) => {
  const normalized = String(method || "card").trim().toUpperCase();

  if (normalized === "BANK") {
    return "BANK_TRANSFER";
  }

  if (["CARD", "WALLET", "BANK_TRANSFER", "ADMIN"].includes(normalized)) {
    return normalized;
  }

  return "CARD";
};

const roundMoney = (value) => Number(Number(value || 0).toFixed(3));

const normalizePhoneNumber = (value = "", countryIso = "") => {
  const dialCode = getAdvertisementCountryDialCode(countryIso);
  const maxLength = getAdvertisementCountryPhoneLength(countryIso) || 15;
  const rawValue = String(value || "").trim();
  const rawDigits = rawValue.replace(/\D/g, "");
  const dialDigits = dialCode.replace(/\D/g, "");
  const localDigits = dialDigits && rawDigits.startsWith(dialDigits)
    ? rawDigits.slice(dialDigits.length)
    : rawDigits;
  const trimmedLocalDigits = localDigits.slice(0, maxLength);

  if (!trimmedLocalDigits) return "";
  return dialCode ? `${dialCode} ${trimmedLocalDigits}` : trimmedLocalDigits;
};

const normalizeAdvertisementDetails = (details = {}, options = {}) => {
  const businessCategoryCode = String(details.businessCategoryCode || "").trim();
  const countryIso = String(
    options.accountCountryIso || details.countryIso || "",
  ).trim().toUpperCase();
  const callPhone = normalizePhoneNumber(details.callPhone, countryIso);
  const whatsappPhone = normalizePhoneNumber(details.whatsappPhone, countryIso);
  const legacyPhones = Array.isArray(details.phones)
    ? details.phones.map((phone) => String(phone || "").trim()).filter(Boolean)
    : [];

  return {
    businessName: String(details.businessName || "").trim(),
    businessCategoryCode,
    businessCategoryLabelSnapshot:
      String(details.businessCategoryLabelSnapshot || "").trim() ||
      getAdvertisementBusinessCategoryLabel(businessCategoryCode),
    countryIso,
    countryNameSnapshot:
      getAdvertisementCountryName(countryIso) ||
      String(details.countryNameSnapshot || "").trim(),
    callPhone,
    whatsappPhone,
    tagline: String(details.tagline || "").trim(),
    phones: legacyPhones,
    website: String(details.website || "").trim(),
    email: String(details.email || "").trim(),
  };
};

const normalizeAdvertisementDetailsWithMaster = async (details = {}, options = {}) => {
  const normalizedDetails = normalizeAdvertisementDetails(details, options);
  const businessCategoryCode = normalizedDetails.businessCategoryCode;

  if (!businessCategoryCode) {
    return normalizedDetails;
  }

  const businessCategories = await getDealerProfileMasterOptionsService({
    key: "businessCategory",
    isActive: true,
  });
  const businessCategory = businessCategories.find(
    (option) => String(option.value) === businessCategoryCode,
  );

  if (!businessCategory) {
    throw ApiError(400, "Invalid business category");
  }

  return {
    ...normalizedDetails,
    businessCategoryLabelSnapshot:
      businessCategory.label ||
      getAdvertisementBusinessCategoryLabel(businessCategoryCode) ||
      normalizedDetails.businessCategoryLabelSnapshot,
  };
};

const validateAdvertisementPhone = (value, countryIso, label) => {
  const dialCode = getAdvertisementCountryDialCode(countryIso);
  const expectedLength = getAdvertisementCountryPhoneLength(countryIso);
  const normalized = normalizePhoneNumber(value, countryIso);

  if (!normalized) {
    throw ApiError(400, `${label} is required`);
  }

  if (!dialCode || !expectedLength) {
    throw ApiError(400, "Business country is required");
  }

  const match = normalized.match(/^(\+\d{1,4})\s+(\d+)$/);

  if (!match || match[1] !== dialCode) {
    throw ApiError(400, `${label} must use ${dialCode}`);
  }

  if (match[2].length !== expectedLength) {
    throw ApiError(400, `${label} must be ${expectedLength} digits for ${dialCode}`);
  }

  return normalized;
};

const getAdvertisementAccountCountryIso = async (userId) => {
  if (!userId) return "";
  const user = await User.findById(userId).select("countryIso");
  return user?.countryIso || "";
};

const applyAdvertisementPayload = (advertisement, payload, options = {}) => {
  if (payload.name !== undefined) {
    advertisement.name = payload.name?.trim?.() || "";
  }

  if (payload.category !== undefined) {
    advertisement.category = payload.category || null;
  }

  if (payload.packageType !== undefined) {
    advertisement.packageType = payload.packageType === "BUNDLE" ? "BUNDLE" : "INDIVIDUAL";
  }

  if (payload.bundleCode !== undefined) {
    advertisement.bundleCode = payload.bundleCode || "";
  }

  if (payload.redirectTo !== undefined) {
    advertisement.redirectTo = payload.redirectTo?.trim?.() || "";
  }

  if (payload.durationDays !== undefined) {
    advertisement.durationDays = payload.durationDays || null;
  }

  if (payload.currentStep !== undefined) {
    advertisement.currentStep = payload.currentStep;
  }

  if (
    payload.advertisementSource &&
    Object.values(ADVERTISEMENT_SOURCES).includes(payload.advertisementSource)
  ) {
    advertisement.advertisementSource = payload.advertisementSource;
  }

  if (payload.details !== undefined) {
    advertisement.details = normalizeAdvertisementDetails(payload.details, options);
  }

  if (payload.creatives) {
    advertisement.creatives = {
      desktop: payload.creatives.desktop || advertisement.creatives?.desktop || null,
      tablet: payload.creatives.tablet || advertisement.creatives?.tablet || null,
      mobile: payload.creatives.mobile || advertisement.creatives?.mobile || null,
    };
  }
};

const getAdvertisementSellerType = (advertisement = {}) => {
  if (
    advertisement.advertisementSource === ADVERTISEMENT_SOURCES.DEALER_DASHBOARD ||
    advertisement.paymentMethod === "DEALER_PLAN" ||
    advertisement.dealerSubscription
  ) {
    return "dealer";
  }

  return "individual";
};

const attachAdvertisementSourceMeta = (advertisement = {}) => {
  const sellerType = getAdvertisementSellerType(advertisement);

  return {
    ...advertisement,
    sellerType,
    sourceLabel: sellerType === "dealer" ? "Dealer" : "Individual",
  };
};

const lockBundleSlotPayload = (advertisement, payload = {}) => {
  if (!advertisement.bundleParentAdvertisement) return payload;

  return {
    ...payload,
    packageType: "INDIVIDUAL",
    bundleCode: advertisement.bundleCode,
    category: advertisement.category,
    durationDays: advertisement.durationDays,
    useDealerPlanBenefit: false,
  };
};

const validateAdvertisementReadyForSubmission = (advertisement, options = {}) => {
  if (advertisement.packageType === "BUNDLE") {
    if (!advertisement.bundleCode) {
      throw ApiError(400, "Advertisement bundle is required");
    }
    if (!advertisement.name?.trim()) {
      throw ApiError(400, "Advertisement name is required");
    }
    return;
  } else if (!advertisement.category) {
    throw ApiError(400, "Advertisement placement is required");
  }

  if (!advertisement.name?.trim()) {
    throw ApiError(400, "Advertisement name is required");
  }

  const details = normalizeAdvertisementDetails(advertisement.details, options);

  if (!details.businessName) {
    throw ApiError(400, "Business name is required");
  }

  if (!details.businessCategoryCode || !details.businessCategoryLabelSnapshot) {
    throw ApiError(400, "Business category is required");
  }

  if (
    !details.countryIso ||
    !ADVERTISEMENT_GCC_COUNTRY_ISOS.includes(details.countryIso) ||
    !details.countryNameSnapshot
  ) {
    throw ApiError(400, "Business country is required");
  }

  details.callPhone = validateAdvertisementPhone(
    details.callPhone,
    details.countryIso,
    "Call phone number",
  );
  details.whatsappPhone = validateAdvertisementPhone(
    details.whatsappPhone,
    details.countryIso,
    "WhatsApp number",
  );

  if (advertisement.packageType !== "BUNDLE" && !advertisement.durationDays) {
    throw ApiError(400, "Advertisement duration is required");
  }

  const missingDevice = ["desktop", "tablet", "mobile"].find(
    (device) => !advertisement.creatives?.[device]?.url,
  );

  if (missingDevice) {
    throw ApiError(400, `${missingDevice} creative image is required`);
  }

  advertisement.details = details;
};

const resetAdvertisementReviewForResubmission = (advertisement) => {
  advertisement.reviewedAt = null;
  advertisement.reviewedByAdmin = null;
};

const cloneAdvertisementCreatives = async (sourceCreatives = {}, overrides = {}) => {
  const creatives = {};

  for (const device of ["desktop", "tablet", "mobile"]) {
    if (overrides[device]) {
      creatives[device] = overrides[device];
      continue;
    }

    if (sourceCreatives?.[device]?.key) {
      creatives[device] = await copyStoredFile({
        source: sourceCreatives[device],
        folder: `advertisements/${device}`,
      });
    }
  }

  return creatives;
};

export const createAdvertisementService = async (payload) => {
  const isAdminDirectCreated = Boolean(payload.createdByAdmin && !payload.createdByUser);
  const isFilledByAdmin = Boolean(payload.createdByAdmin && payload.createdByUser);
  const isAdminCreated = isAdminDirectCreated || isFilledByAdmin;
  const accountCountryIso = isAdminDirectCreated
    ? payload.details?.countryIso || ""
    : await getAdvertisementAccountCountryIso(payload.createdByUser);
  payload.details = await normalizeAdvertisementDetailsWithMaster(payload.details, {
    accountCountryIso,
  });
  const dealerPlanBenefit =
    !isAdminDirectCreated && payload.createdByUser && payload.packageType !== "BUNDLE"
      ? await getAvailableDealerPlanBenefit({
          userId: payload.createdByUser,
          category: payload.category,
        })
      : null;

  if (payload.useDealerPlanBenefit && !dealerPlanBenefit) {
    throw ApiError(400, "No included dealer plan advertisement slot is available for this category");
  }

  const packageSnapshot = await resolveAdvertisementPackageForPayload({
    payload,
    userId: payload.createdByUser,
    isAdminCreated,
    dealerPlanBenefit,
  });
  const bundleSlotDrafts = packageSnapshot.packageType === "BUNDLE"
    ? await normalizeBundleSlotDrafts({
        payloadSlots: payload.bundleSlots,
        slotItems: buildBundleSlotItems(packageSnapshot.bundleItemsSnapshot || []),
        accountCountryIso,
      })
    : [];

  if (!isAdminDirectCreated) {
    validateAdvertisementReadyForSubmission({
      ...payload,
      packageType: packageSnapshot.packageType,
      category: packageSnapshot.category,
      durationDays: packageSnapshot.durationDays,
      bundleCode: packageSnapshot.bundleCode,
      details: payload.details,
      creatives: payload.creatives,
    }, { accountCountryIso });
  }

  const priceSnapshot = packageSnapshot.priceSnapshot;
  const price = priceSnapshot.price;
  const totals = isAdminCreated || dealerPlanBenefit
    ? {
        vatRate: 0,
        vatAmount: 0,
        totalAmount: 0,
      }
    : calculateAdvertisementTotals(price, priceSnapshot);
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const advertisementId = await generateAdvertisementId();
    const startsAt = isAdminCreated ? new Date() : null;
    const [advertisement] = await Advertisement.create(
      [
        {
          advertisementId,
          name: payload.name.trim(),
          advertisementSource:
            payload.advertisementSource ||
            (isAdminDirectCreated
              ? ADVERTISEMENT_SOURCES.ADMIN
              : ADVERTISEMENT_SOURCES.USER_INDIVIDUAL),
          category: packageSnapshot.category,
          redirectTo: payload.redirectTo?.trim?.() || "",
          durationDays: packageSnapshot.durationDays,
          packageType: packageSnapshot.packageType,
          bundleCode: packageSnapshot.bundleCode,
          bundleNameSnapshot: packageSnapshot.bundleNameSnapshot,
          bundleItemsSnapshot: packageSnapshot.bundleItemsSnapshot,
          bundleSlotDrafts,
          paidDurationDaysSnapshot: packageSnapshot.paidDurationDaysSnapshot,
          freeAdditionalDaysSnapshot: packageSnapshot.freeAdditionalDaysSnapshot,
          originalPriceSnapshot: packageSnapshot.originalPriceSnapshot,
          savingsSnapshot: packageSnapshot.savingsSnapshot,
          launchOfferApplied: packageSnapshot.launchOfferApplied,
          price,
          currency: priceSnapshot.currency || "BHD",
          ...totals,
          creatives: payload.creatives,
          details: payload.details,
          status: isAdminCreated ? "ACTIVE" : dealerPlanBenefit ? "PENDING" : "DRAFT",
          paymentStatus: isAdminCreated || dealerPlanBenefit ? "PAID" : "PENDING",
          paymentMethod: isAdminDirectCreated
            ? "ADMIN"
            : dealerPlanBenefit
              ? "DEALER_PLAN"
              : isFilledByAdmin
                ? "ADMIN"
                : normalizePaymentMethod(payload.paymentMethod),
          paidAt: isAdminCreated || dealerPlanBenefit ? new Date() : null,
          paymentReference: isAdminDirectCreated
            ? "ADMIN_CREATED"
            : dealerPlanBenefit
              ? `DEALER_PLAN-${dealerPlanBenefit.subscription.subId}`
              : isFilledByAdmin
                ? "ADMIN_CREATED"
                : "",
          dealerSubscription: dealerPlanBenefit?.subscription._id || null,
          planBenefitType: dealerPlanBenefit?.benefitType || "NONE",
          reviewedAt: isAdminCreated ? new Date() : null,
          reviewedByAdmin: isAdminCreated ? payload.createdByAdmin : null,
          reviewHistory: isAdminCreated
            ? [
                {
                  status: "APPROVED",
                  reviewedAt: new Date(),
                  reviewedByAdmin: payload.createdByAdmin,
                },
              ]
            : [],
          startsAt,
          endsAt: isAdminCreated
            ? getAdvertisementEndDate({
                startsAt,
                durationDays: packageSnapshot.durationDays,
              })
            : null,
          createdByAdmin: payload.createdByAdmin,
          createdByUser: payload.createdByUser,
          filledByAdmin: {
            isFilled: isFilledByAdmin,
            admin: isFilledByAdmin ? payload.createdByAdmin : null,
            filledAt: isFilledByAdmin ? new Date() : null,
          },
        },
      ],
      { session },
    );

    await advertisement.save({ session });
    await session.commitTransaction();

    return attachCategoryLabel(advertisement.toObject());
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const saveAdvertisementDraftService = async ({
  advertisementId = null,
  userId,
  payload,
}) => {
  let advertisement;
  let oldCreatives = null;
  let replacedDevices = [];
  const accountCountryIso = await getAdvertisementAccountCountryIso(userId);

  if (advertisementId) {
    advertisement = await Advertisement.findOne({
      _id: advertisementId,
      createdByUser: userId,
      status: { $in: ["DRAFT", "REJECTED"] },
      isDeleted: false,
    });

    if (!advertisement) {
      throw ApiError(404, "Advertisement draft not found");
    }

    oldCreatives = advertisement.creatives?.toObject?.() || advertisement.creatives;
    replacedDevices = Object.keys(payload.creatives || {});
    payload = lockBundleSlotPayload(advertisement, payload);
    if (payload.details !== undefined) {
      payload.details = await normalizeAdvertisementDetailsWithMaster(payload.details, {
        accountCountryIso,
      });
    }
    applyAdvertisementPayload(advertisement, payload, { accountCountryIso });
  } else {
    advertisement = new Advertisement({
      advertisementId: await generateAdvertisementId(),
      status: "DRAFT",
      paymentStatus: "PENDING",
      paidAt: null,
      price: 0,
      vatRate: 0,
      vatAmount: 0,
      totalAmount: 0,
      createdByUser: userId,
    });

    if (payload.details !== undefined) {
      payload.details = await normalizeAdvertisementDetailsWithMaster(payload.details, {
        accountCountryIso,
      });
    }
    applyAdvertisementPayload(advertisement, payload, { accountCountryIso });
  }

  if (advertisement.packageType === "BUNDLE" && advertisement.bundleCode) {
    const packageSnapshot = await resolveAdvertisementPackageForPayload({
      payload: {
        packageType: advertisement.packageType,
        bundleCode: advertisement.bundleCode,
        category: advertisement.category,
        durationDays: advertisement.durationDays,
      },
      userId,
    });

    advertisement.category = packageSnapshot.category;
    advertisement.durationDays = packageSnapshot.durationDays;
    advertisement.paidDurationDaysSnapshot = packageSnapshot.paidDurationDaysSnapshot;
    advertisement.bundleNameSnapshot = packageSnapshot.bundleNameSnapshot;
    advertisement.bundleItemsSnapshot = packageSnapshot.bundleItemsSnapshot;
    advertisement.bundleSlotDrafts = await mergeBundleSlotDrafts({
      advertisement,
      payloadSlots: payload.bundleSlots,
      accountCountryIso,
    });
  }

  await advertisement.save();

  if (oldCreatives && replacedDevices.length) {
    await deleteCreativeFiles(oldCreatives, replacedDevices);
  }

  return attachCategoryLabel(advertisement.toObject());
};

export const deleteDealerAdvertisementDraftService = async ({
  advertisementId,
  userId,
}) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    createdByUser: userId,
    status: "DRAFT",
    isDeleted: false,
  });

  if (!advertisement) {
    throw ApiError(404, "Advertisement draft not found");
  }

  if (advertisement.bundleParentAdvertisement && advertisement.paymentStatus === "PAID") {
    throw ApiError(400, "Paid bundle slot drafts cannot be deleted");
  }

  const oldCreatives = advertisement.creatives?.toObject?.() || advertisement.creatives;

  advertisement.isDeleted = true;
  advertisement.status = "INACTIVE";

  await advertisement.save();
  await deleteCreativeFiles(oldCreatives);

  return { id: advertisementId };
};

export const submitAdvertisementDraftService = async ({
  advertisementId,
  userId,
  payload,
}) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const advertisement = await Advertisement.findOne({
      _id: advertisementId,
      createdByUser: userId,
      status: { $in: ["DRAFT", "REJECTED"] },
      isDeleted: false,
    }).session(session);

    if (!advertisement) {
      throw ApiError(404, "Advertisement draft not found");
    }

    const oldCreatives = advertisement.creatives?.toObject?.() || advertisement.creatives;
    const replacedDevices = Object.keys(payload.creatives || {});

    const accountCountryIso = await getAdvertisementAccountCountryIso(userId);

    payload = lockBundleSlotPayload(advertisement, payload);
    if (payload.details !== undefined) {
      payload.details = await normalizeAdvertisementDetailsWithMaster(payload.details, {
        accountCountryIso,
      });
    }
    applyAdvertisementPayload(advertisement, payload, { accountCountryIso });
    validateAdvertisementReadyForSubmission(advertisement, { accountCountryIso });

    if (advertisement.bundleParentAdvertisement) {
      advertisement.status = "PENDING";
      advertisement.paymentStatus = "PAID";
      advertisement.paymentMethod = advertisement.paymentMethod || "CARD";
      advertisement.paidAt = advertisement.paidAt || new Date();
      advertisement.currentStep = 6;
      resetAdvertisementReviewForResubmission(advertisement);
      advertisement.price = 0;
      advertisement.vatRate = 0;
      advertisement.vatAmount = 0;
      advertisement.totalAmount = 0;
      advertisement.walletAmountUsed = 0;
      advertisement.onlineAmountPaid = 0;
      advertisement.startsAt = null;
      advertisement.endsAt = null;

      await advertisement.save({ session });
      await session.commitTransaction();

      if (replacedDevices.length) {
        await deleteCreativeFiles(oldCreatives, replacedDevices);
      }

      return attachCategoryLabel(advertisement.toObject());
    }

    const dealerPlanBenefit = await getAvailableDealerPlanBenefit({
      userId,
      category: advertisement.category,
      session,
      excludeAdvertisementId: advertisement._id,
    });
    const usableDealerPlanBenefit =
      advertisement.packageType === "BUNDLE" ? null : dealerPlanBenefit;

    if (payload.useDealerPlanBenefit && !usableDealerPlanBenefit) {
      throw ApiError(400, "No included dealer plan advertisement slot is available for this category");
    }

    if (usableDealerPlanBenefit) {
      applyDealerPlanBenefitPayment(advertisement, usableDealerPlanBenefit);
      resetAdvertisementReviewForResubmission(advertisement);
    } else {
      const packageSnapshot = await resolveAdvertisementPackageForPayload({
        payload: {
          packageType: advertisement.packageType,
          bundleCode: advertisement.bundleCode,
          category: advertisement.category,
          durationDays: advertisement.durationDays,
        },
        userId,
      });
      const priceSnapshot = packageSnapshot.priceSnapshot;
      advertisement.packageType = packageSnapshot.packageType;
      advertisement.category = packageSnapshot.category;
      advertisement.durationDays = packageSnapshot.durationDays;
      advertisement.bundleCode = packageSnapshot.bundleCode;
      advertisement.bundleNameSnapshot = packageSnapshot.bundleNameSnapshot;
      advertisement.bundleItemsSnapshot = packageSnapshot.bundleItemsSnapshot;
      advertisement.bundleSlotDrafts = await mergeBundleSlotDrafts({
        advertisement,
        payloadSlots: payload.bundleSlots,
        accountCountryIso,
      });
      advertisement.paidDurationDaysSnapshot = packageSnapshot.paidDurationDaysSnapshot;
      advertisement.freeAdditionalDaysSnapshot = packageSnapshot.freeAdditionalDaysSnapshot;
      advertisement.originalPriceSnapshot = packageSnapshot.originalPriceSnapshot;
      advertisement.savingsSnapshot = packageSnapshot.savingsSnapshot;
      advertisement.launchOfferApplied = packageSnapshot.launchOfferApplied;
      advertisement.price = priceSnapshot.price;
      advertisement.currency = priceSnapshot.currency || "BHD";
      Object.assign(advertisement, calculateAdvertisementTotals(advertisement.price, priceSnapshot));
      advertisement.status = "DRAFT";
      advertisement.paymentStatus = "PENDING";
      advertisement.paymentMethod = normalizePaymentMethod(payload.paymentMethod);
      advertisement.walletAmountUsed = 0;
      advertisement.onlineAmountPaid = advertisement.totalAmount;
      advertisement.paymentReference = "";
      advertisement.paymentIntent = null;
      advertisement.walletTransaction = null;
      advertisement.dealerSubscription = null;
      advertisement.planBenefitType = "NONE";
      advertisement.paidAt = null;
      advertisement.startsAt = null;
      advertisement.endsAt = null;
      resetAdvertisementReviewForResubmission(advertisement);
    }

    advertisement.currentStep = 6;

    await advertisement.save({ session });
    await session.commitTransaction();

    if (replacedDevices.length) {
      await deleteCreativeFiles(oldCreatives, replacedDevices);
    }

    return attachCategoryLabel(advertisement.toObject());
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const getAdvertisementsService = async (query) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 10);
  const skip = (page - 1) * limit;
  const countryIso = String(query.countryIso || query.country || "").trim().toUpperCase();

  const filter = {
    isDeleted: false,
    status: { $ne: "DRAFT" },
    category: { $in: ACTIVE_ADVERTISEMENT_CATEGORIES },
  };

  if (query.search) {
    const searchRegex = {
      $regex: escapeRegex(query.search),
      $options: "i",
    };

    filter.$or = [
      { name: searchRegex },
      { advertisementId: searchRegex },
    ];
  }

  if (query.createdByUser) {
    filter.createdByUser = query.createdByUser;
  }

  if (query.category && ACTIVE_ADVERTISEMENT_CATEGORIES.includes(query.category)) {
    filter.category = query.category;
  }

  if (query.status && query.status !== "DRAFT") {
    filter.status = query.status;
  }

  const preFacetStages = [
    { $match: filter },
    {
      $lookup: {
        from: User.collection.name,
        localField: "createdByUser",
        foreignField: "_id",
        as: "createdByUser",
        pipeline: [
          {
            $project: {
              fullName: 1,
              name: 1,
              email: 1,
              accountType: 1,
              countryIso: 1,
              countryCode: 1,
            },
          },
        ],
      },
    },
    {
      $lookup: {
        from: Admin.collection.name,
        localField: "createdByAdmin",
        foreignField: "_id",
        as: "createdByAdmin",
        pipeline: [{ $project: { name: 1, email: 1, role: 1 } }],
      },
    },
    { $unwind: { path: "$createdByUser", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$createdByAdmin", preserveNullAndEmptyArrays: true } },
  ];

  if (countryIso) {
    preFacetStages.push({
      $match: {
        $or: [
          { "details.countryIso": countryIso },
          {
            $and: [
              {
                $or: [
                  { "details.countryIso": { $exists: false } },
                  { "details.countryIso": null },
                  { "details.countryIso": "" },
                ],
              },
              { "createdByUser.countryIso": countryIso },
            ],
          },
        ],
      },
    });
  }

  const [result = {}] = await Advertisement.aggregate([
    ...preFacetStages,
    {
      $facet: {
        items: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              advertisementId: 1,
              name: 1,
              category: 1,
              durationDays: 1,
              packageType: 1,
              bundleCode: 1,
              bundleNameSnapshot: 1,
              bundleParentAdvertisement: 1,
              bundleSlotIndex: 1,
              bundleSlotTotal: 1,
              bundleSlotLabel: 1,
              paidDurationDaysSnapshot: 1,
              freeAdditionalDaysSnapshot: 1,
              originalPriceSnapshot: 1,
              savingsSnapshot: 1,
              launchOfferApplied: 1,
              price: 1,
              currency: 1,
              taxName: 1,
              vatRate: 1,
              vatAmount: 1,
              totalAmount: 1,
              status: 1,
              paymentStatus: 1,
              paymentMethod: 1,
              rejectionReason: 1,
              rejectionRemark: 1,
              reviewHistory: 1,
              createdAt: 1,
              createdByUser: 1,
              createdByAdmin: 1,
              filledByAdmin: 1,
              viewCount: 1,
              clickCount: 1,
              callClickCount: 1,
              whatsappClickCount: 1,
              redirectClickCount: 1,
              details: {
                businessName: "$details.businessName",
                businessCategoryCode: "$details.businessCategoryCode",
                businessCategoryLabelSnapshot: "$details.businessCategoryLabelSnapshot",
                countryIso: "$details.countryIso",
                countryNameSnapshot: "$details.countryNameSnapshot",
                callPhone: "$details.callPhone",
                whatsappPhone: "$details.whatsappPhone",
              },
            },
          },
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);
  const items = result.items || [];
  const totalItems = result.metadata?.[0]?.totalItems || 0;

  return createPaginationResponse({
    items: items.map(attachCategoryLabel),
    page,
    limit,
    totalItems,
  });
};

export const getPublicAdvertisementsService = async (query = {}, language = "en") => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 10);
  const skip = (page - 1) * limit;
  const now = new Date();
  const countryIso = String(query.countryIso || query.country || "").trim().toUpperCase();

  const filter = {
    isDeleted: false,
    status: "ACTIVE",
    category: { $in: ACTIVE_ADVERTISEMENT_CATEGORIES },
    $and: [
      {
        $or: [
          { startsAt: null },
          { startsAt: { $lte: now } },
        ],
      },
      {
        $or: [
          { endsAt: null },
          { endsAt: { $gte: now } },
        ],
      },
    ],
  };

  const categoryValues = parseCsv(query.category);
  if (categoryValues.length === 1) {
    filter.category = ACTIVE_ADVERTISEMENT_CATEGORIES.includes(categoryValues[0])
      ? categoryValues[0]
      : { $in: [] };
  } else if (categoryValues.length > 1) {
    filter.category = {
      $in: categoryValues.filter((category) =>
        ACTIVE_ADVERTISEMENT_CATEGORIES.includes(category),
      ),
    };
  }

  if (query.createdByUser && mongoose.Types.ObjectId.isValid(query.createdByUser)) {
    filter.createdByUser = new mongoose.Types.ObjectId(query.createdByUser);
  }

  const businessCategoryValues = parseCsv(query.businessCategoryCode);
  if (businessCategoryValues.length === 1) {
    filter["details.businessCategoryCode"] = businessCategoryValues[0];
  } else if (businessCategoryValues.length > 1) {
    filter["details.businessCategoryCode"] = { $in: businessCategoryValues };
  }

  if (query.search) {
    const searchRegex = {
      $regex: escapeRegex(String(query.search).trim()),
      $options: "i",
    };

    filter.$or = [
      { name: searchRegex },
      { advertisementId: searchRegex },
      { "details.businessName": searchRegex },
      { "details.businessCategoryLabelSnapshot": searchRegex },
      { "details.tagline": searchRegex },
      { "details.countryNameSnapshot": searchRegex },
    ];
  }

  const itemStages = query.random
    ? [{ $sample: { size: limit } }]
    : [{ $sort: { createdAt: -1, _id: -1 } }, { $skip: skip }, { $limit: limit }];
  const countryMatchStages = countryIso
    ? [
        {
          $lookup: {
            from: User.collection.name,
            localField: "createdByUser",
            foreignField: "_id",
            as: "createdByUserCountry",
            pipeline: [{ $project: { countryIso: 1 } }],
          },
        },
        { $unwind: { path: "$createdByUserCountry", preserveNullAndEmptyArrays: true } },
        {
          $match: {
            $or: [
              { "details.countryIso": countryIso },
              {
                $and: [
                  {
                    $or: [
                      { "details.countryIso": { $exists: false } },
                      { "details.countryIso": null },
                      { "details.countryIso": "" },
                    ],
                  },
                  { "createdByUserCountry.countryIso": countryIso },
                ],
              },
            ],
          },
        },
        { $project: { createdByUserCountry: 0 } },
      ]
    : [];

  const [result = {}] = await Advertisement.aggregate([
    { $match: filter },
    ...countryMatchStages,
    {
      $facet: {
        metadata: [{ $count: "total" }],
        items: itemStages,
      },
    },
  ]);
  const items = result.items || [];
  const totalItems = result.metadata?.[0]?.total || 0;
  await translateDocuments({
    documents: items,
    model: Advertisement,
    language,
    paths: ADVERTISEMENT_TRANSLATION_PATHS,
  });
  const itemsWithDealerPlanBadges = await attachDealerPlanBadges(items);

  return createPaginationResponse({
    items: itemsWithDealerPlanBadges.map((item) => attachCategoryLabel(item, language)),
    page,
    limit,
    totalItems,
  });
};

export const renewAdvertisementService = async ({
  advertisementId,
  userId,
  payload,
}) => {
  const sourceAdvertisement = await Advertisement.findOne({
    _id: advertisementId,
    createdByUser: userId,
    status: "EXPIRED",
    isDeleted: false,
  });

  if (!sourceAdvertisement) {
    throw ApiError(404, "Expired advertisement not found");
  }

  let creatives = {};

  try {
    creatives = await cloneAdvertisementCreatives(
      sourceAdvertisement.creatives?.toObject?.() || sourceAdvertisement.creatives,
      payload.creatives || {},
    );

    return await createAdvertisementService({
      packageType: payload.packageType || sourceAdvertisement.packageType,
      bundleCode: payload.bundleCode ?? sourceAdvertisement.bundleCode,
      category: payload.category || sourceAdvertisement.category,
      durationDays: payload.durationDays || sourceAdvertisement.durationDays,
      name: payload.name ?? sourceAdvertisement.name,
      redirectTo: payload.redirectTo ?? sourceAdvertisement.redirectTo,
      details: payload.details ?? sourceAdvertisement.details,
      paymentMethod: payload.paymentMethod,
      useWalletBalance: payload.useWalletBalance,
      creatives,
      createdByUser: userId,
    });
  } catch (error) {
    await deleteCreativeFiles(creatives);
    throw error;
  }
};

export const getUserAdvertisementsService = async ({
  userId,
  query = {},
  language = "en",
}) => {
  const page = Number(query.page || 1);
  const limit = Number(query.limit || 20);
  const skip = (page - 1) * limit;

  const filter = {
    createdByUser: new mongoose.Types.ObjectId(userId),
    isDeleted: false,
    category: { $in: ACTIVE_ADVERTISEMENT_CATEGORIES },
    $nor: [
      {
        packageType: "BUNDLE",
        paymentStatus: "PAID",
        bundleParentAdvertisement: null,
      },
    ],
  };

  if (query.status) {
    filter.status = query.status;
  }

  if (query.category && ACTIVE_ADVERTISEMENT_CATEGORIES.includes(query.category)) {
    filter.category = query.category;
  }

  if (query.search) {
    const searchRegex = {
      $regex: escapeRegex(query.search),
      $options: "i",
    };

    filter.$or = [
      { name: searchRegex },
      { advertisementId: searchRegex },
    ];
  }

  const [result = {}] = await Advertisement.aggregate([
    { $match: filter },
    {
      $facet: {
        items: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              advertisementId: 1,
              name: 1,
              category: 1,
              redirectTo: 1,
              creatives: 1,
              durationDays: 1,
              packageType: 1,
              bundleCode: 1,
              bundleNameSnapshot: 1,
              bundleItemsSnapshot: 1,
              bundleSlotDrafts: 1,
              bundleParentAdvertisement: 1,
              bundleSlotIndex: 1,
              bundleSlotTotal: 1,
              bundleSlotLabel: 1,
              paidDurationDaysSnapshot: 1,
              freeAdditionalDaysSnapshot: 1,
              originalPriceSnapshot: 1,
              savingsSnapshot: 1,
              launchOfferApplied: 1,
              price: 1,
              currency: 1,
              taxName: 1,
              vatRate: 1,
              vatAmount: 1,
              totalAmount: 1,
              status: 1,
              paymentStatus: 1,
              paymentMethod: 1,
              advertisementSource: 1,
              dealerSubscription: 1,
              currentStep: 1,
              startsAt: 1,
              endsAt: 1,
              viewCount: 1,
              clickCount: 1,
              callClickCount: 1,
              whatsappClickCount: 1,
              redirectClickCount: 1,
              rejectionReason: 1,
              rejectionRemark: 1,
              details: {
                businessName: "$details.businessName",
                businessCategoryCode: "$details.businessCategoryCode",
                businessCategoryLabelSnapshot: "$details.businessCategoryLabelSnapshot",
                countryIso: "$details.countryIso",
                countryNameSnapshot: "$details.countryNameSnapshot",
                callPhone: "$details.callPhone",
                whatsappPhone: "$details.whatsappPhone",
                tagline: "$details.tagline",
                phones: "$details.phones",
                website: "$details.website",
                email: "$details.email",
              },
              filledByAdmin: 1,
              translations: 1,
              createdAt: 1,
              updatedAt: 1,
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
    model: Advertisement,
    language,
    paths: ADVERTISEMENT_TRANSLATION_PATHS,
  });

  return createPaginationResponse({
    items: items.map((item) =>
      attachAdvertisementSourceMeta(attachCategoryLabel(item, language)),
    ),
    page,
    limit,
    totalItems,
  });
};

export const getUserAdvertisementByIdService = async ({
  advertisementId,
  userId,
  language = "en",
}) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    createdByUser: userId,
    isDeleted: false,
  })
    .populate("paymentIntent", "publicId")
    .lean();

  if (!advertisement) {
    throw ApiError(404, "Advertisement not found");
  }

  await translateDocuments({
    documents: [advertisement],
    model: Advertisement,
    language,
    paths: ADVERTISEMENT_TRANSLATION_PATHS,
  });

  return attachCategoryLabel(advertisement, language);
};

export const getDealerAdvertisementSummaryService = async ({ userId }) => {
  const [result, planAdBenefits] = await Promise.all([
    getUserAdvertisementsService({
      userId,
      query: { page: 1, limit: 100 },
    }),
    getDealerPlanAdBenefits({ userId }),
  ]);
  const ads = result.items || [];

  return {
    stats: {
      activeCampaigns: ads.filter((ad) => ad.status === "ACTIVE").length,
      pendingCampaigns: ads.filter((ad) => ad.status === "PENDING").length,
      draftCampaigns: ads.filter((ad) => ad.status === "DRAFT").length,
      totalViews: ads.reduce((sum, ad) => sum + Number(ad.viewCount || 0), 0),
      totalClicks: ads.reduce((sum, ad) => sum + Number(ad.clickCount || 0), 0),
      totalCallClicks: ads.reduce((sum, ad) => sum + Number(ad.callClickCount || 0), 0),
      totalWhatsappClicks: ads.reduce((sum, ad) => sum + Number(ad.whatsappClickCount || 0), 0),
      totalRedirectClicks: ads.reduce((sum, ad) => sum + Number(ad.redirectClickCount || 0), 0),
      totalSpent: ads
        .filter((ad) => ad.status !== "DRAFT")
        .reduce((sum, ad) => sum + Number(ad.totalAmount || ad.price || 0), 0),
    },
    ads,
    planAdBenefits,
    pagination: result.pagination,
  };
};

export const endUserAdvertisementService = async ({
  advertisementId,
  userId,
}) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    createdByUser: userId,
    isDeleted: false,
  });

  if (!advertisement) {
    throw ApiError(404, "Advertisement not found");
  }

  if (!["ACTIVE", "PENDING"].includes(advertisement.status)) {
    throw ApiError(400, "Only active or pending advertisements can be ended");
  }

  advertisement.status = "INACTIVE";
  advertisement.endsAt = advertisement.endsAt || new Date();

  await advertisement.save();

  if (advertisement.createdByUser) {
    const user = await User.findById(advertisement.createdByUser).select(
      "fullName name email",
    );

    await sendAdvertisementApprovalEmail({
      user,
      advertisement,
    });
  }

  return attachCategoryLabel(advertisement.toObject());
};

export const renewDealerCycleAdvertisementService = async ({
  advertisementId,
  userId,
}) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    createdByUser: userId,
    paymentMethod: "DEALER_PLAN",
    status: "EXPIRED",
    isDeleted: false,
  });

  if (!advertisement) {
    throw ApiError(404, "Expired dealer advertisement not found");
  }

  const dealer = await Dealer.findOne({
    user: userId,
    status: "APPROVED",
    isDeleted: { $ne: true },
  }).select("_id subscription");

  if (!dealer?.subscription) {
    throw ApiError(400, "Active dealer package is required to renew this advertisement");
  }

  const dealerSubscription = await DealerSubscription.findOne({
    _id: dealer.subscription,
    dealer: dealer._id,
    status: "ACTIVE",
    $or: [{ endDate: null }, { endDate: { $gt: new Date() } }],
  });

  if (!dealerSubscription) {
    throw ApiError(400, "Dealer package is not active");
  }

  const cycleEndDate = getDealerSubscriptionCycleEndDate(dealerSubscription);

  if (!cycleEndDate || cycleEndDate <= new Date()) {
    throw ApiError(400, "Current dealer package cycle has ended");
  }

  const benefitConfig = PLAN_BENEFIT_BY_AD_CATEGORY[advertisement.category];

  if (!benefitConfig) {
    throw ApiError(400, "This advertisement type is not included in dealer package benefits");
  }

  const includedQuantity = Number(
    dealerSubscription[benefitConfig.field] || 0,
  );

  if (includedQuantity <= 0) {
    throw ApiError(403, "Your dealer package does not include this advertisement slot");
  }

  const usedQuantity = await Advertisement.countDocuments({
    createdByUser: userId,
    dealerSubscription: dealerSubscription._id,
    planBenefitType: benefitConfig.type,
    paymentMethod: "DEALER_PLAN",
    paymentStatus: "PAID",
    isDeleted: false,
    status: { $in: ["PENDING", "APPROVED", "ACTIVE"] },
  });

  if (usedQuantity >= includedQuantity) {
    throw ApiError(403, "Your current dealer cycle has no remaining advertisement quota");
  }

  advertisement.dealerSubscription = dealerSubscription._id;
  advertisement.planBenefitType = benefitConfig.type;
  advertisement.paymentStatus = "PAID";
  advertisement.paymentReference = `DEALER_PLAN-${dealerSubscription.subId}`;
  advertisement.status = "PENDING";
  advertisement.startsAt = null;
  advertisement.endsAt = cycleEndDate;
  advertisement.reviewedAt = null;
  advertisement.reviewedByAdmin = null;
  advertisement.rejectionReason = null;
  advertisement.rejectionRemark = null;

  await advertisement.save();

  await notifySafely(
    () => sendAdvertisementStatusNotification({
      advertisementId: advertisement._id,
      status: "PENDING",
    }),
    "notification:advertisements:dealer-cycle-renewed",
  );

  return attachCategoryLabel(advertisement.toObject());
};

export const getAdvertisementByIdService = async (advertisementId) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    isDeleted: false,
    status: { $ne: "DRAFT" },
  })
    .populate("paymentIntent", "publicId")
    .populate("createdByUser", "fullName name email accountType")
    .populate("createdByAdmin", "name email role")
    .lean();

  if (!advertisement) {
    throw ApiError(404, "Advertisement not found");
  }

  return attachCategoryLabel(advertisement);
};

export const incrementAdvertisementViewService = async (advertisementId) => {
  const advertisement = await Advertisement.findOneAndUpdate(
    {
      _id: advertisementId,
      isDeleted: false,
      status: "ACTIVE",
    },
    {
      $inc: { viewCount: 1 },
    },
    {
      returnDocument: "after",
    },
  ).lean();

  if (!advertisement) {
    throw ApiError(404, "Active advertisement not found");
  }

  return {
    id: advertisement._id,
    viewCount: advertisement.viewCount,
  };
};

const getAdvertisementLeadPhone = (buyer = {}) =>
  [buyer.countryCode, buyer.phone].filter(Boolean).join(" ").trim() ||
  String(buyer.phone || "").trim();

const createAdvertisementLeadForClick = async ({
  advertisement,
  buyer,
  contactMethod,
}) => {
  if (!buyer?._id || !["CALL", "WHATSAPP"].includes(contactMethod)) {
    return;
  }

  const buyerName = buyer.fullName || buyer.name || "Registered User";
  const buyerPhone = getAdvertisementLeadPhone(buyer);

  if (!buyerPhone) {
    return;
  }

  const dealer = advertisement.createdByUser
    ? await Dealer.findOne({ user: advertisement.createdByUser }).select("_id").lean()
    : null;

  await Lead.create({
    sellerId: advertisement.createdByUser || null,
    dealerId: dealer?._id || null,
    buyerId: buyer._id,
    listingId: null,
    advertisementId: advertisement._id,
    inquiryType: "advertisement",
    contactMethod,
    advertisementName:
      advertisement.name || advertisement.advertisementId || "Advertisement",
    businessName: advertisement.details?.businessName || "",
    name: buyerName,
    phone: buyerPhone,
    email: buyer.email || "",
    countryIso: buyer.countryIso || advertisement.details?.countryIso || "",
    countryCode: buyer.countryCode || "",
    city: buyer.currentCity || buyer.locationCity || "",
    message: `Advertisement ${contactMethod === "CALL" ? "call" : "WhatsApp"} enquiry`,
    status: "new",
  });
};

export const incrementAdvertisementClickService = async ({
  advertisementId,
  action,
  buyer = null,
}) => {
  const normalizedAction = String(action || "").trim().toUpperCase();
  const actionCountFieldMap = {
    CALL: "callClickCount",
    WHATSAPP: "whatsappClickCount",
    REDIRECT: "redirectClickCount",
  };
  const actionCountField = actionCountFieldMap[normalizedAction];

  if (!actionCountField) {
    throw ApiError(400, "Advertisement click action is invalid");
  }

  const advertisement = await Advertisement.findOneAndUpdate(
    {
      _id: advertisementId,
      isDeleted: false,
      status: "ACTIVE",
    },
    {
      $inc: {
        clickCount: 1,
        [actionCountField]: 1,
      },
    },
    {
      returnDocument: "after",
    },
  ).lean();

  if (!advertisement) {
    throw ApiError(404, "Active advertisement not found");
  }

  const viewCount = Number(advertisement.viewCount || 0);
  const clickCount = Number(advertisement.clickCount || 0);

  if (["CALL", "WHATSAPP"].includes(normalizedAction)) {
    try {
      await createAdvertisementLeadForClick({
        advertisement,
        buyer,
        contactMethod: normalizedAction,
      });
    } catch (error) {
      console.error("[advertisement.service.js: create advertisement lead]", error);
    }
  }

  return {
    id: advertisement._id,
    action: normalizedAction,
    viewCount,
    clickCount,
    callClickCount: advertisement.callClickCount,
    whatsappClickCount: advertisement.whatsappClickCount,
    redirectClickCount: advertisement.redirectClickCount,
    ctr: viewCount > 0 ? Number(((clickCount / viewCount) * 100).toFixed(2)) : 0,
  };
};

export const updateAdvertisementService = async (
  advertisementId,
  payload,
) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    isDeleted: false,
    status: { $ne: "DRAFT" },
  });

  if (!advertisement) {
    throw ApiError(404, "Advertisement not found");
  }

  const finalCategory = payload.category || advertisement.category;
  const finalDurationDays = payload.durationDays || advertisement.durationDays;

  if (payload.category || payload.durationDays) {
    const priceSnapshot = await getAdvertisementPrice({
      category: finalCategory,
      durationDays: finalDurationDays,
      userId: advertisement.createdByUser,
    });
      advertisement.price = priceSnapshot.price;
      advertisement.currency = priceSnapshot.currency;
      Object.assign(
        advertisement,
        calculateAdvertisementTotals(advertisement.price, priceSnapshot),
      );
  }

  if (payload.name !== undefined) {
    advertisement.name = payload.name.trim();
  }

  if (payload.category !== undefined) {
    advertisement.category = payload.category;
  }

  if (payload.redirectTo !== undefined) {
    advertisement.redirectTo = payload.redirectTo.trim();
  }

  if (payload.durationDays !== undefined) {
    advertisement.durationDays = payload.durationDays;
  }

  if (payload.status !== undefined) {
    advertisement.status = payload.status;
  }

  if (payload.paymentStatus !== undefined) {
    advertisement.paymentStatus = payload.paymentStatus;
  }

  if (payload.details !== undefined) {
    advertisement.details = await normalizeAdvertisementDetailsWithMaster(payload.details);
  }

  if (payload.creatives) {
    const oldCreatives = advertisement.creatives?.toObject?.() || advertisement.creatives;
    const replacedDevices = Object.keys(payload.creatives);

    advertisement.creatives = {
      desktop: payload.creatives.desktop || advertisement.creatives.desktop,
      tablet: payload.creatives.tablet || advertisement.creatives.tablet,
      mobile: payload.creatives.mobile || advertisement.creatives.mobile,
    };

    await advertisement.save();
    await deleteCreativeFiles(oldCreatives, replacedDevices);

    return attachCategoryLabel(advertisement.toObject());
  }

  await advertisement.save();

  await notifySafely(
    () =>
      sendAdvertisementStatusNotification({
        advertisementId: advertisement._id,
        status: "ACTIVE",
      }),
    "notification:advertisements:approved"
  );

  return attachCategoryLabel(advertisement.toObject());
};

export const approveAdvertisementService = async ({
  advertisementId,
  adminId,
}) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    isDeleted: false,
    status: { $ne: "DRAFT" },
  });

  if (!advertisement) {
    throw ApiError(404, "Advertisement not found");
  }

  advertisement.status = "ACTIVE";
  advertisement.paymentStatus = "PAID";
  advertisement.reviewedAt = new Date();
  advertisement.reviewedByAdmin = adminId;
  advertisement.reviewHistory = advertisement.reviewHistory || [];
  advertisement.reviewHistory.push({
    status: "APPROVED",
    reviewedAt: advertisement.reviewedAt,
    reviewedByAdmin: adminId,
  });
  advertisement.rejectionReason = null;
  advertisement.rejectionRemark = null;
  advertisement.startsAt = new Date();

  advertisement.endsAt = await getAdvertisementEndDateForApproval(advertisement);

  await advertisement.save();

  return attachCategoryLabel(advertisement.toObject());
};

export const rejectAdvertisementService = async ({
  advertisementId,
  adminId,
  rejectionReason,
  rejectionRemark,
}) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const advertisement = await Advertisement.findOne({
      _id: advertisementId,
      isDeleted: false,
      status: { $ne: "DRAFT" },
    }).session(session);

    if (!advertisement) {
      throw ApiError(404, "Advertisement not found");
    }

    const shouldRefundToWallet =
      advertisement.createdByUser &&
      advertisement.paymentStatus === "PAID" &&
      advertisement.totalAmount > 0;

    advertisement.status = "REJECTED";
    advertisement.paymentStatus = "PAID";
    advertisement.reviewedAt = new Date();
    advertisement.reviewedByAdmin = adminId;
    advertisement.rejectionReason = rejectionReason || null;
    advertisement.rejectionRemark = rejectionRemark || null;
    advertisement.reviewHistory = advertisement.reviewHistory || [];
    advertisement.reviewHistory.push({
      status: "REJECTED",
      reason: rejectionReason || "",
      remark: rejectionRemark || "",
      reviewedAt: advertisement.reviewedAt,
      reviewedByAdmin: adminId,
    });

    let walletRefund = null;

    if (shouldRefundToWallet) {
      walletRefund = await creditAdvertisementRefundService({
        advertisement,
        adminId,
        session,
      });
    }

    await advertisement.save({ session });
    await session.commitTransaction();

    const response = attachCategoryLabel(advertisement.toObject());

    if (advertisement.createdByUser) {
      const user = await User.findById(advertisement.createdByUser).select(
        "fullName name email",
      );

      await sendAdvertisementRejectionEmail({
        user,
        advertisement,
        reason: rejectionReason,
      });
    }

    await notifySafely(
      () =>
        sendAdvertisementStatusNotification({
          advertisementId: advertisement._id,
          status: "REJECTED",
          reason: rejectionReason,
        }),
      "notification:advertisements:rejected"
    );

    if (walletRefund) {
      response.walletRefund = {
        amount: walletRefund.transaction.amount,
        transactionId: walletRefund.transaction.transactionId,
        alreadyProcessed: walletRefund.alreadyProcessed,
      };

      await notifySafely(
        () =>
          sendRefundProcessedNotification({
            transactionId: walletRefund.transaction._id,
          }),
        "notification:wallet:advertisement-refund"
      );
    }

    return response;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const deleteAdvertisementService = async (advertisementId) => {
  const advertisement = await Advertisement.findOne({
    _id: advertisementId,
    isDeleted: false,
    status: { $ne: "DRAFT" },
  });

  if (!advertisement) {
    throw ApiError(404, "Advertisement not found");
  }

  advertisement.status = "INACTIVE";
  advertisement.isDeleted = true;

  await advertisement.save();

  return { id: advertisementId };
};
