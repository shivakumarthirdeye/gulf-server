import Joi from "joi";
import ApiError from "../../utils/ApiError.js";
import { ADMIN_COUNTRY_ISOS } from "../../utils/adminCountryFilter.js";

export const pendingApprovalCountsQuerySchema = Joi.object({
  country: Joi.string().trim().uppercase().valid(...ADMIN_COUNTRY_ISOS, "ALL").allow(""),
});

export const createAdminSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required().messages({
    "string.empty": "Name is required",
    "string.min": "Name must contain at least 2 characters",
    "string.max": "Name cannot exceed 100 characters",
    "any.required": "Name is required",
  }),

  email: Joi.string().trim().lowercase().email().required().messages({
    "string.empty": "Email is required",
    "string.email": "Please provide a valid email address",
    "any.required": "Email is required",
  }),

  password: Joi.string().min(8).max(100).required().messages({
    "string.empty": "Password is required",
    "string.min": "Password must contain at least 8 characters",
    "string.max": "Password cannot exceed 100 characters",
    "any.required": "Password is required",
  }),

  secret: Joi.string().required().messages({
    "string.empty": "Admin creation secret is required",
    "any.required": "Admin creation secret is required",
  }),
});

export const adminSearchQuerySchema = Joi.object({
  q: Joi.string().trim().min(2).max(80).required().messages({
    "string.empty": "Search query is required",
    "string.min": "Search query must contain at least 2 characters",
    "string.max": "Search query cannot exceed 80 characters",
    "any.required": "Search query is required",
  }),

  limit: Joi.number().integer().min(1).max(10).default(8),
});

