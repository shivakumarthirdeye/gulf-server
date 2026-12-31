import { MIDDLE_EAST_COUNTRIES } from "../../../constant/user.constants.js";
import ApiError from "../../utils/ApiError.js";

export const BAHRAIN_COUNTRY_ISO = "BH";

export const PLAN_COUNTRY_STATUSES = ["ACTIVE", "COMING_SOON", "INACTIVE"];

export const COUNTRY_CURRENCY_MAP = {
  BH: "BHD",
  SA: "SAR",
  AE: "AED",
  QA: "QAR",
  KW: "KWD",
  OM: "OMR",
  JO: "JOD",
  LB: "LBP",
  IQ: "IQD",
  PS: "ILS",
  YE: "YER",
  EG: "EGP",
  TR: "TRY",
};

export const COUNTRY_NAME_BY_ISO = MIDDLE_EAST_COUNTRIES.reduce(
  (result, country) => ({
    ...result,
    [country.iso2]: country.name,
  }),
  {},
);

export const SUPPORTED_PLAN_COUNTRY_ISOS = MIDDLE_EAST_COUNTRIES.map(
  (country) => country.iso2,
);

const INDIVIDUAL_LISTING_CATEGORIES = [
  "CARS_BIKES",
  "COMMERCIAL_VEHICLES",
  "HEAVY_EQUIPMENT",
];

export const roundMoney = (value) => Number(Number(value || 0).toFixed(3));

export const normalizeCountryIso = (countryIso) =>
  String(countryIso || "").trim().toUpperCase();

export const getCurrencyForCountry = (countryIso) =>
  COUNTRY_CURRENCY_MAP[normalizeCountryIso(countryIso)] || "";

export const getCountryName = (countryIso) =>
  COUNTRY_NAME_BY_ISO[normalizeCountryIso(countryIso)] || "";

export const isIndividualListingPlanCategory = (category) =>
  INDIVIDUAL_LISTING_CATEGORIES.includes(category);

export const isIndividualListingPlan = (plan) =>
  Boolean(plan) &&
  !plan.isAddOn &&
  (plan.planType === "INDIVIDUAL_LISTING" ||
    isIndividualListingPlanCategory(plan.category));

const calculatePrice = ({
  basePrice,
  vatEnabled,
  vatPercentage,
  taxName,
  finalPrice,
}) => {
  const normalizedBasePrice = roundMoney(basePrice);
  const normalizedVatEnabled = normalizedBasePrice > 0 && Boolean(vatEnabled);
  const normalizedVatPercentage = normalizedVatEnabled
    ? Number(vatPercentage || 0)
    : 0;
  const vatAmount = normalizedVatEnabled
    ? roundMoney(normalizedBasePrice * (normalizedVatPercentage / 100))
    : 0;
  const resolvedFinalPrice =
    finalPrice === null || finalPrice === undefined || finalPrice === ""
      ? roundMoney(normalizedBasePrice + vatAmount)
      : roundMoney(finalPrice);

  return {
    basePrice: normalizedBasePrice,
    vatEnabled: normalizedVatEnabled,
    vatPercentage: normalizedVatPercentage,
    taxName: String(taxName || "VAT").trim() || "VAT",
    vatAmount,
    finalPrice: resolvedFinalPrice,
  };
};

export const normalizeCountryPricingEntry = (entry) => {
  const countryIso = normalizeCountryIso(entry?.countryIso);
  const currency = String(entry?.currency || getCurrencyForCountry(countryIso))
    .trim()
    .toUpperCase();
  const status = PLAN_COUNTRY_STATUSES.includes(entry?.status)
    ? entry.status
    : "COMING_SOON";
  const price = calculatePrice({
    basePrice: entry?.basePrice,
    vatEnabled: entry?.vatEnabled,
    vatPercentage: entry?.vatPercentage,
    taxName: entry?.taxName,
    finalPrice: entry?.finalPrice,
  });

  return {
    countryIso,
    countryName: getCountryName(countryIso),
    currency,
    ...price,
    status,
    freeListingLimitEnabled:
      entry?.freeListingLimitEnabled === null ||
      entry?.freeListingLimitEnabled === undefined
        ? null
        : Boolean(entry.freeListingLimitEnabled),
    freeListingLimitCount:
      entry?.freeListingLimitCount === null ||
      entry?.freeListingLimitCount === undefined ||
      entry?.freeListingLimitCount === ""
        ? null
        : Math.max(1, Number(entry.freeListingLimitCount) || 1),
  };
};

export const getPlanLegacyBahrainPricing = (plan) => {
  const tier = plan?.pricingTiers?.[0] || {};
  const price = calculatePrice({
    basePrice: plan?.basePrice ?? tier.basePrice ?? tier.price ?? 0,
    vatEnabled: plan?.vatEnabled ?? tier.vatEnabled,
    vatPercentage: plan?.vatPercentage ?? tier.vatPercentage ?? 0,
    taxName: plan?.taxName ?? tier.taxName,
    finalPrice: plan?.finalPrice ?? tier.finalPrice ?? tier.price,
  });

  return {
    countryIso: BAHRAIN_COUNTRY_ISO,
    countryName: getCountryName(BAHRAIN_COUNTRY_ISO),
    currency: getCurrencyForCountry(BAHRAIN_COUNTRY_ISO),
    ...price,
    status: plan?.status === "ACTIVE" ? "ACTIVE" : "INACTIVE",
    freeListingLimitEnabled: isIndividualListingPlan(plan) && price.finalPrice <= 0,
    freeListingLimitCount: isIndividualListingPlan(plan) && price.finalPrice <= 0 ? 1 : null,
  };
};

