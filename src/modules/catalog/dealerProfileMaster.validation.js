import Joi from "joi";

const dealerProfileMasterKeys = ["businessCategory", "businessType"];

const optionSchema = Joi.object({
  value: Joi.string().trim().max(140).allow("").optional(),
  label: Joi.string().trim().min(1).max(140).required(),
  isActive: Joi.boolean().default(true),
});

export const dealerProfileMasterListQuerySchema = Joi.object({
  key: Joi.string().valid(...dealerProfileMasterKeys).optional(),
  isActive: Joi.boolean().truthy("true").falsy("false").optional(),
});

export const dealerProfileMasterOptionsQuerySchema = Joi.object({
  key: Joi.string()
    .valid(...dealerProfileMasterKeys)
    .required()
    .messages({
      "any.required": "Dealer profile master key is required",
      "any.only": "Dealer profile master key is invalid",
    }),
  isActive: Joi.boolean().truthy("true").falsy("false").default(true),
});

export const updateDealerProfileMasterSchema = Joi.object({
  isRequired: Joi.boolean().optional(),
  isActive: Joi.boolean().optional(),
  options: Joi.array().items(optionSchema).optional(),
})
  .min(1)
  .messages({
    "object.min": "At least one field is required to update dealer profile master",
  });

export const dealerProfileMasterKeyParamSchema = Joi.object({
  key: Joi.string()
    .valid(...dealerProfileMasterKeys)
    .required()
    .messages({
      "any.required": "Dealer profile master key is required",
      "any.only": "Dealer profile master key is invalid",
    }),
});
