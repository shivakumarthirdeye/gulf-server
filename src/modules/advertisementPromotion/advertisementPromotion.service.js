import AdvertisementLaunchOffer from "./advertisementLaunchOffer.model.js";
import AdvertisementPromotionBundle from "./advertisementPromotionBundle.model.js";
import AdvertisementSubscription from "../advertisementSubscription/advertisementSubscription.model.js";
import { resolveAdvertisementSubscriptionForCountry } from "../advertisementSubscription/advertisementSubscription.service.js";
import {
  DEFAULT_ADVERTISEMENT_BUNDLES,
  DEFAULT_ADVERTISEMENT_LAUNCH_OFFER,
} from "./advertisementPromotion.defaults.js";
import ApiError from "../../utils/ApiError.js";
import {
  BAHRAIN_COUNTRY_ISO,
  getCountryName,
  normalizeCountryIso,
  roundMoney,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";
import {
  ACTIVE_ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_CATEGORY_LABELS,
} from "../advertisementSubscription/advertisementSubscription.constants.js";

const serializeDate = (value) => (value ? new Date(value) : null);

const filterActiveBundleItems = (items = []) =>
  (items || []).filter((item) =>
    ACTIVE_ADVERTISEMENT_CATEGORIES.includes(item?.category),
  );

const findTierPrice = (subscription, durationDays) => {
  const tier = (subscription?.pricingTiers || []).find(
    (item) => Number(item.durationDays) === Number(durationDays),
  );

  if (!tier) {
    return null;
  }

  return roundMoney(tier.price);
};

const getCountryAdvertisementPricingReadiness = async ({
  countryIso = BAHRAIN_COUNTRY_ISO,
  durationDays = 30,
} = {}) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso || BAHRAIN_COUNTRY_ISO);
  const subscriptions = await AdvertisementSubscription.find({
    isDeleted: false,
  }).lean();
  const subscriptionByCategory = new Map(
    subscriptions.map((subscription) => [subscription.category, subscription]),
  );
  const missingPricing = [];
  const resolvedPlans = [];

  for (const category of ACTIVE_ADVERTISEMENT_CATEGORIES) {
    const subscription = subscriptionByCategory.get(category);
    const resolvedSubscription = subscription
      ? resolveAdvertisementSubscriptionForCountry(subscription, normalizedCountryIso)
      : null;
    const tierPrice = findTierPrice(resolvedSubscription, durationDays);
    const isReady = Boolean(resolvedSubscription?.isSelectable && tierPrice !== null);

    resolvedPlans.push({
      category,
      categoryLabel: ADVERTISEMENT_CATEGORY_LABELS[category] || category,
      isReady,
      countryStatus: resolvedSubscription?.countryStatus || "COMING_SOON",
      price: tierPrice,
      currency: resolvedSubscription?.currency || "",
    });

    if (!isReady) {
      missingPricing.push(ADVERTISEMENT_CATEGORY_LABELS[category] || category);
    }
  }

  return {
    countryIso: normalizedCountryIso,
    countryName: getCountryName(normalizedCountryIso),
    durationDays,
    isReady: missingPricing.length === 0,
    missingPricing,
    plans: resolvedPlans,
  };
};

