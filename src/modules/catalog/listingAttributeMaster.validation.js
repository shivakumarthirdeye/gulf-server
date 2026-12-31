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
  .messages({
    "objectId.invalid": "{{#label}} is invalid",
  });

const optionSchema = Joi.object({
  value: Joi.string().trim().max(140).allow("").optional(),
  label: Joi.string().trim().min(1).max(140).required(),
  isActive: Joi.boolean().default(true),
});

export const listingAttributeMasterListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().trim().allow("").default(""),
  categoryId: objectId.optional(),
  key: Joi.string().trim().max(80).optional(),
  isActive: Joi.boolean().truthy("true").falsy("false").optional(),
});

export const listingAttributeMasterOptionsQuerySchema = Joi.object({
  categoryId: objectId.required().messages({
    "any.required": "Category is required",
  }),
  isActive: Joi.boolean().truthy("true").falsy("false").default(true),
});

export const updateListingAttributeMasterSchema = Joi.object({
  isRequired: Joi.boolean().optional(),
  options: Joi.array().items(optionSchema).optional(),
})
  .min(1)
  .messages({
    "object.min": "At least one field is required to update listing attribute",
  });

export const listingAttributeMasterIdParamSchema = Joi.object({
  listingAttributeMasterId: objectId.required().messages({
    "any.required": "Listing attribute ID is required",
  }),
});
