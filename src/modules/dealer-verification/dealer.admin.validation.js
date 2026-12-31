// src/modules/dealer/dealer.admin.validation.js
import Joi from "joi";
import { MOBILE_NATIONAL_LENGTHS } from "../../../constant/user.constants.js";

const GCC_COUNTRY_ISOS = ["BH", "SA", "AE", "QA", "KW", "OM"];
const GCC_COUNTRY_CODES = ["+973", "+966", "+971", "+974", "+965", "+968"];
const GCC_COUNTRY_CODE_BY_ISO = {
  BH: "+973",
  SA: "+966",
  AE: "+971",
  QA: "+974",
  KW: "+965",
  OM: "+968",
};

const countryIsoRule = Joi.string().trim().uppercase().valid(...GCC_COUNTRY_ISOS).required();

const countryCodeRule = Joi.string()
  .trim()
  .valid(...GCC_COUNTRY_CODES)
  .custom((value, helpers) => {
    const payload = helpers.state.ancestors[0] || {};
    const countryIso = String(payload.countryIso || "").toUpperCase();

    if (countryIso && GCC_COUNTRY_CODE_BY_ISO[countryIso] !== value) {
      return helpers.error("countryCode.mismatch");
    }

    return value;
  })
  .required()
  .messages({
    "countryCode.mismatch": "Country code does not match selected country",
    "any.only": "Please select a supported GCC country code",
    "any.required": "Country code is required",
  });

const phoneRule = Joi.string()
  .trim()
  .min(6)
  .max(30)
  .custom((value, helpers) => {
    const payload = helpers.state.ancestors[0] || {};
    const countryIso = String(payload.countryIso || "").toUpperCase();
    const phone = String(value || "").replace(/\D/g, "");
    const expectedLength = MOBILE_NATIONAL_LENGTHS[countryIso];

    if (!expectedLength || phone.length !== expectedLength) {
      return helpers.error("phone.invalid");
    }

    return phone;
  })
  .required()
  .messages({
    "string.empty": "Phone number is required",
    "string.min": "Please provide a valid phone number",
    "string.max": "Phone number cannot exceed 30 characters",
    "phone.invalid": "Phone number length does not match selected country",
    "any.required": "Phone number is required",
  });

const businessPhoneRule = (required = false) => {
  let rule = Joi.string()
    .trim()
    .max(30)
    .custom((value, helpers) => {
      const rawValue = String(value || "").trim();
      const match = rawValue.match(/^(\+\d{1,4})\s*(\d+)$/);

      if (!match) {
        return helpers.error("phone.format");
      }

      const [, countryCode, phone] = match;
      const countryIso = Object.keys(GCC_COUNTRY_CODE_BY_ISO).find(
        (iso) => GCC_COUNTRY_CODE_BY_ISO[iso] === countryCode,
      );
      const expectedLength = MOBILE_NATIONAL_LENGTHS[countryIso];

      if (!expectedLength || phone.length !== expectedLength) {
        return helpers.error("phone.invalid");
      }

      return `${countryCode} ${phone}`;
    })
    .messages({
      "string.empty": "Phone number is required",
      "string.max": "Phone number cannot exceed 30 characters",
      "phone.format": "Phone number must include a supported GCC country code",
      "phone.invalid": "Phone number length does not match selected country",
      "any.required": "Phone number is required",
    });

  return required ? rule.required() : rule.allow("").optional();
};

export const reviewActionSchema = Joi.object({
  reason: Joi.string().required(),
  note: Joi.string().allow(""),
});

export const deleteAccountSchema = Joi.object({
  reason: Joi.string().required(),
  note: Joi.string().allow(""),
  forceDelete: Joi.boolean().optional(),
});

export const dealerListQuerySchema = Joi.object({
  status: Joi.string().trim().allow("", null),
  country: Joi.string().trim().allow("", "ALL", null),
  sort: Joi.string().trim().allow("", null),
});

export const dealerStatsQuerySchema = Joi.object({
  country: Joi.string().trim().allow("", "ALL", null),
});

export const dealerDetailQuerySchema = Joi.object({
  country: Joi.string().trim().allow("", "ALL", null),
});

export const adminDealerSendPhoneOtpSchema = Joi.object({
  countryIso: countryIsoRule,
  countryCode: countryCodeRule,
  phone: phoneRule,
});

export const adminDealerVerifyPhoneOtpSchema = Joi.object({
  countryIso: countryIsoRule,
  countryCode: countryCodeRule,
  phone: phoneRule,
  otp: Joi.string().pattern(/^[0-9]{6}$/).required(),
});

