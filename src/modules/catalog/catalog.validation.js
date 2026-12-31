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

const statusSchema = Joi.string()
  .trim()
  .uppercase()
  .valid("ACTIVE", "INACTIVE");

const categoryFormTypesByParent = {
  VEHICLE: ["CAR", "COMMERCIAL", "MOTORBIKE", "BUGGY", "SPECIAL_NUMBER"],
  EQUIPMENT: ["HEAVY_EQUIPMENT", "CARAVAN"],
};

const validateCategoryFormTypeForParent = (value, helpers) => {
  const allowedFormTypes = categoryFormTypesByParent[value.parentCategory] || [];

  if (allowedFormTypes.includes(value.vehicleFormType)) {
    return value;
  }

  return helpers.message(
    `${value.vehicleFormType || "Selected form type"} is not valid for ${value.parentCategory || "selected"} categories`,
  );
};

/*
|--------------------------------------------------------------------------
| Common list query
|--------------------------------------------------------------------------
*/

const commonListQueryFields = {
  page: Joi.number().integer().min(1).default(1),

  limit: Joi.number().integer().min(1).max(100).default(10),

  search: Joi.string().trim().allow("").default(""),

  status: statusSchema.optional(),

  sortBy: Joi.string()
    .valid("name", "status", "createdAt", "updatedAt")
    .default("createdAt"),

  sortOrder: Joi.string().lowercase().valid("asc", "desc").default("desc"),

  lang: Joi.string().valid("en", "ar").optional(),
};

/*
|--------------------------------------------------------------------------
| Category validation
|--------------------------------------------------------------------------
*/

export const createCategorySchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required().messages({
    "string.empty": "Category name is required",
    "string.min": "Category name must contain at least 2 characters",
    "string.max": "Category name cannot exceed 100 characters",
    "any.required": "Category name is required",
  }),

  vehicleFormType: Joi.string()
    .empty("")
    .valid("CAR", "COMMERCIAL", "HEAVY_EQUIPMENT", "MOTORBIKE", "BUGGY", "CARAVAN", "SPECIAL_NUMBER")
    .required()
    .messages({
      "any.required": "Vehicle form type is required",
      "string.empty": "Vehicle form type is required",
    }),

  parentCategory: Joi.string()
      .trim()
      .uppercase()
      .valid(
        "VEHICLE",
        "EQUIPMENT"
      )
      .required()
      .messages({
        "any.required":
          "Category type is required",
        "any.only":
          "Category type must be VEHICLE or EQUIPMENT",
      }),

  status: statusSchema.default("ACTIVE"),

}).custom(validateCategoryFormTypeForParent);
export const updateCategorySchema = Joi.object({
  name: Joi.string().trim().min(2).max(100),
  vehicleFormType: Joi.string()
    .empty("")
    .valid("CAR", "COMMERCIAL", "HEAVY_EQUIPMENT", "MOTORBIKE", "BUGGY", "CARAVAN", "SPECIAL_NUMBER")
    .required()
    .messages({
      "any.required": "Vehicle form type is required",
      "string.empty": "Vehicle form type is required",
    }),

  parentCategory: Joi.string()
      .trim()
      .uppercase()
      .valid(
        "VEHICLE",
        "EQUIPMENT"
      )
      .required()
      .messages({
        "any.required":
          "Category type is required",
        "any.only":
          "Category type must be VEHICLE or EQUIPMENT",
      }),

  removeImage: Joi.boolean()
    .truthy("true")
    .falsy("false")
    .default(false),

  removeMegaMenuImage: Joi.boolean()
    .truthy("true")
    .falsy("false")
    .default(false),

})
  .custom(validateCategoryFormTypeForParent)
  .min(1)
  .messages({
    "object.min": "At least one field is required to update category",
  });

export const updateStatusSchema = Joi.object({
  status: statusSchema.required().messages({
    "any.required": "Status is required",
    "any.only": "Status must be either ACTIVE or INACTIVE",
  }),
});

export const categoryIdParamSchema = Joi.object({
  categoryId: objectId.required().messages({
    "any.required": "Category ID is required",
  }),
});

export const categoryListQuerySchema = Joi.object({
  ...commonListQueryFields,

  parentCategory: Joi.string()
      .trim()
      .uppercase()
      .valid(
        "VEHICLE",
        "EQUIPMENT"
      )
});

export const categoryOptionsQuerySchema = Joi.object({
  status: statusSchema.default("ACTIVE"),

  lang: Joi.string().valid("en", "ar").optional(),

   parentCategory:
      Joi.string()
      .trim()
      .uppercase()
      .valid(
        "VEHICLE",
        "EQUIPMENT"
      ).optional(),
});

/*
|--------------------------------------------------------------------------
| Brand validation
|--------------------------------------------------------------------------
*/

export const createBrandSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required().messages({
    "string.empty": "Brand name is required",
    "string.min": "Brand name must contain at least 2 characters",
    "string.max": "Brand name cannot exceed 100 characters",
    "any.required": "Brand name is required",
  }),

  category: objectId.required().messages({
    "any.required": "Category is required",
  }),

  status: statusSchema.default("ACTIVE"),

});

