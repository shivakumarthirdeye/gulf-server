import Joi from "joi";
import mongoose from "mongoose";
import {
  MIDDLE_EAST_COUNTRY_CODES,
  MIDDLE_EAST_COUNTRY_ISOS,
} from "../../../constant/user.constants.js";

const objectId = Joi.string()
  .trim()
  .custom((value, helpers) => {
    if (!mongoose.Types.ObjectId.isValid(value)) {
      return helpers.error("objectId.invalid");
    }
    return value;
  })
  .messages({ "objectId.invalid": "{{#label}} is invalid" });

export const listingLeadParamSchema = Joi.object({
  listingId: objectId.required().messages({
    "any.required": "Listing id is required",
  }),
});

export const sellerLeadParamSchema = Joi.object({
  sellerId: objectId.required().messages({
    "any.required": "Seller id is required",
  }),
});

export const createLeadSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required().messages({
    "any.required": "Full name is required",
    "string.min": "Full name must be at least 2 characters",
  }),
  email: Joi.string().trim().email().max(160).allow("", null),
  countryIso: Joi.string()
    .trim()
    .uppercase()
    .valid(...MIDDLE_EAST_COUNTRY_ISOS)
    .required()
    .messages({
      "any.required": "Country is required",
      "any.only": "Please select a supported country",
    }),
  countryCode: Joi.string()
    .trim()
    .valid(...MIDDLE_EAST_COUNTRY_CODES)
    .required()
    .messages({
      "any.required": "Country code is required",
      "any.only": "Please select a supported country code",
    }),
  phone: Joi.string().trim().min(5).max(20).required().messages({
    "any.required": "Phone number is required",
  }),
  city: Joi.string().trim().max(80).required().messages({
    "any.required": "City is required",
    "string.empty": "City is required",
  }),
  message: Joi.string().trim().max(500).allow("", null),
});

export const leadListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(50),
  search: Joi.string().trim().max(120).allow(""),
  listingId: objectId,
  country: Joi.string().trim().allow("", "ALL"),
  lang: Joi.string().valid("en", "ar").optional(),
});

export const adminLeadAnalyticsQuerySchema = Joi.object({
  country: Joi.string().trim().allow("", "ALL"),
});