const hoursDaySchema = Joi.object({
  open: Joi.boolean().default(false),
  open24Hours: Joi.boolean().default(false),
  opens: Joi.string().trim().allow("").default(""),
  closes: Joi.string().trim().allow("").default(""),
});

export const adminCreateVerifiedDealerSchema = Joi.object({
  mode: Joi.string().valid("EXISTING_USER", "FRESH_USER").required(),

  userId: Joi.when("mode", {
    is: "EXISTING_USER",
    then: Joi.string().trim().required(),
    otherwise: Joi.string().trim().allow("", null),
  }),

  user: Joi.when("mode", {
    is: "FRESH_USER",
    then: Joi.object({
      fullName: Joi.string().trim().min(2).max(100).required(),
      email: Joi.string().trim().lowercase().email().required(),
      countryIso: countryIsoRule,
      countryCode: countryCodeRule,
      phone: phoneRule,
    }).required(),
    otherwise: Joi.object({
      fullName: Joi.string().trim().min(2).max(100),
      email: Joi.string().trim().lowercase().email(),
      countryIso: Joi.string().trim().uppercase().valid(...GCC_COUNTRY_ISOS),
      countryCode: countryCodeRule.optional(),
      phone: phoneRule.optional(),
    }).allow(null),
  }),

  phoneVerification: Joi.object({
    token: Joi.string().trim().allow("").default(""),
  }).default({}),

  dealer: Joi.object({
    business: Joi.object({
      name: Joi.string().trim().min(2).max(120).required(),
      category: Joi.string().trim().required(),
      vehicleCategories: Joi.array().items(Joi.string().trim()).default([]),
      vehicleBrands: Joi.array().items(Joi.string().trim()).default([]),
      businessType: Joi.string().trim().allow("").default(""),
      description: Joi.string().trim().max(500).required(),
      establishedYear: Joi.number().integer().min(1900).max(new Date().getFullYear()).required(),
      email: Joi.string().trim().lowercase().email().required(),
      phone: businessPhoneRule(true),
      whatsapp: businessPhoneRule(false).default(""),
      website: Joi.string().trim().uri().allow("").default(""),
      instagram: Joi.string().trim().allow("").default(""),
      twitter: Joi.string().trim().allow("").default(""),
      facebook: Joi.string().trim().allow("").default(""),
      tradeLicenseUrl: Joi.string().trim().allow("").default(""),
    }).required(),

    branding: Joi.object({
      logoUrl: Joi.string().trim().required(),
      logoKey: Joi.string().trim().allow("").default(""),
      coverBannerUrl: Joi.string().trim().required(),
      coverBannerKey: Joi.string().trim().allow("").default(""),
      showroomGallery: Joi.array()
        .items(
          Joi.object({
            url: Joi.string().trim().required(),
            key: Joi.string().trim().allow("").default(""),
            fileName: Joi.string().trim().allow("").default(""),
          })
        )
        .default([]),
      showroomTourVideo: Joi.object({
        url: Joi.string().trim().required(),
        key: Joi.string().trim().allow("").default(""),
        fileName: Joi.string().trim().allow("").default(""),
      }).allow(null).default(null),
    }).required(),

    documents: Joi.array()
      .items(
        Joi.object({
          name: Joi.string().trim().required(),
          url: Joi.string().trim().required(),
          key: Joi.string().trim().allow("").default(""),
          type: Joi.string().trim().valid("TRADE_LICENSE_CERTIFICATE").default("TRADE_LICENSE_CERTIFICATE"),
        })
      )
      .default([]),

    location: Joi.object({
      address: Joi.string().trim().required(),
      country: Joi.string().trim().required(),
      state: Joi.string().trim().required(),
      city: Joi.string().trim().required(),
      mapsLink: Joi.string().trim().uri().allow("").default(""),
      lat: Joi.number().allow(null),
      lng: Joi.number().allow(null),
    }).required(),

    hours: Joi.object({
      mon: hoursDaySchema,
      tue: hoursDaySchema,
      wed: hoursDaySchema,
      thu: hoursDaySchema,
      fri: hoursDaySchema,
      sat: hoursDaySchema,
      sun: hoursDaySchema,
    }).default({}),

    selectedPlan: Joi.object({
      plan: Joi.string().trim().required(),
      durationDays: Joi.number().allow(null),
    }).required(),

    selectedAddOns: Joi.array()
      .items(
        Joi.object({
          plan: Joi.string().trim().required(),
          durationDays: Joi.number().allow(null),
        })
      )
      .default([]),
  }).required(),

  payment: Joi.object({
    note: Joi.string().trim().max(500).allow("").default(""),
  }).default({}),
});
