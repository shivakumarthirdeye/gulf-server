import Joi from "joi";
import ApiError from "../../utils/ApiError.js";

const categoryValues = [
  "CARS_BIKES",
  "COMMERCIAL_VEHICLES",
  "HEAVY_EQUIPMENT",
  "BULK_LISTING",
  "BUSINESS_PAGE",
  "ADVERTISEMENT",
];

const planTypeValues = [
  "INDIVIDUAL_LISTING",
  "BULK_LISTING",
  "BUSINESS_SHOWCASE",
  "ADVERTISEMENT",
];

const pricingGroupValues = [
  "CARS_MOTORBIKES",
  "COMMERCIAL_VEHICLES",
  "HEAVY_EQUIPMENT",
  "BULK_LISTING",
  "BUSINESS_SHOWCASE",
  "ADVERTISEMENT",
];

const applicableCategoryValues = [
  "CARS",
  "MOTORBIKES",
  "BUGGY",
  "SPECIAL_NUMBERS",
  "COMMERCIAL_VEHICLES",
  "HEAVY_EQUIPMENT",
  "CARAVAN",
];

const countryIsoValues = [
  "BH",
  "SA",
  "AE",
  "QA",
  "KW",
  "OM",
  "JO",
  "LB",
  "IQ",
  "PS",
  "YE",
  "EG",
  "TR",
];

const countryStatusValues = ["ACTIVE", "COMING_SOON", "INACTIVE"];

const pricingTierSchema = Joi.object({
  durationDays: Joi.number().integer().positive().required().messages({
    "number.base": "Duration days must be a number",
    "number.positive": "Duration days must be positive",
    "any.required": "Duration days is required",
  }),

  price: Joi.number().min(0).messages({
    "number.base": "Price must be a number",
    "number.min": "Price cannot be negative",
  }),

  basePrice: Joi.number().min(0),
  vatEnabled: Joi.boolean(),
  vatPercentage: Joi.number().min(0),
  taxName: Joi.string().trim().max(40).allow(""),
  vatAmount: Joi.number().min(0),
  finalPrice: Joi.number().min(0),
}).or("price", "basePrice", "finalPrice");

const countryPricingSchema = Joi.object({
  countryIso: Joi.string()
    .trim()
    .uppercase()
    .valid(...countryIsoValues)
    .required(),
  countryName: Joi.string().trim().allow(""),
  currency: Joi.string().trim().uppercase().length(3).required(),
  basePrice: Joi.number().min(0).allow(null),
  vatEnabled: Joi.boolean(),
  vatPercentage: Joi.number().min(0),
  taxName: Joi.string().trim().max(40).allow(""),
  vatAmount: Joi.number().min(0),
  finalPrice: Joi.number().min(0).allow(null),
  status: Joi.string()
    .valid(...countryStatusValues)
    .default("COMING_SOON"),
  freeListingLimitEnabled: Joi.boolean().allow(null),
  freeListingLimitCount: Joi.number().integer().min(1).allow(null),
});

const promotionTypeSchema = Joi.string().valid(
  "NONE",
  "FEATURED_LISTING",
  "BUMP_TO_TOP",
  "HOMEPAGE_FEATURED",
  "FEATURED_DEALER",
);

const businessFeaturesSchema = Joi.object({
  dedicatedBusinessPage: Joi.boolean(),
  logoCoverBusinessDetails: Joi.boolean(),
  addressMapBusinessHours: Joi.boolean(),
  dealerIdentityBadge: Joi.boolean(),
  clickableCompanyName: Joi.boolean(),
  websiteLink: Joi.boolean(),
  socialMediaLinks: Joi.boolean(),
});

const phaseOnePlanFields = {
  planType: Joi.string().valid(...planTypeValues),
  pricingGroup: Joi.string().valid(...pricingGroupValues),
  applicableCategories: Joi.array()
    .items(Joi.string().valid(...applicableCategoryValues))
    .unique(),
  listingLimit: Joi.number().integer().min(0).allow(null),
  minimumActiveVehicles: Joi.number().integer().min(0).allow(null),
  businessFeatures: businessFeaturesSchema,
  basePrice: Joi.number().min(0),
  vatEnabled: Joi.boolean(),
  vatPercentage: Joi.number().min(0),
  taxName: Joi.string().trim().max(40).allow(""),
  vatAmount: Joi.number().min(0),
  finalPrice: Joi.number().min(0),
  isMostPopular: Joi.boolean(),
  displayOrder: Joi.number().integer().min(0),
  launchOfferEnabled: Joi.boolean(),
  launchOfferLabel: Joi.string().trim().max(80).allow(""),
  launchOfferFreeMonths: Joi.number().integer().min(0),
  launchOfferFirstPurchaseOnly: Joi.boolean(),
  themeColor: Joi.string()
    .trim()
    .pattern(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/)
    .allow(""),
  countryPricing: Joi.array()
    .items(countryPricingSchema)
    .unique((a, b) => a.countryIso === b.countryIso),
};