export const calculateBundlePricingForCountry = async ({
  items,
  durationDays,
  countryIso = BAHRAIN_COUNTRY_ISO,
}) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso || BAHRAIN_COUNTRY_ISO);
  const subscriptions = await AdvertisementSubscription.find({
    isDeleted: false,
  }).lean();
  const subscriptionByCategory = new Map(
    subscriptions.map((subscription) => [subscription.category, subscription]),
  );

  const resolvedItems = [];
  let originalPrice = 0;
  let currency = "";
  let taxName = "VAT";
  let vatEnabled = false;
  let vatPercentage = 0;
  const missingPricing = [];

  for (const item of filterActiveBundleItems(items)) {
    const subscription = subscriptionByCategory.get(item.category);
    const resolvedSubscription = subscription
      ? resolveAdvertisementSubscriptionForCountry(subscription, normalizedCountryIso)
      : null;
    const unitPrice = findTierPrice(resolvedSubscription, durationDays);
    const quantity = Math.max(1, Number(item.quantity || 1));
    const lineTotal = unitPrice === null ? 0 : roundMoney(unitPrice * quantity);

    if (!resolvedSubscription?.isSelectable || unitPrice === null) {
      missingPricing.push(
        ADVERTISEMENT_CATEGORY_LABELS[item.category] || item.category,
      );
    }

    if (!currency && resolvedSubscription?.currency) {
      currency = resolvedSubscription.currency;
    }
    if (resolvedSubscription?.taxName) {
      taxName = resolvedSubscription.taxName;
    }
    if (resolvedSubscription?.vatEnabled) {
      vatEnabled = true;
      vatPercentage = Number(resolvedSubscription.vatPercentage || 0);
    }

    originalPrice = roundMoney(originalPrice + lineTotal);
    resolvedItems.push({
      category: item.category,
      categoryLabel: ADVERTISEMENT_CATEGORY_LABELS[item.category] || item.category,
      quantity,
      unitPrice,
      lineTotal,
      isSelectable: Boolean(resolvedSubscription?.isSelectable && unitPrice !== null),
    });
  }

  return {
    countryIso: normalizedCountryIso,
    countryName: getCountryName(normalizedCountryIso),
    currency,
    taxName,
    vatEnabled,
    vatPercentage,
    durationDays: Number(durationDays),
    originalPrice: roundMoney(originalPrice),
    items: resolvedItems,
    missingPricing,
  };
};

const attachBundleComputedFields = async (bundle) => {
  const bundleObject = bundle?.toObject ? bundle.toObject() : { ...bundle };
  const pricing = await calculateBundlePricingForCountry({
    items: filterActiveBundleItems(bundleObject.items),
    durationDays: bundleObject.baseDurationDays,
    countryIso: bundleObject.countryIso,
  });
  const bundlePrice = roundMoney(bundleObject.bundlePrice);
  const savings = roundMoney(pricing.originalPrice - bundlePrice);

  return {
    ...bundleObject,
    ...pricing,
    bundlePrice,
    savings,
    isValidForSale:
      bundleObject.status === "ACTIVE" &&
      pricing.missingPricing.length === 0 &&
      pricing.originalPrice >= 0 &&
      savings >= 0,
  };
};

const assertBundleCanBeActive = async (payload) => {
  if (payload.status !== "ACTIVE") {
    return;
  }

  const pricing = await calculateBundlePricingForCountry({
    items: filterActiveBundleItems(payload.items),
    durationDays: payload.baseDurationDays,
    countryIso: payload.countryIso,
  });
  const bundlePrice = roundMoney(payload.bundlePrice);
  const savings = roundMoney(pricing.originalPrice - bundlePrice);

  if (pricing.missingPricing.length) {
    throw ApiError(
      400,
      `Cannot activate bundle until pricing is active for: ${pricing.missingPricing.join(", ")}`,
    );
  }

  if (pricing.originalPrice < 0) {
    throw ApiError(400, "Cannot activate bundle with a negative original price");
  }

  if (savings < 0) {
    throw ApiError(400, "Bundle price must be less than or equal to the calculated original price");
  }
};

export const seedAdvertisementPromotionDefaults = async ({
  countryIso = BAHRAIN_COUNTRY_ISO,
  dryRun = false,
} = {}) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso || BAHRAIN_COUNTRY_ISO);
  const countryName = getCountryName(normalizedCountryIso);
  const bundlePayloads = DEFAULT_ADVERTISEMENT_BUNDLES.map((bundle) => ({
    ...bundle,
    countryIso: normalizedCountryIso,
    countryName,
  }));
  const offerPayload = {
    ...DEFAULT_ADVERTISEMENT_LAUNCH_OFFER,
    countryIso: normalizedCountryIso,
    countryName,
  };

  if (dryRun) {
    return {
      bundles: bundlePayloads,
      launchOffer: offerPayload,
    };
  }

  const bundles = [];

  for (const bundle of bundlePayloads) {
    const saved = await AdvertisementPromotionBundle.findOneAndUpdate(
      { code: bundle.code, countryIso: normalizedCountryIso },
      { $setOnInsert: bundle },
      { returnDocument: "after", upsert: true, setDefaultsOnInsert: true },
    );
    bundles.push(saved);
  }

  const launchOffer = await AdvertisementLaunchOffer.findOneAndUpdate(
    { countryIso: normalizedCountryIso },
    { $setOnInsert: offerPayload },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true },
  );

  return {
    bundles,
    launchOffer,
  };
};

