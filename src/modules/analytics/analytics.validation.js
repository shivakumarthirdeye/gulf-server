import Joi from "joi";

export const analyticsDateRangeQuerySchema = Joi.object({
  from: Joi.date().iso().allow("", null),
  to: Joi.date().iso().allow("", null),
  country: Joi.string().trim().allow("", "ALL"),
});

export const analyticsOverviewQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(200).default(8),
  country: Joi.string().trim().allow("", "ALL"),
});
