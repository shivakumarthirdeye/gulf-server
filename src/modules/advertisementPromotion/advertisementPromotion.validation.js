import Joi from "joi";

import {
  ADVERTISEMENT_CATEGORIES,
} from "../advertisementSubscription/advertisementSubscription.constants.js";
import {
  ADVERTISEMENT_BUNDLE_STATUSES,
} from "./advertisementPromotion.defaults.js";
import {
  SUPPORTED_PLAN_COUNTRY_ISOS,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";

const mongoId = Joi.string().hex().length(24);

const bundleItemSchema = Joi.object({
  category: Joi.string()
    .valid(...ADVERTISEMENT_CATEGORIES)
    .required(),
  quantity: Joi.number().integer().min(1).required(),
});

export const advertisementPromotionSettingsQuerySchema = Joi.object({
  country: Joi.string()
    .trim()
    .uppercase()
    .valid(...SUPPORTED_PLAN_COUNTRY_ISOS)
    .default("BH"),
});

export const advertisementPromotionBundleParamSchema = Joi.object({
  bundleId: mongoId.required(),
});

export const updateAdvertisementPromotionBundleSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100),
  description: Joi.string().trim().max(240).allow(""),
  baseDurationDays: Joi.number()
    .integer()
    .valid(30),
  items: Joi.array().items(bundleItemSchema).min(1),
  bundlePrice: Joi.number().min(0),
  status: Joi.string().valid(...ADVERTISEMENT_BUNDLE_STATUSES),
  displayOrder: Joi.number().integer().min(0),
  isBestValue: Joi.boolean(),
}).min(1);

export const updateAdvertisementLaunchOfferSchema = Joi.object({
  enabled: Joi.boolean().required(),
  title: Joi.string().trim().min(2).max(160).required(),
  description: Joi.string().trim().max(240).allow("").default(""),
  freeAdditionalDays: Joi.number().integer().min(0).required(),
  validFrom: Joi.date().allow(null),
  validUntil: Joi.date().allow(null),
}).custom((value, helpers) => {
  if (
    value.validFrom &&
    value.validUntil &&
    new Date(value.validUntil) < new Date(value.validFrom)
  ) {
    return helpers.error("any.invalid", {
      message: "Offer validity end date must be after start date",
    });
  }

  return value;
}, "launch offer validity");