export const syncAdvertisementPromotionBundleDefaults = async ({
  countryIso = BAHRAIN_COUNTRY_ISO,
  dryRun = true,
} = {}) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso || BAHRAIN_COUNTRY_ISO);
  const countryName = getCountryName(normalizedCountryIso);
  const results = [];

  for (const bundle of DEFAULT_ADVERTISEMENT_BUNDLES) {
    const payload = {
      ...bundle,
      countryIso: normalizedCountryIso,
      countryName,
    };
    const existing = await AdvertisementPromotionBundle.findOne({
      code: payload.code,
      countryIso: normalizedCountryIso,
    }).lean();

    results.push({
      code: payload.code,
      countryIso: normalizedCountryIso,
      action: existing ? "update" : "insert",
      before: existing
        ? {
            name: existing.name,
            description: existing.description,
            baseDurationDays: existing.baseDurationDays,
            bundlePrice: existing.bundlePrice,
            status: existing.status,
            displayOrder: existing.displayOrder,
            isBestValue: existing.isBestValue,
            items: existing.items,
          }
        : null,
      after: {
        name: payload.name,
        description: payload.description,
        baseDurationDays: payload.baseDurationDays,
        bundlePrice: payload.bundlePrice,
        status: payload.status,
        displayOrder: payload.displayOrder,
        isBestValue: Boolean(payload.isBestValue),
        items: payload.items,
      },
    });

    if (!dryRun) {
      await AdvertisementPromotionBundle.findOneAndUpdate(
        { code: payload.code, countryIso: normalizedCountryIso },
        { $set: payload },
        { returnDocument: "after", upsert: true, runValidators: true, setDefaultsOnInsert: true },
      );
    }
  }

  return {
    countryIso: normalizedCountryIso,
    countryName,
    dryRun,
    bundles: results,
  };
};

export const getAdvertisementPromotionSettingsService = async ({
  countryIso = BAHRAIN_COUNTRY_ISO,
} = {}) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso || BAHRAIN_COUNTRY_ISO);
  const planReadiness = await getCountryAdvertisementPricingReadiness({
    countryIso: normalizedCountryIso,
    durationDays: 30,
  });

  if (planReadiness.isReady) {
    await seedAdvertisementPromotionDefaults({ countryIso: normalizedCountryIso });
  }

  const [bundles, launchOffer] = await Promise.all([
    AdvertisementPromotionBundle.find({ countryIso: normalizedCountryIso })
      .sort({ displayOrder: 1, createdAt: 1 })
      .lean(),
    AdvertisementLaunchOffer.findOne({ countryIso: normalizedCountryIso }).lean(),
  ]);

  const bundlesWithComputedFields = await Promise.all(
    bundles.map(attachBundleComputedFields),
  );

  return {
    countryIso: normalizedCountryIso,
    countryName: getCountryName(normalizedCountryIso),
    planReadiness,
    promotionsAvailable: planReadiness.isReady,
    bundles: bundlesWithComputedFields,
    launchOffer,
  };
};

