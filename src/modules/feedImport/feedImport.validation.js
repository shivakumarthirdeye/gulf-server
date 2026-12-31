import Joi from "joi";

import { FEED_VISIBILITY, MAX_PHOTOS_LIMIT, SUPPORTED_FEED_COUNTRIES } from "./feedImport.config.js";

const countries = Object.keys(SUPPORTED_FEED_COUNTRIES);

const base = {
  name: Joi.string().trim().min(2).max(120),
  url: Joi.string().trim().uri({ scheme: ["https"] }).max(500)
    .messages({ "string.uriCustomScheme": "Feed URL must start with https://" }),
  country: Joi.string().trim().uppercase().valid(...countries),
  currency: Joi.string().trim().uppercase().pattern(/^[A-Z]{3}$/),
  dealerEmail: Joi.string().trim().lowercase().email(),
  enabled: Joi.boolean(),
  syncIntervalHours: Joi.number().integer().min(1).max(168),
  maxPhotos: Joi.number().integer().min(1).max(MAX_PHOTOS_LIMIT),
  governorate: Joi.string().trim().max(120).allow(""),
  city: Joi.string().trim().max(120).allow(""),
};

// Only an update may change visibility; a new feed always starts HIDDEN (test mode).
const visibility = Joi.string().trim().uppercase().valid(...Object.values(FEED_VISIBILITY));

export const createFeedSourceSchema = Joi.object({
  ...base,
  name: base.name.required(),
  url: base.url.required(),
  country: base.country.required(),
  dealerEmail: base.dealerEmail.required(),
  enabled: base.enabled.default(false),
  syncIntervalHours: base.syncIntervalHours.default(6),
  maxPhotos: base.maxPhotos.default(30),
  visibility: Joi.forbidden(),
});

export const updateFeedSourceSchema = Joi.object({ ...base, visibility }).min(1);

export const feedSourceIdParamsSchema = Joi.object({
  id: Joi.string().hex().length(24).required(),
});
