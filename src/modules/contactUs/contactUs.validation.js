import Joi from "joi";
import mongoose from "mongoose";

const objectId = Joi.string()
  .trim()
  .custom((value, helpers) => {
    if (!mongoose.Types.ObjectId.isValid(value)) {
      return helpers.error("objectId.invalid");
    }
    return value;
  })
  .messages({ "objectId.invalid": "{{#label}} is invalid" });

export const createContactUsSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(100).required().messages({
    "any.required": "Full name is required",
    "string.min": "Full name must be at least 2 characters",
  }),

  email: Joi.string().trim().email().required().messages({
    "any.required": "Email address is required",
    "string.email": "Please enter a valid email address",
  }),

  phone: Joi.string().trim().max(20).allow("", null),

  subject: Joi.string().trim().max(150).required().messages({
    "any.required": "Subject is required",
  }),

  message: Joi.string().trim().min(10).max(2000).required().messages({
    "any.required": "Message is required",
    "string.min": "Message must be at least 10 characters",
  }),
});

export const contactUsIdParamSchema = Joi.object({
  id: objectId.required().messages({
    "any.required": "Enquiry id is required",
  }),
});

export const contactUsListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().trim().allow(""),
  date: Joi.string().trim().allow(""),
  status: Joi.string().valid("ACTIVE", "DELETED"),
});