export const getPlanCountryPricing = (plan, countryIso) => {
  const normalizedCountryIso = normalizeCountryIso(countryIso);

  if (!normalizedCountryIso) {
    throw ApiError(400, "User country is required for subscription plans");
  }

  if (!SUPPORTED_PLAN_COUNTRY_ISOS.includes(normalizedCountryIso)) {
    throw ApiError(400, "Subscription plans are not available in this country");
  }

  const entries = Array.isArray(plan?.countryPricing)
    ? plan.countryPricing
    : [];
  const entry = entries.find(
    (item) => normalizeCountryIso(item.countryIso) === normalizedCountryIso,
  );

  if (entry) {
    return normalizeCountryPricingEntry(entry);
  }

  if (normalizedCountryIso === BAHRAIN_COUNTRY_ISO) {
    return getPlanLegacyBahrainPricing(plan);
  }

  return {
    countryIso: normalizedCountryIso,
    countryName: getCountryName(normalizedCountryIso),
    currency: getCurrencyForCountry(normalizedCountryIso),
    basePrice: null,
    vatEnabled: false,
    vatPercentage: 0,
    taxName: "VAT",
    vatAmount: 0,
    finalPrice: null,
    status: "COMING_SOON",
    freeListingLimitEnabled: null,
    freeListingLimitCount: null,
  };
};

export const isFreePlanForBahrain = (plan) =>
  getPlanLegacyBahrainPricing(plan).finalPrice <= 0;

export const resolvePlanForCountry = (plan, countryIso) => {
  const planObject = plan?.toObject ? plan.toObject() : { ...plan };
  const pricing = getPlanCountryPricing(planObject, countryIso);
  const countryStatus = pricing.status;
  const finalPrice = pricing.finalPrice;
  const basePrice = pricing.basePrice;
  const isBahrain = pricing.countryIso === BAHRAIN_COUNTRY_ISO;
  const isFreeIndividual =
    isIndividualListingPlan(planObject) && Number(finalPrice ?? 1) <= 0;
  const defaultFreeListingLimitEnabled = isBahrain && isFreeIndividual;
  const freeListingLimitEnabled = isFreeIndividual
    ? Boolean(
        pricing.freeListingLimitEnabled ?? defaultFreeListingLimitEnabled,
      )
    : false;
  const freeListingLimitCount = freeListingLimitEnabled
    ? Math.max(1, Number(pricing.freeListingLimitCount || 1))
    : null;
  const isComingSoon = countryStatus === "COMING_SOON";
  const isSelectable =
    planObject.status === "ACTIVE" &&
    countryStatus === "ACTIVE" &&
    finalPrice !== null;

  return {
    ...planObject,
    countryIso: pricing.countryIso,
    countryName: pricing.countryName,
    currency: pricing.currency,
    basePrice,
    vatEnabled: pricing.vatEnabled,
    vatPercentage: pricing.vatPercentage,
    taxName: pricing.taxName,
    vatAmount: pricing.vatAmount,
    finalPrice,
    freeListingLimitEnabled,
    freeListingLimitCount,
    countryStatus,
    isComingSoon,
    isSelectable,
    pricingTiers: (planObject.pricingTiers || []).map((tier, index) =>
      index === 0
        ? {
            ...tier,
            price: finalPrice,
            basePrice,
            vatEnabled: pricing.vatEnabled,
            vatPercentage: pricing.vatPercentage,
            taxName: pricing.taxName,
            vatAmount: pricing.vatAmount,
            finalPrice,
          }
        : tier,
    ),
  };
};

export const resolvePlanPriceForUser = ({ plan, user }) =>
  resolvePlanForCountry(plan, user?.countryIso).finalPrice;

export const assertPlanCountryActiveForUser = ({
  plan,
  user,
  allowNonBahrainFreeIndividual = false,
}) => {
  const resolvedPlan = resolvePlanForCountry(plan, user?.countryIso);

  if (
    allowNonBahrainFreeIndividual &&
    resolvedPlan.countryIso !== BAHRAIN_COUNTRY_ISO &&
    isIndividualListingPlan(resolvedPlan) &&
    resolvedPlan.countryStatus === "ACTIVE" &&
    resolvedPlan.finalPrice === 0
  ) {
    return resolvedPlan;
  }

  if (!resolvedPlan.isSelectable) {
    throw ApiError(
      403,
      `${resolvedPlan.planName || "This plan"} is coming soon in ${
        resolvedPlan.countryName || "your country"
      }`,
    );
  }

  return resolvedPlan;
};
