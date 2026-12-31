import Joi from "joi";
import { getCountryCallingCode } from "libphonenumber-js";
import {
  MIDDLE_EAST_COUNTRY_CODES,
  MIDDLE_EAST_COUNTRY_ISOS,
  MOBILE_NATIONAL_LENGTHS,
} from "../../../constant/user.constants.js";

const passwordRule = Joi.string()
  .min(8)
  .max(100)
  .pattern(/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/)
  .required()
  .messages({
    "string.empty": "Password is required",
    "string.min": "Password must contain at least 8 characters",
    "string.max": "Password cannot exceed 100 characters",
    "string.pattern.base":
      "Password must contain uppercase, number, and special character",
    "any.required": "Password is required",
  });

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
  .required()
  .messages({
    "string.empty": "Phone number is required",
    "string.min": "Please provide a valid phone number",
    "string.max": "Phone number cannot exceed 30 characters",
    "phone.country": "Country is required before phone validation",
    "phone.invalid": "Phone number length does not match selected country",
    "any.required": "Phone number is required",
  });

const countryIsoRule = Joi.string()
  .trim()
  .uppercase()
  .valid(...MIDDLE_EAST_COUNTRY_ISOS)
  .required()
  .messages({
    "any.only": "Please select a supported Middle East country",
    "any.required": "Country is required",
  });

const countryCodeRule = Joi.string()
  .custom((value, helpers) => MIDDLE_EAST_COUNTRY_CODES.includes(value) ? value : helpers.error("any.only"))
  .custom((value, helpers) => {
    const payload = helpers.state.ancestors[0] || {};
    const countryIso = payload.countryIso;

    if (!countryIso) {
      return helpers.error("countryCode.country");
    }

    const expectedCode = `+${getCountryCallingCode(countryIso)}`;

    if (value !== expectedCode) {
      return helpers.error("countryCode.mismatch", { expectedCode });
    }

    return value;
  })
  .required()
  .messages({
    "any.only": "Please select a supported Middle East country code",
    "countryCode.country": "Country is required before country code validation",
    "countryCode.mismatch": "Country code does not match selected country",
    "any.required": "Country code is required",
  });

export const loginAdminSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required().messages({
    "string.empty": "Email is required",
    "string.email": "Please provide a valid email address",
    "any.required": "Email is required",
  }),

  password: Joi.string().min(6).max(100).required().messages({
    "string.empty": "Password is required",
    "string.min": "Password must be at least 6 characters",
    "string.max": "Password cannot exceed 100 characters",
    "any.required": "Password is required",
  }),
});

export const registerUserSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).optional(),

  fullName: Joi.string().trim().min(2).max(100).required().messages({
    "string.empty": "Full name is required",
    "string.min": "Full name must contain at least 2 characters",
    "string.max": "Full name cannot exceed 100 characters",
    "any.required": "Full name is required",
  }),

  email: Joi.string().trim().lowercase().email().required().messages({
    "string.empty": "Email is required",
    "string.email": "Please provide a valid email address",
    "any.required": "Email is required",
  }),

  countryIso: countryIsoRule,

  countryCode: countryCodeRule,

  phone: phoneRule,

  accountType: Joi.any().strip(),

  password: passwordRule,

  confirmPassword: Joi.string().valid(Joi.ref("password")).required().messages({
    "any.only": "Passwords do not match",
    "string.empty": "Confirm password is required",
    "any.required": "Confirm password is required",
  }),
});

export const loginUserSchema = Joi.object({
  loginType: Joi.string().valid("email", "phone").default("email"),

  email: Joi.when("loginType", {
    is: "email",
    then: Joi.string().trim().lowercase().email().required().messages({
      "string.empty": "Email is required",
      "string.email": "Please provide a valid email address",
      "any.required": "Email is required",
    }),
    otherwise: Joi.string().trim().lowercase().email().optional(),
  }),

  phone: Joi.when("loginType", {
    is: "phone",
    then: Joi.string()
      .trim()
      .pattern(/^\+?[0-9\s()-]{6,20}$/)
      .required()
      .messages({
        "string.empty": "Phone number is required",
        "string.pattern.base": "Please provide a valid phone number",
        "any.required": "Phone number is required",
      }),
    otherwise: Joi.string().trim().optional(),
  }),

  password: Joi.string().min(8).max(100).required().messages({
    "string.empty": "Password is required",
    "string.min": "Password must contain at least 8 characters",
    "string.max": "Password cannot exceed 100 characters",
    "any.required": "Password is required",
  }),
});