export const createSubscriptionPlanSchema = Joi.object({
  planName: Joi.string().trim().min(2).max(100).required().messages({
    "string.empty": "Plan name is required",
    "string.min": "Plan name must contain at least 2 characters",
    "any.required": "Plan name is required",
  }),

  category: Joi.string()
    .valid(...categoryValues)
    .required()
    .messages({
      "any.only": "Invalid category",
      "any.required": "Category is required",
    }),

  isAddOn: Joi.boolean().default(false),

  promotionType: promotionTypeSchema.default("NONE"),

  ...phaseOnePlanFields,

  listingDuration: Joi.string().trim().allow(null, ""),

  maxPhotos: Joi.number().integer().min(0).allow(null),

  maxVideos: Joi.number().integer().min(0).allow(null),

  activeListingCount: Joi.number().integer().min(0).allow(null),

  homepageBanner: Joi.number().integer().min(0).allow(null),

  listingBanner: Joi.number().integer().min(0).allow(null),

  smallAdsSpace: Joi.number().integer().min(0).allow(null),

  features: Joi.array().items(Joi.string().trim().min(1).max(200)).default([]),

  pricingTiers: Joi.array().items(pricingTierSchema).min(1).required().messages({
    "array.min": "At least one pricing tier is required",
    "any.required": "Pricing tiers are required",
  }),

  status: Joi.string().valid("ACTIVE", "INACTIVE").default("ACTIVE"),
});

export const updateSubscriptionPlanSchema = Joi.object({
  planName: Joi.string().trim().min(2).max(100),
  ...phaseOnePlanFields,
  listingDuration: Joi.string().trim().allow(null, ""),
  maxPhotos: Joi.number().integer().min(0).allow(null),
  maxVideos: Joi.number().integer().min(0).allow(null),
  activeListingCount: Joi.number().integer().min(0).allow(null),
  homepageBanner: Joi.number().integer().min(0).allow(null),
  listingBanner: Joi.number().integer().min(0).allow(null),
  smallAdsSpace: Joi.number().integer().min(0).allow(null),
  features: Joi.array().items(Joi.string().trim().min(1).max(200)),
  promotionType: promotionTypeSchema,
  pricingTiers: Joi.array().items(pricingTierSchema).min(1),
  status: Joi.string().valid("ACTIVE", "INACTIVE"),
}).min(1);

export const bulkUpdateSubscriptionPlansSchema = Joi.object({
  plans: Joi.array()
    .items(
      Joi.object({
        id: Joi.string().hex().length(24).required().messages({
          "string.hex": "Invalid plan id",
          "string.length": "Invalid plan id",
          "any.required": "Plan id is required",
        }),
        planName: Joi.string().trim().min(2).max(100),
        ...phaseOnePlanFields,
        listingDuration: Joi.string().trim().allow(null, ""),
        maxPhotos: Joi.number().integer().min(0).allow(null),
        maxVideos: Joi.number().integer().min(0).allow(null),
        activeListingCount: Joi.number().integer().min(0).allow(null),
        homepageBanner: Joi.number().integer().min(0).allow(null),
        listingBanner: Joi.number().integer().min(0).allow(null),
        smallAdsSpace: Joi.number().integer().min(0).allow(null),
        features: Joi.array().items(Joi.string().trim().min(1).max(200)),
        promotionType: promotionTypeSchema,
        status: Joi.string().valid("ACTIVE", "INACTIVE"),
        pricingTiers: Joi.array().items(pricingTierSchema).min(1),
      })
    )
    .min(1)
    .required()
    .messages({
      "array.min": "At least one plan is required",
      "any.required": "Plans array is required",
    }),
});

export const categoryQuerySchema = Joi.object({
  category: Joi.string()
    .valid(...categoryValues)
    .required()
    .messages({
      "any.only": "Invalid category",
      "any.required": "Category query param is required",
    }),
  lang: Joi.string().valid("en", "ar").optional(),
  country: Joi.string()
    .trim()
    .uppercase()
    .valid(...countryIsoValues)
    .optional(),
});

export const subscriptionHistoryQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

export const validateBody = (schema) => {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (error) {
      const message = error.details.map((d) => d.message).join(", ");
      return next(ApiError(400, message));
    }

    req.body = value;
    next();
  };
};

export const validateQuery = (schema) => {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.query, {
      abortEarly: false,
      stripUnknown: true,
    });

    if (error) {
      const message = error.details.map((d) => d.message).join(", ");
      return next(ApiError(400, message));
    }

    Object.keys(req.query).forEach((key) => delete req.query[key]);
    Object.assign(req.query, value);

    next();
  };
};

export const bulkDeleteSubscriptionPlansSchema = Joi.object({
  ids: Joi.array()
    .items(
      Joi.string().hex().length(24).messages({
        "string.hex": "Invalid plan id",
        "string.length": "Invalid plan id",
      })
    )
    .min(1)
    .required()
    .messages({
      "array.min": "At least one plan id is required",
      "any.required": "Plan ids are required",
    }),
});
