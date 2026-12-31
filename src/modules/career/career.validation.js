import Joi from "joi";

export const createPositionSchema = Joi.object({
  title: Joi.string().trim().min(1).required().messages({
    "string.empty": "Title is required",
  }),
  description: Joi.string().trim().min(1).required().messages({
    "string.empty": "Description is required",
  }),
});

export const updatePositionSchema = Joi.object({
  title: Joi.string().trim().min(1).messages({
    "string.empty": "Title is required",
  }),
  description: Joi.string().trim().min(1).messages({
    "string.empty": "Description is required",
  }),
});

export const idParamSchema = Joi.object({
  id: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.pattern.base": "Invalid id",
    }),
});

export const submitApplicationSchema = Joi.object({
  fullName: Joi.string().trim().min(1).required().messages({
    "string.empty": "Full name is required",
  }),
  email: Joi.string().trim().email({ tlds: false }).required().messages({
    "string.email": "Enter a valid email address",
    "string.empty": "Email is required",
  }),
  phone: Joi.string().trim().allow("").optional(),
  governmentId: Joi.string().trim().min(1).required().messages({
    "string.empty": "Ministry ID / Government ID is required",
  }),
  jobRole: Joi.string().trim().min(1).required().messages({
    "string.empty": "Please enter a job role",
  }),
  message: Joi.string().trim().allow("").optional(),
});
