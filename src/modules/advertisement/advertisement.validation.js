import Joi from "joi";

import {
  ACTIVE_ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_DURATIONS,
} from "../advertisementSubscription/advertisementSubscription.constants.js";
import {
  ADVERTISEMENT_BUNDLE_CODES,
} from "../advertisementPromotion/advertisementPromotion.defaults.js";
import {
  ADVERTISEMENT_GCC_COUNTRY_ISOS,
} from "./advertisementBusiness.constants.js";

const mongoId = Joi.string().hex().length(24);
const paymentMethodSchema = Joi.string()
  .valid("card", "wallet", "bank")
  .default("card");
const useWalletBalanceSchema = Joi.boolean()
  .truthy("true")
  .falsy("false")
  .default(false);
const useDealerPlanBenefitSchema = Joi.boolean()
  .truthy("true")
  .falsy("false")
  .default(false);
const packageTypeSchema = Joi.string()
  .valid("INDIVIDUAL", "BUNDLE")
  .default("INDIVIDUAL");

const csvAdvertisementCategoriesSchema = Joi.string()
  .trim()
  .allow("", null)
  .custom((value, helpers) => {
    if (!value) return value;

    const categories = String(value)
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const hasInvalidCategory = categories.some(
      (category) => !ACTIVE_ADVERTISEMENT_CATEGORIES.includes(category),
    );

    return hasInvalidCategory ? helpers.error("any.only") : value;
  }, "advertisement category csv validation");

// `details` arrives as a JSON string over multipart/form-data, so parse
// it first, then validate its shape. Falls back to {} when not sent.
const advertisementDetailsSchema = Joi.alternatives()
  .try(
    Joi.object({
      businessName: Joi.string().trim().max(120).allow("", null).default(""),
      businessCategoryCode: Joi.string()
        .trim()
        .allow("", null)
        .default(""),
      businessCategoryLabelSnapshot: Joi.string().trim().max(120).allow("", null).default(""),
      countryIso: Joi.string()
        .trim()
        .uppercase()
        .valid(...ADVERTISEMENT_GCC_COUNTRY_ISOS)
        .allow("", null)
        .default(""),
      countryNameSnapshot: Joi.string().trim().max(120).allow("", null).default(""),
      callPhone: Joi.string().trim().max(30).allow("", null).default(""),
      whatsappPhone: Joi.string().trim().max(30).allow("", null).default(""),
      tagline: Joi.string().trim().max(160).allow("", null).default(""),
      phones: Joi.array().items(Joi.string().trim()).default([]),
      website: Joi.string().trim().allow("", null).default(""),
      email: Joi.string().trim().email({ tlds: false }).allow("", null).default(""),
    }),
    Joi.string()
      .allow("", null)
      .custom((value, helpers) => {
        if (!value) return {};

        try {
          return JSON.parse(value);
        } catch {
          return helpers.error("any.invalid");
        }
      }, "JSON parse"),
  )
  .default({});

const bundleSlotSchema = Joi.object({
  slotIndex: Joi.number().integer().min(1).required(),
  category: Joi.string().valid(...ACTIVE_ADVERTISEMENT_CATEGORIES).required(),
  name: Joi.string().trim().max(120).allow("", null).default(""),
  redirectTo: Joi.string()
    .trim()
    .max(2048)
    .allow("", null)
    .default(""),
  details: advertisementDetailsSchema,
  isComplete: Joi.boolean().truthy("true").falsy("false").default(false),
});

const bundleSlotsSchema = Joi.alternatives()
  .try(
    Joi.array().items(bundleSlotSchema).default([]),
    Joi.string()
      .allow("", null)
      .custom((value, helpers) => {
        if (!value) return [];

        try {
          const parsed = JSON.parse(value);
          const { error, value: validated } = Joi.array()
            .items(bundleSlotSchema)
            .validate(parsed, { stripUnknown: true });

          return error ? helpers.error("any.invalid") : validated;
        } catch {
          return helpers.error("any.invalid");
        }
      }, "bundle slots JSON parse"),
  )
  .default([]);

export const advertisementIdParamSchema = Joi.object({
  advertisementId: mongoId.required(),
});

export const advertisementBehalfUserParamSchema = Joi.object({
  userId: mongoId.required(),
});

export const advertisementBehalfDealerSearchQuerySchema = Joi.object({
  search: Joi.string().trim().allow("", null).default(""),
  country: Joi.string().trim().uppercase().length(2).allow("", null),
  limit: Joi.number().integer().min(1).max(20).default(8),
});

export const advertisementListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().trim().allow("", null).default(""),
  country: Joi.string().trim().uppercase().length(2).allow("", null),
  countryIso: Joi.string().trim().uppercase().length(2).allow("", null),
  createdByUser: mongoId.allow("", null),
  category: Joi.string()
    .valid(...ACTIVE_ADVERTISEMENT_CATEGORIES)
    .allow("", null),
  status: Joi.string()
    .valid("PENDING", "APPROVED", "REJECTED", "ACTIVE", "INACTIVE", "EXPIRED")
    .allow("", null),
});

