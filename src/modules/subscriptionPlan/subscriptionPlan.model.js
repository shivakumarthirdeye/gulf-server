// [SERVER] /Users/personal/Desktop/Gulf-server/gulf-server/src/modules/subscriptionPlan/subscriptionPlan.model.js
import mongoose from "mongoose";
import {
  PLAN_COUNTRY_STATUSES,
  SUPPORTED_PLAN_COUNTRY_ISOS,
  getCurrencyForCountry,
  getCountryName,
  normalizeCountryIso,
  roundMoney,
} from "./subscriptionPlan.countryPricing.js";

const PLAN_TYPES = [
  "INDIVIDUAL_LISTING",
  "BULK_LISTING",
  "BUSINESS_SHOWCASE",
  "ADVERTISEMENT",
];

const PRICING_GROUPS = [
  "CARS_MOTORBIKES",
  "COMMERCIAL_VEHICLES",
  "HEAVY_EQUIPMENT",
  "BULK_LISTING",
  "BUSINESS_SHOWCASE",
  "ADVERTISEMENT",
];

const APPLICABLE_CATEGORIES = [
  "CARS",
  "MOTORBIKES",
  "BUGGY",
  "SPECIAL_NUMBERS",
  "COMMERCIAL_VEHICLES",
  "HEAVY_EQUIPMENT",
  "CARAVAN",
];

const derivePlanType = (category) => {
  if (category === "BULK_LISTING") return "BULK_LISTING";
  if (category === "BUSINESS_PAGE") return "BUSINESS_SHOWCASE";
  if (category === "ADVERTISEMENT") return "ADVERTISEMENT";
  return "INDIVIDUAL_LISTING";
};

const derivePricingGroup = (category) => {
  if (category === "COMMERCIAL_VEHICLES") return "COMMERCIAL_VEHICLES";
  if (category === "HEAVY_EQUIPMENT") return "HEAVY_EQUIPMENT";
  if (category === "BULK_LISTING") return "BULK_LISTING";
  if (category === "BUSINESS_PAGE") return "BUSINESS_SHOWCASE";
  if (category === "ADVERTISEMENT") return "ADVERTISEMENT";
  return "CARS_MOTORBIKES";
};

const deriveApplicableCategories = (category) => {
  if (category === "COMMERCIAL_VEHICLES") return ["COMMERCIAL_VEHICLES"];
  if (category === "HEAVY_EQUIPMENT") return ["HEAVY_EQUIPMENT", "CARAVAN"];
  if (category === "BULK_LISTING") {
    return ["CARS", "MOTORBIKES", "COMMERCIAL_VEHICLES"];
  }
  if (category === "BUSINESS_PAGE" || category === "ADVERTISEMENT") return [];
  return ["CARS", "MOTORBIKES", "BUGGY", "SPECIAL_NUMBERS"];
};

const canHaveActiveListingCount = (plan) =>
  (!plan.isAddOn && ["BULK_LISTING", "BUSINESS_PAGE"].includes(plan.category)) ||
  (plan.isAddOn && plan.category === "BULK_LISTING" && plan.promotionType === "BUMP_TO_TOP");

const canHaveAdSpaces = (plan) =>
  !plan.isAddOn && ["BUSINESS_PAGE", "ADVERTISEMENT"].includes(plan.category);

