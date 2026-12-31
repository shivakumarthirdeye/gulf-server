import Joi from "joi";
import { getCountryCallingCode } from "libphonenumber-js";

import {
  MIDDLE_EAST_COUNTRY_CODES,
  MIDDLE_EAST_COUNTRY_ISOS,
  MOBILE_NATIONAL_LENGTHS,
} from "../../../constant/user.constants.js";

const phoneRule = Joi.string()
  .trim()
  .min(6)
  .max(30)
  .custom((value, helpers) => {
    const payload = helpers.state.ancestors[0] || {};
    const countryIso = payload.countryIso;

    if (!countryIso) {
      return helpers.error("phone.country");
    }

    const phone = String(value || "").replace(/\D/g, "");
    const expectedLength = MOBILE_NATIONAL_LENGTHS[countryIso];

    if (!expectedLength || phone.length !== expectedLength) {
      return helpers.error("phone.invalid");
    }

    return phone;
  })
  .messages({
    "string.min": "Please provide a valid phone number",
    "string.max": "Phone number cannot exceed 30 characters",
    "phone.country": "Country is required before phone validation",
    "phone.invalid": "Phone number length does not match selected country",
  });

const countryIsoRule = Joi.string()
  .trim()
  .uppercase()
  .valid(...MIDDLE_EAST_COUNTRY_ISOS)
  .messages({
    "any.only": "Please select a supported Middle East country",
  });

const countryCodeRule = Joi.string()
  .valid(...MIDDLE_EAST_COUNTRY_CODES)
  .custom((value, helpers) => {
    const payload = helpers.state.ancestors[0] || {};
    const countryIso = payload.countryIso;

    if (!countryIso) {
      return helpers.error("countryCode.country");
    }

    const expectedCode = `+${getCountryCallingCode(countryIso)}`;

    if (value !== expectedCode) {
      return helpers.error("countryCode.mismatch");
    }

    return value;
  })
  .messages({
    "any.only": "Please select a supported Middle East country code",
    "countryCode.country": "Country is required before country code validation",
    "countryCode.mismatch": "Country code does not match selected country",
  });

export const updateUserProfileSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).messages({
    "string.min": "Full name must contain at least 2 characters",
    "string.max": "Full name cannot exceed 100 characters",
  }),

  email: Joi.string().trim().lowercase().email().messages({
    "string.email": "Please provide a valid email address",
  }),

  countryIso: countryIsoRule,

  countryCode: countryCodeRule,

  phone: phoneRule,

  nationality: Joi.string().trim().max(80).allow("").messages({
    "string.max": "Nationality cannot exceed 80 characters",
  }),

  preferredLanguage: Joi.string().trim().max(40).allow("").messages({
    "string.max": "Preferred language cannot exceed 40 characters",
  }),

  locationCity: Joi.string().trim().max(80).allow("").messages({
    "string.max": "City cannot exceed 80 characters",
  }),
}).custom((value, helpers) => {
    const isChangingPhone = value.phone !== undefined || value.countryCode !== undefined;

    if (isChangingPhone && (!value.phone || !value.countryIso || !value.countryCode)) {
      return helpers.error("profile.phoneSet");
    }

    return value;
  })
  .messages({
    "profile.phoneSet":
      "Country, country code and phone number are required when changing phone",
  });

export const updateUserCurrentLocationSchema = Joi.object({
  countryIso: countryIsoRule.required().messages({
    "any.required": "Country is required",
  }),
  countryCode: countryCodeRule.required().messages({
    "any.required": "Country code is required",
  }),
  city: Joi.string().trim().max(80).required().messages({
    "any.required": "City is required",
    "string.empty": "City is required",
    "string.max": "City cannot exceed 80 characters",
  }),
});

export const deleteMyAccountSchema = Joi.object({
  password: Joi.string().required().messages({
    "any.required": "Current password is required",
    "string.empty": "Current password is required",
  }),
  confirmationText: Joi.string().trim().valid("DELETE MY ACCOUNT").required().messages({
    "any.only": "Please type DELETE MY ACCOUNT to confirm account deletion",
    "any.required": "Delete confirmation is required",
    "string.empty": "Delete confirmation is required",
  }),
  reason: Joi.string().trim().max(500).allow("", null).default("").messages({
    "string.max": "Delete reason cannot exceed 500 characters",
  }),
});