export const forgotPasswordSchema = Joi.object({
  contact: Joi.string().trim().min(6).max(120).required().messages({
    "string.empty": "Email or phone number is required",
    "string.min": "Please provide a valid email or phone number",
    "string.max": "Contact cannot exceed 120 characters",
    "any.required": "Email or phone number is required",
  }),
});

export const verifyPasswordOtpSchema = Joi.object({
  contact: Joi.string().trim().min(6).max(120).required().messages({
    "string.empty": "Email or phone number is required",
    "any.required": "Email or phone number is required",
  }),

  otp: Joi.string().pattern(/^[0-9]{6}$/).required().messages({
    "string.empty": "OTP is required",
    "string.pattern.base": "OTP must be 6 digits",
    "any.required": "OTP is required",
  }),
});

export const resetPasswordSchema = Joi.object({
  contact: Joi.string().trim().min(6).max(120).required().messages({
    "string.empty": "Email or phone number is required",
    "any.required": "Email or phone number is required",
  }),

  otp: Joi.string().pattern(/^[0-9]{6}$/).optional().allow("").messages({
    "string.empty": "OTP is required",
    "string.pattern.base": "OTP must be 6 digits",
    "any.required": "OTP is required",
  }),

  resetToken: Joi.string().trim().min(32).required().messages({
    "string.empty": "Reset token is required",
    "any.required": "Reset token is required",
  }),

  password: passwordRule,

  confirmPassword: Joi.string().valid(Joi.ref("password")).required().messages({
    "any.only": "Passwords do not match",
    "string.empty": "Confirm password is required",
    "any.required": "Confirm password is required",
  }),
});

export const sendEmailVerificationSchema = Joi.object({
  email: Joi.string().trim().lowercase().email().required().messages({
    "string.empty": "Email is required",
    "string.email": "Please provide a valid email address",
    "any.required": "Email is required",
  }),
});

export const verifyEmailSchema = Joi.object({
  token: Joi.string().trim().min(32).required().messages({
    "string.empty": "Verification token is required",
    "any.required": "Verification token is required",
  }),
  password: Joi.string()
    .min(8)
    .max(100)
    .pattern(/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).+$/)
    .optional()
    .messages({
      "string.min": "Password must contain at least 8 characters",
      "string.max": "Password cannot exceed 100 characters",
      "string.pattern.base":
        "Password must contain uppercase, number, and special character",
    }),
  confirmPassword: Joi.when("password", {
    is: Joi.exist(),
    then: Joi.string().valid(Joi.ref("password")).required().messages({
      "any.only": "Passwords do not match",
      "any.required": "Confirm password is required",
    }),
    otherwise: Joi.string().optional(),
  }),
});

export const sendPhoneOtpSchema = Joi.object({
  countryIso: countryIsoRule,
  countryCode: countryCodeRule,
  phone: phoneRule,
});

export const verifyPhoneOtpSchema = Joi.object({
  countryIso: countryIsoRule,
  countryCode: countryCodeRule,
  phone: phoneRule,

  otp: Joi.string().pattern(/^[0-9]{6}$/).required().messages({
    "string.empty": "OTP is required",
    "string.pattern.base": "OTP must be 6 digits",
    "any.required": "OTP is required",
  }),
});

export const updatePasswordSchema = Joi.object({
  currentPassword: Joi.string().required().messages({
    "any.required": "Current password is required",
    "string.empty": "Current password is required",
  }),

  newPassword: Joi.string()
    .min(8)
    .max(100)
    .pattern(/^(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9])/)
    .required()
    .messages({
      "any.required": "New password is required",
      "string.min": "New password must be at least 8 characters",
      "string.pattern.base":
        "New password must include at least one uppercase letter, one number, and one special character",
    }),

  confirmPassword: Joi.string()
    .valid(Joi.ref("newPassword"))
    .required()
    .messages({
      "any.required": "Please confirm your new password",
      "any.only": "Passwords do not match",
    }),
});

export const updateCompanyAddressSchema = Joi.object({
  companyAddress: Joi.string().trim().max(500).allow("").required().messages({
    "string.max": "Company address cannot exceed 500 characters",
    "any.required": "Company address is required",
  }),
});

export const registrationSessionSchema = Joi.object({
  registrationToken: Joi.string().pattern(/^[a-f0-9]{64}$/).required(),
});
// "email" = the dealer asked to receive the code by email instead of SMS.
export const registrationResendSchema = registrationSessionSchema.keys({
  channel: Joi.string().valid("sms", "email").optional(),
});
export const registrationOtpSchema = registrationSessionSchema.keys({
  otp: Joi.string().pattern(/^[0-9]{6}$/).required(),
});