export const updateBrandSchema = Joi.object({
  name: Joi.string().trim().min(2).max(100),

  category: objectId,

   removeImage: Joi.boolean()
    .truthy("true")
    .falsy("false")
    .default(false),
})
  .min(1)
  .messages({
    "object.min": "At least one field is required to update brand",
  });

export const brandIdParamSchema = Joi.object({
  brandId: objectId.required().messages({
    "any.required": "Brand ID is required",
  }),
});

export const brandListQuerySchema = Joi.object({
  ...commonListQueryFields,

  category: objectId.optional(),
});

export const brandOptionsQuerySchema = Joi.object({
  category: objectId.optional(),

  search: Joi.string().trim().allow("").default(""),

  lang: Joi.string().valid("en", "ar").optional(),

  status: statusSchema.default("ACTIVE"),

  excludeBrandId: objectId.optional(),
});

/*
|--------------------------------------------------------------------------
| Catalog model validation
|--------------------------------------------------------------------------
*/

export const createCatalogModelSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).required().messages({
    "string.empty": "Model name is required",
    "string.max": "Model name cannot exceed 100 characters",
    "any.required": "Model name is required",
  }),

  category: objectId.required().messages({
    "any.required": "Category is required",
  }),

  brand: objectId.required().messages({
    "any.required": "Brand is required",
  }),

  status: statusSchema.default("ACTIVE"),
});

export const updateCatalogModelSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100),

  category: objectId,

  brand: objectId,
})
  .min(1)
  .messages({
    "object.min": "At least one field is required to update model",
  });

export const catalogModelIdParamSchema = Joi.object({
  catalogModelId: objectId.required().messages({
    "any.required": "Catalog model ID is required",
  }),
});

export const catalogModelListQuerySchema = Joi.object({
  ...commonListQueryFields,

  category: objectId.optional(),

  brand: objectId.optional(),
});

export const catalogModelOptionsQuerySchema = Joi.object({
  category: objectId.optional(),

  lang: Joi.string().valid("en", "ar").optional(),

  brand: objectId.optional(),

  status: statusSchema.default("ACTIVE"),

  excludeCatalogModelId: objectId.optional(),
});

/*
|--------------------------------------------------------------------------
| Variant validation
|--------------------------------------------------------------------------
*/

export const createVariantSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).required().messages({
    "string.empty": "Variant name is required",
    "string.max": "Variant name cannot exceed 100 characters",
    "any.required": "Variant name is required",
  }),

  category: objectId.required().messages({
    "any.required": "Category is required",
  }),

  brand: objectId.required().messages({
    "any.required": "Brand is required",
  }),

  catalogModel: objectId.required().messages({
    "any.required": "Catalog model is required",
  }),

  status: statusSchema.default("ACTIVE"),
});

export const updateVariantSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100),

  category: objectId,

  brand: objectId,

  catalogModel: objectId,
})
  .min(1)
  .messages({
    "object.min": "At least one field is required to update variant",
  });

export const variantIdParamSchema = Joi.object({
  variantId: objectId.required().messages({
    "any.required": "Variant ID is required",
  }),
});

export const variantListQuerySchema = Joi.object({
  ...commonListQueryFields,

  category: objectId.optional(),

  brand: objectId.optional(),

  catalogModel: objectId.optional(),
});

export const variantOptionsQuerySchema = Joi.object({
  category: objectId.optional(),

  lang: Joi.string().valid("en", "ar").optional(),

  brand: objectId.optional(),

  catalogModel: objectId.optional(),

  status: statusSchema.default("ACTIVE"),

  excludeVariantId: objectId.optional(),
});

/*
|--------------------------------------------------------------------------
| Body type / facet option validation
|--------------------------------------------------------------------------
*/

export const createFacetOptionSchema = Joi.object({
  label: Joi.string().trim().min(1).max(120).required().messages({
    "string.empty": "Body type name is required",
    "string.max": "Body type name cannot exceed 120 characters",
    "any.required": "Body type name is required",
  }),

  value: Joi.string().trim().max(140).allow("").optional(),

  category: objectId.required().messages({
    "any.required": "Category is required",
  }),

  facetKey: Joi.string().trim().lowercase().max(40).default("type"),

  status: statusSchema.default("ACTIVE"),
});

export const updateFacetOptionSchema = Joi.object({
  label: Joi.string().trim().min(1).max(120),

  value: Joi.string().trim().max(140).allow(""),

  category: objectId,

  facetKey: Joi.string().trim().lowercase().max(40),

  status: statusSchema,
})
  .min(1)
  .messages({
    "object.min": "At least one field is required to update body type",
  });

export const facetOptionIdParamSchema = Joi.object({
  facetOptionId: objectId.required().messages({
    "any.required": "Body type option ID is required",
  }),
});

export const facetOptionListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),

  limit: Joi.number().integer().min(1).max(100).default(10),

  search: Joi.string().trim().allow("").default(""),

  status: statusSchema.optional(),

  category: objectId.optional(),

  facetKey: Joi.string().trim().lowercase().max(40).default("type"),

});

export const facetOptionOptionsQuerySchema = Joi.object({
  category: objectId.optional(),

  lang: Joi.string().valid("en", "ar").optional(),

  categoryKey: Joi.string().trim().lowercase().max(80).optional(),

  facetKey: Joi.string().trim().lowercase().max(40).default("type"),

  status: statusSchema.default("ACTIVE"),
}).or("category", "categoryKey");
