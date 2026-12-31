import Joi from "joi";

import {
  ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_DURATIONS,
} from "./advertisementSubscription.constants.js";

const mongoId = Joi.string().hex().length(24);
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
  durationDays: Joi.number()
    .integer()
    .valid(...ADVERTISEMENT_DURATIONS)
    .required(),

  price: Joi.number().min(0).required(),

  isMostPopular: Joi.boolean().default(false),
});

const countryPricingSchema = Joi.object({
  countryIso: Joi.string()
    .trim()
    .uppercase()
    .valid(...countryIsoValues)
    .required(),
  countryName: Joi.string().trim().allow(""),
  currency: Joi.string().trim().uppercase().length(3).required(),
  pricingTiers: Joi.array()
    .items(pricingTierSchema)
    .length(ADVERTISEMENT_DURATIONS.length)
    .required(),
  vatEnabled: Joi.boolean(),
  vatPercentage: Joi.number().min(0),
  taxName: Joi.string().trim().max(40).allow(""),
  status: Joi.string().valid(...countryStatusValues).default("COMING_SOON"),
});

export const advertisementSubscriptionIdParamSchema = Joi.object({
  advertisementSubscriptionId: mongoId.required(),
});

export const createAdvertisementSubscriptionSchema = Joi.object({
  category: Joi.string()
    .valid(...ADVERTISEMENT_CATEGORIES)
    .required(),

  pricingTiers: Joi.array()
    .items(pricingTierSchema)
    .length(ADVERTISEMENT_DURATIONS.length)
    .required(),

  status: Joi.string().valid("ACTIVE", "INACTIVE").default("ACTIVE"),

  isMostPopular: Joi.boolean().default(false),

  countryPricing: Joi.array()
    .items(countryPricingSchema)
    .unique((a, b) => a.countryIso === b.countryIso),
});

export const updateAdvertisementSubscriptionSchema = Joi.object({
  pricingTiers: Joi.array()
    .items(pricingTierSchema)
    .length(ADVERTISEMENT_DURATIONS.length),

  status: Joi.string().valid("ACTIVE", "INACTIVE"),

  isMostPopular: Joi.boolean(),

  countryPricing: Joi.array()
    .items(countryPricingSchema)
    .unique((a, b) => a.countryIso === b.countryIso),
}).min(1);