const pricingTierSchema = new mongoose.Schema(
  {
    durationDays: {
      type: Number,
      required: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    basePrice: {
      type: Number,
      min: 0,
      default: null,
    },
    vatEnabled: {
      type: Boolean,
      default: false,
    },
    vatPercentage: {
      type: Number,
      min: 0,
      default: 0,
    },
    taxName: {
      type: String,
      trim: true,
      default: "VAT",
    },
    vatAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    finalPrice: {
      type: Number,
      min: 0,
      default: null,
    },
  },
  { _id: false }
);

const countryPricingSchema = new mongoose.Schema(
  {
    countryIso: {
      type: String,
      enum: SUPPORTED_PLAN_COUNTRY_ISOS,
      required: true,
      uppercase: true,
      trim: true,
    },
    countryName: {
      type: String,
      trim: true,
      default: "",
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    basePrice: {
      type: Number,
      min: 0,
      default: null,
    },
    vatEnabled: {
      type: Boolean,
      default: false,
    },
    vatPercentage: {
      type: Number,
      min: 0,
      default: 0,
    },
    taxName: {
      type: String,
      trim: true,
      default: "VAT",
    },
    vatAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    finalPrice: {
      type: Number,
      min: 0,
      default: null,
    },
    status: {
      type: String,
      enum: PLAN_COUNTRY_STATUSES,
      default: "COMING_SOON",
      index: true,
    },
    freeListingLimitEnabled: {
      type: Boolean,
      default: null,
    },
    freeListingLimitCount: {
      type: Number,
      min: 1,
      default: null,
    },
  },
  { _id: false }
);

const subscriptionPlanSchema = new mongoose.Schema(
  {
    planName: {
      type: String,
      required: true,
      trim: true,
    },

    planNameNormalized: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },

    category: {
      type: String,
      enum: [
        "CARS_BIKES",
        "COMMERCIAL_VEHICLES",
        "HEAVY_EQUIPMENT",
        "BULK_LISTING",
        "BUSINESS_PAGE",
        "ADVERTISEMENT",
      ],
      required: true,
    },

    planType: {
      type: String,
      enum: PLAN_TYPES,
      default: null,
      index: true,
    },

    pricingGroup: {
      type: String,
      enum: PRICING_GROUPS,
      default: null,
      index: true,
    },

    applicableCategories: {
      type: [String],
      enum: APPLICABLE_CATEGORIES,
      default: [],
    },

    isAddOn: {
      type: Boolean,
      default: false,
    },

    promotionType: {
      type: String,
      enum: ["NONE", "FEATURED_LISTING", "BUMP_TO_TOP", "HOMEPAGE_FEATURED", "FEATURED_DEALER"],
      default: "NONE",
    },

    listingDuration: {
      type: String,
      default: null,
    },

    themeColor: {
      type: String,
      trim: true,
      default: "",
    },

    maxPhotos: {
      type: Number,
      default: null,
    },

    maxVideos: {
      type: Number,
      default: null,
    },

    activeListingCount: {
      type: Number,
      default: null,
    },

    listingLimit: {
      type: Number,
      default: null,
    },

    minimumActiveVehicles: {
      type: Number,
      default: null,
    },

    homepageBanner: {
      type: Number,
      default: null,
    },

    listingBanner: {
      type: Number,
      default: null,
    },

    smallAdsSpace: {
      type: Number,
      default: null,
    },

    // --- Compare Plans table capabilities (added for dynamic comparison) ---

    hasVehicleVideo: {
      type: Boolean,
      default: false,
    },

    visibility: {
      type: String,
      enum: ["Standard", "Better", "Higher", "Highest"],
      default: "Standard",
    },

    hasFeaturedListing: {
      type: Boolean,
      default: false,
    },

    hasAutomaticListingRefresh: {
      type: Boolean,
      default: false,
    },

    hasWhatsappPhoneEnquiries: {
      type: Boolean,
      default: true,
    },

    requiresAdminApproval: {
      type: Boolean,
      default: true,
    },

    features: {
      type: [String],
      default: [],
    },

    businessFeatures: {
      dedicatedBusinessPage: { type: Boolean, default: false },
      logoCoverBusinessDetails: { type: Boolean, default: false },
      addressMapBusinessHours: { type: Boolean, default: false },
      dealerIdentityBadge: { type: Boolean, default: false },
      clickableCompanyName: { type: Boolean, default: false },
      websiteLink: { type: Boolean, default: false },
      socialMediaLinks: { type: Boolean, default: false },
    },

    basePrice: {
      type: Number,
      min: 0,
      default: null,
    },

    vatEnabled: {
      type: Boolean,
      default: false,
    },

    vatPercentage: {
      type: Number,
      min: 0,
      default: 0,
    },
    taxName: {
      type: String,
      trim: true,
      default: "VAT",
    },

    vatAmount: {
      type: Number,
      min: 0,
      default: 0,
    },

    finalPrice: {
      type: Number,
      min: 0,
      default: null,
    },

    isMostPopular: {
      type: Boolean,
      default: false,
      index: true,
    },

    displayOrder: {
      type: Number,
      default: 0,
      index: true,
    },

    launchOfferEnabled: {
      type: Boolean,
      default: false,
    },

    launchOfferLabel: {
      type: String,
      trim: true,
      default: "Launch Offer",
    },

    launchOfferFreeMonths: {
      type: Number,
      min: 0,
      default: 0,
    },

    launchOfferFirstPurchaseOnly: {
      type: Boolean,
      default: true,
    },

    pricingTiers: {
      type: [pricingTierSchema],
      required: true,
      validate: {
        validator: (tiers) => Array.isArray(tiers) && tiers.length > 0,
        message: "At least one pricing tier is required",
      },
    },

    countryPricing: {
      type: [countryPricingSchema],
      default: [],
      validate: {
        validator: (entries) => {
          if (!Array.isArray(entries)) return true;
          const countries = entries.map((entry) => normalizeCountryIso(entry.countryIso));
          return new Set(countries).size === countries.length;
        },
        message: "Country pricing must contain only one entry per country",
      },
    },

    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
    },

    translations: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);
subscriptionPlanSchema.index(
  { planNameNormalized: 1, category: 1 },
  { unique: true }
);
subscriptionPlanSchema.index({ planType: 1, pricingGroup: 1, status: 1, displayOrder: 1 });
subscriptionPlanSchema.index({ "countryPricing.countryIso": 1, "countryPricing.status": 1 });

subscriptionPlanSchema.pre("validate", function () {
  if (this.planName) {
    this.planNameNormalized = this.planName
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "");
  }

  this.planType = this.planType || derivePlanType(this.category);
  this.pricingGroup = this.pricingGroup || derivePricingGroup(this.category);

  if (!Array.isArray(this.applicableCategories) || this.applicableCategories.length === 0) {
    this.applicableCategories = deriveApplicableCategories(this.category);
  }

  if (this.listingLimit === null || this.listingLimit === undefined) {
    this.listingLimit = this.activeListingCount ?? null;
  }

  if (!canHaveActiveListingCount(this)) {
    this.activeListingCount = null;
    this.listingLimit = null;
    this.minimumActiveVehicles = null;
  } else if (this.listingLimit === null || this.listingLimit === undefined) {
    this.listingLimit = this.activeListingCount ?? null;
  }

  if (this.category !== "BULK_LISTING" || this.isAddOn) {
    this.minimumActiveVehicles = null;
  }

  if (!canHaveAdSpaces(this)) {
    this.homepageBanner = null;
    this.listingBanner = null;
    this.smallAdsSpace = null;
  }

  const firstTier = this.pricingTiers?.[0];
  const providedBasePrice = this.basePrice ?? firstTier?.basePrice ?? firstTier?.price ?? 0;
  const basePrice = roundMoney(providedBasePrice);
  const isFreePlan = basePrice <= 0;
  const vatEnabled = isFreePlan ? false : Boolean(this.vatEnabled);
  const vatPercentage = vatEnabled ? Number(this.vatPercentage || 0) : 0;
  const taxName = String(this.taxName || "VAT").trim() || "VAT";
  const vatAmount = vatEnabled ? roundMoney(basePrice * (vatPercentage / 100)) : 0;
  const finalPrice = roundMoney(basePrice + vatAmount);

  this.basePrice = basePrice;
  this.vatEnabled = vatEnabled;
  this.vatPercentage = vatPercentage;
  this.taxName = taxName;
  this.vatAmount = vatAmount;
  this.finalPrice = finalPrice;

  this.pricingTiers = (this.pricingTiers || []).map((tier, index) => {
    const tierObject = tier.toObject?.() || tier;
    const tierBasePrice = roundMoney(tier.basePrice ?? tier.price ?? (index === 0 ? basePrice : 0));
    const tierVatEnabled = tierBasePrice <= 0 ? false : Boolean(tier.vatEnabled ?? vatEnabled);
    const tierVatPercentage = tierVatEnabled
      ? Number(tier.vatPercentage ?? vatPercentage ?? 0)
      : 0;
    const tierVatAmount = tierVatEnabled
      ? roundMoney(tierBasePrice * (tierVatPercentage / 100))
      : 0;
    const tierFinalPrice = roundMoney(tierBasePrice + tierVatAmount);

    return {
      ...tierObject,
      price: tierFinalPrice,
      basePrice: tierBasePrice,
      vatEnabled: tierVatEnabled,
      vatPercentage: tierVatPercentage,
      taxName: String(tierObject.taxName || taxName).trim() || taxName,
      vatAmount: tierVatAmount,
      finalPrice: tierFinalPrice,
    };
  });

  this.countryPricing = (this.countryPricing || []).map((entry) => {
    const entryObject = entry.toObject?.() || entry;
    const countryIso = normalizeCountryIso(entryObject.countryIso);
    const currency = String(entryObject.currency || getCurrencyForCountry(countryIso))
      .trim()
      .toUpperCase();
    const countryBasePrice =
      entryObject.basePrice === null || entryObject.basePrice === undefined
        ? null
        : roundMoney(entryObject.basePrice);
    const countryVatEnabled = Number(countryBasePrice || 0) > 0 && Boolean(entryObject.vatEnabled);
    const countryVatPercentage = countryVatEnabled ? Number(entryObject.vatPercentage || 0) : 0;
    const countryTaxName = String(entryObject.taxName || taxName).trim() || taxName;
    const countryVatAmount = countryVatEnabled
      ? roundMoney(Number(countryBasePrice || 0) * (countryVatPercentage / 100))
      : 0;
    const countryFinalPrice =
      countryBasePrice === null
        ? null
        : roundMoney(Number(countryBasePrice || 0) + countryVatAmount);

    return {
      ...entryObject,
      countryIso,
      countryName: entryObject.countryName || getCountryName(countryIso),
      currency,
      basePrice: countryBasePrice,
      vatEnabled: countryVatEnabled,
      vatPercentage: countryVatPercentage,
      taxName: countryTaxName,
      vatAmount: countryVatAmount,
      finalPrice: countryFinalPrice,
      status: entryObject.status || "COMING_SOON",
      freeListingLimitEnabled:
        entryObject.freeListingLimitEnabled === null ||
        entryObject.freeListingLimitEnabled === undefined
          ? null
          : Boolean(entryObject.freeListingLimitEnabled),
      freeListingLimitCount:
        entryObject.freeListingLimitCount === null ||
        entryObject.freeListingLimitCount === undefined ||
        entryObject.freeListingLimitCount === ""
          ? null
          : Math.max(1, Number(entryObject.freeListingLimitCount) || 1),
    };
  });
});
const SubscriptionPlan = mongoose.model(
  "SubscriptionPlan",
  subscriptionPlanSchema
);

export default SubscriptionPlan;
