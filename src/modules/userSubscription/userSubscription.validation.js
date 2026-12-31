import Joi from "joi";

export const purchasePlanSchema = Joi.object({
  planId: Joi.string().hex().length(24).required().messages({
    "string.hex": "Invalid plan id",
    "string.length": "Invalid plan id",
    "any.required": "Plan id is required",
  }),
  listingId: Joi.string().hex().length(24).optional().allow(null, "").messages({
    "string.hex": "Invalid listing id",
    "string.length": "Invalid listing id",
  }),
  useWalletBalance: Joi.boolean()
    .truthy("true")
    .falsy("false")
    .default(false),
  addOnPlanIds: Joi.array()
    .items(
      Joi.string().hex().length(24).messages({
        "string.hex": "Invalid add-on plan id",
        "string.length": "Invalid add-on plan id",
      }),
    )
    .default([]),
  bulkDraftListingIds: Joi.array()
    .items(
      Joi.string().hex().length(24).messages({
        "string.hex": "Invalid bulk draft listing id",
        "string.length": "Invalid bulk draft listing id",
      }),
    )
    .default([]),
});

export const checkActiveSubscriptionQuerySchema = Joi.object({
  category: Joi.string()
    .valid(
      "CARS_BIKES",
      "COMMERCIAL_VEHICLES",
      "HEAVY_EQUIPMENT",
      "BULK_LISTING",
      "BUSINESS_PAGE",
      "ADVERTISEMENT"
    )
    .required()
    .messages({
      "any.only": "Invalid category",
      "any.required": "Category query param is required",
    }),
  lang: Joi.string().valid("en", "ar").optional(),
});

export const consumeListingSlotSchema = Joi.object({
  subscriptionId: Joi.string().hex().length(24).required().messages({
    "string.hex": "Invalid subscription id",
    "string.length": "Invalid subscription id",
    "any.required": "Subscription id is required",
  }),
});