export const userAdvertisementListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  lang: Joi.string().valid("en", "ar").optional(),
  search: Joi.string().trim().allow("", null).default(""),
  category: Joi.string()
    .valid(...ACTIVE_ADVERTISEMENT_CATEGORIES)
    .allow("", null),
  status: Joi.string()
    .valid("DRAFT", "PENDING", "APPROVED", "REJECTED", "ACTIVE", "INACTIVE", "EXPIRED")
    .allow("", null),
});

export const publicAdvertisementListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  lang: Joi.string().valid("en", "ar").optional(),
  category: csvAdvertisementCategoriesSchema,
  countryIso: Joi.string().trim().uppercase().length(2).allow("", null),
  country: Joi.string().trim().uppercase().length(2).allow("", null),
  createdByUser: mongoId.allow("", null),
  search: Joi.string().trim().max(120).allow("", null).default(""),
  businessCategoryCode: Joi.string().trim().max(1000).allow("", null).default(""),
  random: Joi.boolean().truthy("true").falsy("false").default(false),
  status: Joi.any().forbidden().messages({
    "any.unknown": "Public advertisements always use ACTIVE status",
  }),
});

export const advertisementClickSchema = Joi.object({
  action: Joi.string()
    .trim()
    .uppercase()
    .valid("CALL", "WHATSAPP", "REDIRECT")
    .required(),
});

export const createAdvertisementSchema = Joi.object({
  behalfUserId: mongoId.allow("", null),

  behalfUserType: Joi.string()
    .valid("NORMAL_USER", "DEALER")
    .allow("", null),

  name: Joi.string().trim().min(2).max(120).required(),

  category: Joi.string()
    .valid(...ACTIVE_ADVERTISEMENT_CATEGORIES)
    .when("packageType", {
      is: "BUNDLE",
      then: Joi.allow("", null),
      otherwise: Joi.required(),
    }),

  packageType: packageTypeSchema,

  bundleCode: Joi.string()
    .valid(...ADVERTISEMENT_BUNDLE_CODES)
    .when("packageType", {
      is: "BUNDLE",
      then: Joi.required(),
      otherwise: Joi.allow("", null),
    }),

  redirectTo: Joi.string()
    .trim()
    .uri({ scheme: ["http", "https"], allowRelative: false })
    .allow("", null)
    .default(""),

  durationDays: Joi.number()
    .integer()
    .valid(...ADVERTISEMENT_DURATIONS)
    .when("packageType", {
      is: "BUNDLE",
      then: Joi.allow(null),
      otherwise: Joi.required(),
    }),

  status: Joi.string()
    .valid("PENDING", "ACTIVE", "INACTIVE")
    .default("PENDING"),

  paymentMethod: paymentMethodSchema,
  useWalletBalance: useWalletBalanceSchema,
  useDealerPlanBenefit: useDealerPlanBenefitSchema,

  details: advertisementDetailsSchema,
  bundleSlots: bundleSlotsSchema,
});

export const saveAdvertisementDraftSchema = Joi.object({
  name: Joi.string().trim().max(120).allow("", null).default(""),

  category: Joi.string()
    .valid(...ACTIVE_ADVERTISEMENT_CATEGORIES)
    .allow("", null),

  packageType: packageTypeSchema,

  bundleCode: Joi.string()
    .valid(...ADVERTISEMENT_BUNDLE_CODES)
    .allow("", null),

  redirectTo: Joi.string()
    .trim()
    .max(2048)
    .allow("", null)
    .default(""),

  durationDays: Joi.number()
    .integer()
    .valid(...ADVERTISEMENT_DURATIONS)
    .allow(null),

  currentStep: Joi.number().integer().min(1).max(6).default(1),

  details: advertisementDetailsSchema,
  bundleSlots: bundleSlotsSchema,
});

export const updateAdvertisementSchema = Joi.object({
  name: Joi.string().trim().min(2).max(120),

  category: Joi.string().valid(...ACTIVE_ADVERTISEMENT_CATEGORIES),

  redirectTo: Joi.string()
    .trim()
    .uri({ scheme: ["http", "https"], allowRelative: false })
    .allow("", null),

  durationDays: Joi.number()
    .integer()
    .valid(...ADVERTISEMENT_DURATIONS),

  status: Joi.string().valid("PENDING", "APPROVED", "REJECTED", "ACTIVE", "INACTIVE", "EXPIRED"),

  paymentStatus: Joi.string().valid("PENDING", "PAID", "FAILED"),

  details: advertisementDetailsSchema,
}).min(1);

export const rejectAdvertisementSchema = Joi.object({
  rejectionReason: Joi.string().trim().min(3).max(500).required(),
  rejectionRemark: Joi.string().trim().min(5).max(1000).required(),
});
