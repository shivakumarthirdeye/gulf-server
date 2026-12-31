import AdvertisementSubscription from "./advertisementSubscription.model.js";
import {
  ACTIVE_ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_CATEGORY_LABELS,
  ADVERTISEMENT_CATEGORY_LABELS_BY_LANGUAGE,
  ADVERTISEMENT_DURATIONS,
} from "./advertisementSubscription.constants.js";
import ApiError from "../../utils/ApiError.js";
import {
  BAHRAIN_COUNTRY_ISO,
  getCurrencyForCountry,
  getCountryName,
  normalizeCountryIso,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";

const normalizePricingTiers = (pricingTiers) => {
  const tierByDuration = new Map(
    pricingTiers.map((tier) => [tier.durationDays, tier]),
  );
  const popularDuration =
    pricingTiers.find((tier) => tier.isMostPopular)?.durationDays || null;

  return ADVERTISEMENT_DURATIONS.map((durationDays) => ({
    durationDays,
    price: Number(tierByDuration.get(durationDays)?.price) || 0,
    isMostPopular: popularDuration === durationDays,
  }));
};

const attachLabel = (subscription, language = "en") => {
  if (!subscription) {
    return subscription;
  }

  const labels =
    ADVERTISEMENT_CATEGORY_LABELS_BY_LANGUAGE[language] ||
    ADVERTISEMENT_CATEGORY_LABELS;

  return {
    ...subscription,
    categoryLabel: labels[subscription.category],
  };
};

const getLegacyBahrainPricing = (subscription) => ({
  countryIso: BAHRAIN_COUNTRY_ISO,
  countryName: getCountryName(BAHRAIN_COUNTRY_ISO),
  currency: getCurrencyForCountry(BAHRAIN_COUNTRY_ISO),
  pricingTiers: normalizePricingTiers(subscription.pricingTiers || []),
  vatEnabled: Boolean(subscription.vatEnabled),
  vatPercentage: subscription.vatEnabled ? Number(subscription.vatPercentage || 0) : 0,
  taxName: String(subscription.taxName || "VAT").trim() || "VAT",
  status: subscription.status === "ACTIVE" ? "ACTIVE" : "INACTIVE",
});

export const resolveAdvertisementSubscriptionForCountry = (
  subscription,
  countryIso = BAHRAIN_COUNTRY_ISO,
) => {
  const subscriptionObject = subscription?.toObject
    ? subscription.toObject()
    : { ...subscription };
  const normalizedCountryIso = normalizeCountryIso(countryIso);
  const countryEntry = (subscriptionObject.countryPricing || []).find(
    (entry) => normalizeCountryIso(entry.countryIso) === normalizedCountryIso,
  );
  const pricing =
    countryEntry ||
    (normalizedCountryIso === BAHRAIN_COUNTRY_ISO
      ? getLegacyBahrainPricing(subscriptionObject)
      : {
          countryIso: normalizedCountryIso,
          countryName: getCountryName(normalizedCountryIso),
          currency: getCurrencyForCountry(normalizedCountryIso),
          pricingTiers: [],
          status: "COMING_SOON",
        });
  const isSelectable =
    subscriptionObject.status === "ACTIVE" &&
    pricing.status === "ACTIVE" &&
    pricing.pricingTiers?.length > 0;

  return {
    ...subscriptionObject,
    countryIso: pricing.countryIso,
    countryName: pricing.countryName || getCountryName(pricing.countryIso),
    currency: pricing.currency || getCurrencyForCountry(pricing.countryIso),
    pricingTiers: normalizePricingTiers(pricing.pricingTiers || []),
    vatEnabled: Boolean(pricing.vatEnabled),
    vatPercentage: pricing.vatEnabled ? Number(pricing.vatPercentage || 0) : 0,
    taxName: String(pricing.taxName || "VAT").trim() || "VAT",
    countryStatus: pricing.status || "COMING_SOON",
    isComingSoon: pricing.status === "COMING_SOON",
    isSelectable,
  };
};

export const createAdvertisementSubscriptionService = async (payload) => {
  if (!ACTIVE_ADVERTISEMENT_CATEGORIES.includes(payload.category)) {
    throw ApiError(400, "Selected advertisement placement is no longer available");
  }

  const existing = await AdvertisementSubscription.findOne({
    category: payload.category,
    isDeleted: false,
  });

  if (existing) {
    throw ApiError(
      409,
      "Advertisement subscription already exists for this category",
    );
  }

  if (payload.isMostPopular) {
    await AdvertisementSubscription.updateMany(
      {
        isDeleted: false,
        isMostPopular: true,
      },
      {
        $set: { isMostPopular: false },
      },
    );
  }

  const subscription = await AdvertisementSubscription.create({
    category: payload.category,
    pricingTiers: normalizePricingTiers(payload.pricingTiers),
    status: payload.status,
    isMostPopular: Boolean(payload.isMostPopular),
    countryPricing: payload.countryPricing || [],
  });

  return attachLabel(subscription.toObject());
};

export const getAdvertisementSubscriptionsService = async (
  language = "en",
  countryIso = BAHRAIN_COUNTRY_ISO,
) => {
  const subscriptions = await AdvertisementSubscription.aggregate([
    { $match: { isDeleted: false, category: { $in: ACTIVE_ADVERTISEMENT_CATEGORIES } } },
    { $sort: { category: 1 } },
    {
      $project: {
        category: 1,
        pricingTiers: 1,
        status: 1,
        isMostPopular: 1,
        countryPricing: 1,
        vatEnabled: 1,
        vatPercentage: 1,
        taxName: 1,
        createdAt: 1,
        updatedAt: 1,
      },
    },
  ]);

  return subscriptions.map((subscription) =>
    attachLabel(resolveAdvertisementSubscriptionForCountry(subscription, countryIso), language)
  );
};

export const getAdvertisementSubscriptionByCategoryService = async (
  category,
  countryIso = BAHRAIN_COUNTRY_ISO,
) => {
  const subscription = await AdvertisementSubscription.findOne({
    category: { $eq: category, $in: ACTIVE_ADVERTISEMENT_CATEGORIES },
    isDeleted: false,
  }).lean();

  if (!subscription) {
    throw ApiError(404, "Advertisement subscription pricing not found");
  }

  return attachLabel(resolveAdvertisementSubscriptionForCountry(subscription, countryIso));
};

export const updateAdvertisementSubscriptionService = async (
  advertisementSubscriptionId,
  payload,
) => {
  const subscription = await AdvertisementSubscription.findOne({
    _id: advertisementSubscriptionId,
    isDeleted: false,
  });

  if (!subscription) {
    throw ApiError(404, "Advertisement subscription not found");
  }

  if (payload.pricingTiers) {
    subscription.pricingTiers = normalizePricingTiers(payload.pricingTiers);
  }

  if (payload.status !== undefined) {
    subscription.status = payload.status;
  }

  if (payload.isMostPopular !== undefined) {
    if (payload.isMostPopular) {
      await AdvertisementSubscription.updateMany(
        {
          _id: { $ne: subscription._id },
          isDeleted: false,
          isMostPopular: true,
        },
        {
          $set: { isMostPopular: false },
        },
      );
    }

    subscription.isMostPopular = payload.isMostPopular;
  }

  if (payload.countryPricing !== undefined) {
    subscription.countryPricing = payload.countryPricing;
  }

  await subscription.save();

  return attachLabel(subscription.toObject());
};

export const deleteAdvertisementSubscriptionService = async (
  advertisementSubscriptionId,
) => {
  const subscription = await AdvertisementSubscription.findOne({
    _id: advertisementSubscriptionId,
    isDeleted: false,
  });

  if (!subscription) {
    throw ApiError(404, "Advertisement subscription not found");
  }

  subscription.status = "INACTIVE";
  subscription.isDeleted = true;

  await subscription.save();

  return { id: advertisementSubscriptionId };
};
