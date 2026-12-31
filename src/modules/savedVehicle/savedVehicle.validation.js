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

export const savedVehicleParamSchema = Joi.object({
  listingId: objectId.required().messages({
    "any.required": "Listing id is required",
  }),
});

export const savedVehicleStatusBodySchema = Joi.object({
  listingIds: Joi.array().items(objectId).min(1).max(100).required().messages({
    "array.min": "At least one listing id is required",
    "array.max": "You can check up to 100 listing ids at once",
    "any.required": "Listing ids are required",
  }),
});

export const savedVehicleListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(50).default(12),
  search: Joi.string().trim().max(120).allow("").default(""),
  listingType: Joi.string().trim().max(40).allow("").default(""),
  condition: Joi.string().trim().max(40).allow("").default(""),
  category: Joi.string().trim().max(80).allow("").default(""),
  brand: Joi.string().trim().max(100).allow("").default(""),
  fuelType: Joi.string().trim().max(80).allow("").default(""),
  transmission: Joi.string().trim().max(80).allow("").default(""),
  minPrice: Joi.number().min(0),
  maxPrice: Joi.number().min(0),
  minYear: Joi.number().integer().min(1900).max(new Date().getFullYear() + 2),
  maxYear: Joi.number().integer().min(1900).max(new Date().getFullYear() + 2),
  minMileage: Joi.number().min(0),
  maxMileage: Joi.number().min(0),
  lang: Joi.string().valid("en", "ar").optional(),
});