export const updateAdvertisementPromotionBundleService = async ({
  bundleId,
  payload,
  adminId = null,
}) => {
  const bundle = await AdvertisementPromotionBundle.findById(bundleId);

  if (!bundle) {
    throw ApiError(404, "Advertisement promotion bundle not found");
  }

  const nextPayload = {
    code: bundle.code,
    countryIso: bundle.countryIso,
    name: payload.name ?? bundle.name,
    description: payload.description ?? bundle.description,
    baseDurationDays: payload.baseDurationDays ?? bundle.baseDurationDays,
    items: filterActiveBundleItems(payload.items ?? bundle.items),
    bundlePrice: payload.bundlePrice ?? bundle.bundlePrice,
    status: payload.status ?? bundle.status,
    displayOrder: payload.displayOrder ?? bundle.displayOrder,
    isBestValue: payload.isBestValue ?? bundle.isBestValue,
  };

  await assertBundleCanBeActive(nextPayload);

  bundle.name = nextPayload.name;
  bundle.description = nextPayload.description;
  bundle.baseDurationDays = nextPayload.baseDurationDays;
  bundle.items = nextPayload.items;
  bundle.bundlePrice = nextPayload.bundlePrice;
  bundle.status = nextPayload.status;
  bundle.displayOrder = nextPayload.displayOrder;
  bundle.isBestValue = nextPayload.isBestValue;
  bundle.updatedByAdmin = adminId;

  await bundle.save();

  return attachBundleComputedFields(bundle);
};

export const updateAdvertisementLaunchOfferService = async ({
  countryIso = BAHRAIN_COUNTRY_ISO,
  payload,
  adminId = null,
}) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso || BAHRAIN_COUNTRY_ISO);
  const planReadiness = await getCountryAdvertisementPricingReadiness({
    countryIso: normalizedCountryIso,
    durationDays: 30,
  });

  if (!planReadiness.isReady) {
    throw ApiError(
      400,
      "Launch offer can be configured only after all 30-day advertisement prices are active for this country",
    );
  }

  const update = {
    enabled: payload.enabled,
    title: payload.title,
    description: payload.description,
    triggerDurationDays: 30,
    freeAdditionalDays: payload.freeAdditionalDays,
    validFrom: serializeDate(payload.validFrom),
    validUntil: serializeDate(payload.validUntil),
    updatedByAdmin: adminId,
  };

  const launchOffer = await AdvertisementLaunchOffer.findOneAndUpdate(
    { countryIso: normalizedCountryIso },
    {
      $set: update,
      $setOnInsert: {
        countryIso: normalizedCountryIso,
        countryName: getCountryName(normalizedCountryIso),
      },
    },
    {
      returnDocument: "after",
      upsert: true,
      runValidators: true,
      setDefaultsOnInsert: true,
    },
  ).lean();

  return launchOffer;
};

export const getAdvertisementBundlePackageService = async ({
  bundleCode,
  countryIso = BAHRAIN_COUNTRY_ISO,
} = {}) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso || BAHRAIN_COUNTRY_ISO);
  const bundle = await AdvertisementPromotionBundle.findOne({
    code: bundleCode,
    countryIso: normalizedCountryIso,
    status: "ACTIVE",
  }).lean();

  if (!bundle) {
    throw ApiError(400, "Selected advertisement bundle is not available");
  }

  const resolvedBundle = await attachBundleComputedFields(bundle);

  if (!resolvedBundle.isValidForSale) {
    throw ApiError(400, "Selected advertisement bundle is not ready for sale");
  }

  return resolvedBundle;
};

export const getActiveAdvertisementLaunchOfferService = async ({
  countryIso = BAHRAIN_COUNTRY_ISO,
  durationDays = 30,
  now = new Date(),
} = {}) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso || BAHRAIN_COUNTRY_ISO);
  const offer = await AdvertisementLaunchOffer.findOne({
    countryIso: normalizedCountryIso,
    enabled: true,
  }).lean();

  if (!offer || Number(offer.triggerDurationDays) !== Number(durationDays)) {
    return null;
  }

  if (offer.validFrom && new Date(offer.validFrom) > now) {
    return null;
  }

  if (offer.validUntil && new Date(offer.validUntil) < now) {
    return null;
  }

  const freeAdditionalDays = Number(offer.freeAdditionalDays || 0);

  if (freeAdditionalDays <= 0) {
    return null;
  }

  return {
    ...offer,
    freeAdditionalDays,
  };
};
