import Category from "./models/category.model.js";
import Brand from "./models/brand.model.js";
import CatalogModel from "./models/catalogModel.model.js";
import Variant from "./models/variant.model.js";
import FacetOption from "./models/facetOption.model.js";
import ListingAttributeMaster from "./models/listingAttributeMaster.model.js";
import DealerProfileMaster from "./models/dealerProfileMaster.model.js";
import mongoose from "mongoose";

import ApiError from "../../utils/ApiError.js";
import { deleteFile } from "../../utils/fileStorage.js";
import { translateDocuments } from "../translation/translation.service.js";

export const CATALOG_MENU_GROUPS = [
  {
    key: "cars",
    categoryName: "Cars",
    label: "Cars",
    singularLabel: "Car",
    parentCategory: "VEHICLE",
    facetLabel: "Body Type",
    brandColumns: 4,
    facetColumns: 1,
  },
  {
    key: "motorcycles",
    categoryName: "Motorcycles",
    categoryAliases: ["Motorcycle", "Motercycle", "Motercycles"],
    label: "Motorcycles",
    singularLabel: "Motorcycle",
    parentCategory: "VEHICLE",
    facetLabel: "Motorcycle Category",
    brandColumns: 3,
    facetColumns: 2,
  },
  {
    key: "commercial-vehicles",
    categoryName: "Commercial Vehicles",
    categoryAliases: ["Commercial Vehicle"],
    label: "Commercial Vehicles",
    singularLabel: "Commercial Vehicle",
    parentCategory: "VEHICLE",
    facetLabel: "Body Type",
    brandColumns: 2,
    facetColumns: 1,
  },
  {
    key: "heavy-equipments",
    categoryName: "Heavy Equipment",
    categoryAliases: ["Heavy Equipments"],
    label: "Heavy Equipment",
    singularLabel: "Heavy Equipment",
    parentCategory: "EQUIPMENT",
    facetLabel: "Equipment Type",
    brandColumns: 2,
    facetColumns: 2,
  },
  {
    key: "buggy",
    categoryName: "Buggies",
    categoryAliases: ["Buggy"],
    label: "Buggies",
    singularLabel: "Buggy",
    parentCategory: "VEHICLE",
    facetLabel: "Buggy Type",
    brandColumns: 3,
    facetColumns: 2,
  },
  {
    key: "caravan",
    categoryName: "Caravans",
    categoryAliases: ["Caravan", "Carvaan"],
    label: "Caravans",
    singularLabel: "Caravan",
    parentCategory: "EQUIPMENT",
    facetLabel: "Caravan Type",
    brandColumns: 3,
    facetColumns: 2,
  },
];

const ARABIC_MENU_LABELS = {
  cars: { label: "السيارات", singularLabel: "سيارة", facetLabel: "نوع الهيكل" },
  motorcycles: { label: "الدراجات النارية", singularLabel: "دراجة نارية", facetLabel: "فئة الدراجة النارية" },
  "commercial-vehicles": {
    label: "المركبات التجارية",
    singularLabel: "مركبة تجارية",
    facetLabel: "نوع الهيكل",
  },
  "heavy-equipments": {
    label: "المعدات الثقيلة",
    singularLabel: "معدات ثقيلة",
    facetLabel: "نوع المعدات",
  },
  buggy: { label: "الباغي", singularLabel: "باغي", facetLabel: "نوع الباغي" },
  caravan: { label: "الكرفانات", singularLabel: "كرفان", facetLabel: "نوع الكرفان" },
  new: "جديد",
  used: "مستعمل",
  rental: "إيجار",
};

const getMenuLabels = (groupConfig, language = "en") =>
  language === "ar"
    ? {
        ...groupConfig,
        ...(ARABIC_MENU_LABELS[groupConfig.key] || {}),
      }
    : groupConfig;

/*
|--------------------------------------------------------------------------
| Common helpers
|--------------------------------------------------------------------------
*/

const escapeRegex = (value = "") => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const createExactRegex = (value) => {
  return new RegExp(`^${escapeRegex(value.trim())}$`, "i");
};

const normalizeLookupValue = (value = "") => value.trim().toLowerCase();

const getMenuCategoryNames = (group) => [
  group.categoryName,
  ...(group.categoryAliases || []),
];

const getMenuGroupByKey = (categoryKey = "") =>
  CATALOG_MENU_GROUPS.find((group) => group.key === categoryKey);

const getMenuGroupForCategory = (category) => {
  if (!category) {
    return null;
  }

  const categoryName = normalizeLookupValue(category.name);

  return CATALOG_MENU_GROUPS.find((group) => {
    if (category.parentCategory !== group.parentCategory) {
      return false;
    }

    return getMenuCategoryNames(group)
      .map(normalizeLookupValue)
      .includes(categoryName);
  });
};

const CATEGORY_FORM_TYPE_ORDER = [
  "CAR",
  "MOTORBIKE",
  "COMMERCIAL",
  "HEAVY_EQUIPMENT",
  "BUGGY",
  "CARAVAN",
  "SPECIAL_NUMBER",
];

const CATEGORY_NAME_ORDER = [
  ["Cars", "Car"],
  ["Motorcycles", "Motorcycle", "Motercycle", "Motercycles"],
  ["Commercial Vehicles", "Commercial Vehicle"],
  ["Heavy Equipment", "Heavy Equipments"],
  ["Buggies", "Buggy"],
  ["Caravans", "Caravan", "Carvaan"],
  ["Special Numbers", "Special Number"],
];

const getCategorySortRank = (category) => {
  const formTypeIndex = CATEGORY_FORM_TYPE_ORDER.indexOf(category?.vehicleFormType);

  if (formTypeIndex !== -1) return formTypeIndex;

  const categoryName = normalizeLookupValue(category?.name || "");
  const nameIndex = CATEGORY_NAME_ORDER.findIndex((names) =>
    names.map(normalizeLookupValue).includes(categoryName),
  );

  return nameIndex === -1 ? Number.MAX_SAFE_INTEGER : nameIndex;
};

const getKnownCategoryNameAliases = (name) => {
  const normalizedName = normalizeLookupValue(name || "");
  const match = CATEGORY_NAME_ORDER.find((names) =>
    names.map(normalizeLookupValue).includes(normalizedName),
  );

  return match || [name];
};

const sortCategoriesByCanonicalOrder = (categories = []) =>
  [...categories].sort((first, second) => {
    const rankDifference = getCategorySortRank(first) - getCategorySortRank(second);

    if (rankDifference !== 0) return rankDifference;

    return String(first.name || "").localeCompare(String(second.name || ""));
  });

const getPagination = ({ page = 1, limit = 10 }) => {
  const currentPage = Number(page);
  const currentLimit = Number(limit);

  return {
    page: currentPage,
    limit: currentLimit,
    skip: (currentPage - 1) * currentLimit,
  };
};

const getSort = ({ sortBy = "createdAt", sortOrder = "desc" }) => {
  return {
    [sortBy]: sortOrder === "asc" ? 1 : -1,
  };
};

const toObjectId = (value) => new mongoose.Types.ObjectId(value);
const toOptionalObjectId = (value) =>
  mongoose.Types.ObjectId.isValid(value) ? new mongoose.Types.ObjectId(value) : value;

const getFacetPage = async ({
  model,
  match,
  sort,
  skip,
  limit,
  itemStages = [],
}) => {
  const [result = {}] = await model.aggregate([
    { $match: match },
    {
      $facet: {
        items: [
          { $sort: sort },
          { $skip: skip },
          { $limit: limit },
          ...itemStages,
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);

  return {
    items: result.items || [],
    totalItems: result.metadata?.[0]?.totalItems || 0,
  };
};

const createPaginationResponse = ({ items, page, limit, totalItems }) => {
  const totalPages = Math.ceil(totalItems / limit);

  return {
    items,

    pagination: {
      page,
      limit,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

const createSearchHref = (params) => {
  const query = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      query.set(key, String(value));
    }
  });

  return `/search?${query.toString()}`;
};

const createSearchValue = (value = "") =>
  String(value)
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const getFacetOptionPayload = (option) => ({
  id: String(option._id || option.value || option.label),
  label: option.label,
  value: option.value || createSearchValue(option.label),
});

const mapFacetOptionsToMenuItems = ({ options, categoryKey, categoryId }) =>
  options.map((option) => ({
    id: `${categoryKey}-${option.value}`,
    label: option.label,
    value: option.value,
    href: createSearchHref({
      category: categoryKey,
      categoryId,
      type: option.value,
    }),
  }));

const mapMenuItems = (items, params) => {
  return items.map((item) => ({
    id: String(item._id || item.name),
    label: item.name,
    href: createSearchHref({
      ...params,
      brand: item._id,
    }),
  }));
};

/*
|--------------------------------------------------------------------------
| Entity find helpers
|--------------------------------------------------------------------------
*/

const findCategoryOrFail = async (categoryId) => {
  const category = await Category.findOne({
    _id: categoryId,
    isDeleted: false,
  });

  if (!category) {
    throw ApiError(404, "Category not found");
  }

  return category;
};

const findBrandOrFail = async (brandId) => {
  const brand = await Brand.findOne({
    _id: brandId,
    isDeleted: false,
  });

  if (!brand) {
    throw ApiError(404, "Brand not found");
  }

  return brand;
};

const findCatalogModelOrFail = async (catalogModelId) => {
  const catalogModel = await CatalogModel.findOne({
    _id: catalogModelId,
    isDeleted: false,
  });

  if (!catalogModel) {
    throw ApiError(404, "Catalog model not found");
  }

  return catalogModel;
};

const findVariantOrFail = async (variantId) => {
  const variant = await Variant.findOne({
    _id: variantId,
    isDeleted: false,
  });

  if (!variant) {
    throw ApiError(404, "Variant not found");
  }

  return variant;
};

/*
|--------------------------------------------------------------------------
| Relationship validation helpers
|--------------------------------------------------------------------------
*/

const validateBrandRelationship = async ({ brandId, categoryId }) => {
  const brand = await findBrandOrFail(brandId);

  if (String(brand.category) !== String(categoryId)) {
    throw ApiError(
      400,
      "Selected brand does not belong to the selected category",
    );
  }

  return brand;
};

const validateCatalogModelRelationship = async ({
  catalogModelId,
  categoryId,
  brandId,
}) => {
  const catalogModel = await findCatalogModelOrFail(catalogModelId);

  if (String(catalogModel.category) !== String(categoryId)) {
    throw ApiError(
      400,
      "Selected model does not belong to the selected category",
    );
  }

  if (String(catalogModel.brand) !== String(brandId)) {
    throw ApiError(400, "Selected model does not belong to the selected brand");
  }

  return catalogModel;
};

/*
|--------------------------------------------------------------------------
| Category duplicate helper
|--------------------------------------------------------------------------
*/

const ensureCategoryNotDuplicate = async ({
  name,
  parentCategory,
  excludeId = null,
}) => {
  const filter = {
    name: {
      $in: getKnownCategoryNameAliases(name).map(createExactRegex),
    },
    parentCategory,
    isDeleted: false,
  };

  if (excludeId) {
    filter._id = {
      $ne: excludeId,
    };
  }

  const existingCategory = await Category.findOne(filter);

  if (existingCategory) {
    throw ApiError(
      409,
      "Category already exists under the selected parent category",
    );
  }
};

/*
|--------------------------------------------------------------------------
| Category services
|--------------------------------------------------------------------------
*/

export const createCategoryService = async (payload) => {
  

  await ensureCategoryNotDuplicate({
    name: payload.name,
    parentCategory:payload.parentCategory,
  });

  const category = await Category.create({
    name: payload.name.trim(),
    parentCategory: payload.parentCategory,
    vehicleFormType: payload.vehicleFormType || null,
    status: payload.status || "ACTIVE",
    categoryImage: payload.categoryImage || null,
    megaMenuImage: payload.megaMenuImage || null,
  });

  return category.toObject();
};

export const getCategoriesService = async (query) => {
  const { page, limit, skip } = getPagination(query);

  const filter = {
    isDeleted: false,
  };

  if (query.search) {
    filter.name = {
      $regex: escapeRegex(query.search),
      $options: "i",
    };
  }

  if (query.parentCategory) {
  filter.parentCategory =
    query.parentCategory;
}

  if (query.status) {
    filter.status = query.status;
  }


  const { items, totalItems } = await getFacetPage({
    model: Category,
    match: filter,
    sort: getSort(query),
    skip,
    limit,
    itemStages: [
      {
        $project: {
          name: 1,
          parentCategory: 1,
          vehicleFormType: 1,
          status: 1,
          categoryImage: 1,
          megaMenuImage: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ],
  });

  return createPaginationResponse({
    items,
    page,
    limit,
    totalItems,
  });
};

export const getCategoryByIdService = async (categoryId) => {
  const category = await Category.findOne({
    _id: categoryId,
    isDeleted: false,
  })
    .lean();

  if (!category) {
    throw ApiError(404, "Category not found");
  }

  return category;
};

export const updateCategoryService =
  async (categoryId, payload) => {
    const category =
      await findCategoryOrFail(
        categoryId
      );

    const finalName =
      payload.name !== undefined
        ? payload.name.trim()
        : category.name;

    const finalParentCategory =
      payload.parentCategory !==
      undefined
        ? payload.parentCategory
        : category.parentCategory;

    await ensureCategoryNotDuplicate({
      name: finalName,
      parentCategory:
        finalParentCategory,
      excludeId: categoryId,
    });

    const oldImageKey =
      category.categoryImage?.key;
    const oldMegaMenuImageKey =
      category.megaMenuImage?.key;

    if (payload.name !== undefined) {
      category.name =
        payload.name.trim();
    }

    if (payload.parentCategory !== undefined) {
      category.parentCategory = payload.parentCategory;
    }

    if (payload.vehicleFormType !== undefined) {
      category.vehicleFormType = payload.vehicleFormType;
    }

    if (payload.newCategoryImage) {
      category.categoryImage =
        payload.newCategoryImage;
    } else if (payload.removeImage) {
      category.categoryImage = null;
    }

    if (payload.newMegaMenuImage) {
      category.megaMenuImage =
        payload.newMegaMenuImage;
    } else if (payload.removeMegaMenuImage) {
      category.megaMenuImage = null;
    }

    await category.save();

    if (
      (payload.newCategoryImage ||
        payload.removeImage) &&
      oldImageKey
    ) {
      try {
        await deleteFile(oldImageKey);
      } catch (error) {
        console.error(
          "[updateCategoryService: delete old image]",
          error
        );
      }
    }

    if (
      (payload.newMegaMenuImage ||
        payload.removeMegaMenuImage) &&
      oldMegaMenuImageKey
    ) {
      try {
        await deleteFile(oldMegaMenuImageKey);
      } catch (error) {
        console.error(
          "[updateCategoryService: delete old mega menu image]",
          error
        );
      }
    }

    return category.toObject();
  };

export const updateCategoryStatusService = async (categoryId, status) => {
  const category = await findCategoryOrFail(categoryId);

  category.status = status;
  await category.save();

  return Category.findById(category._id)
    .lean();
};

export const deleteCategoryService =
  async (categoryId) => {
    const category =
      await findCategoryOrFail(
        categoryId
      );

    const brandExists =
      await Brand.exists({
        category: categoryId,
        isDeleted: false,
      });

    if (brandExists) {
      throw ApiError(
        409,
        "Category cannot be deleted because brands are linked with it"
      );
    }

    category.status = "INACTIVE";
    category.isDeleted = true;

    await category.save();

    return null;
  };

export const getCategoryOptionsService =
  async (query, language = "en") => {
    const filter = {
      isDeleted: false,
      status:
        query.status || "ACTIVE",
    };

    if (query.parentCategory) {
      filter.parentCategory =
        query.parentCategory;
    }

    const categories = await Category.aggregate([
      { $match: filter },
      { $sort: { parentCategory: 1, name: 1 } },
      {
        $project: {
          name: 1,
          parentCategory: 1,
          status: 1,
          categoryImage: 1,
          vehicleFormType: 1,
          translations: 1,
        },
      },
    ]);

    const translatedCategories = await translateDocuments({
      documents: categories,
      model: Category,
      language,
      paths: ["name"],
    });

    return sortCategoriesByCanonicalOrder(translatedCategories);
  };

/*
|--------------------------------------------------------------------------
| Brand duplicate helper
|--------------------------------------------------------------------------
*/

const ensureBrandNotDuplicate = async ({
  name,
  category,
  excludeId = null,
}) => {
  const filter = {
    name: createExactRegex(name),
    category,
    isDeleted: false,
  };

  if (excludeId) {
    filter._id = {
      $ne: excludeId,
    };
  }

  const existingBrand = await Brand.findOne(filter);

  if (existingBrand) {
    throw ApiError(409, "Brand already exists in the selected category");
  }
};

/*
|--------------------------------------------------------------------------
| Brand services
|--------------------------------------------------------------------------
*/

export const createBrandService = async (payload) => {
  await findCategoryOrFail(payload.category);

  await ensureBrandNotDuplicate({
    name: payload.name,
    category: payload.category,
  });

  const brand = await Brand.create({
    name: payload.name.trim(),
    category: payload.category,
    status: payload.status || "ACTIVE",
    brandLogo: payload.brandLogo || null,
  });

  return Brand.findById(brand._id)
    .populate("category", "name status categoryImage")
    .lean();
};

export const getBrandsService = async (query) => {
  const { page, limit, skip } = getPagination(query);

  const filter = {
    isDeleted: false,
  };

  if (query.search) {
    filter.name = {
      $regex: escapeRegex(query.search),
      $options: "i",
    };
  }

  if (query.status) {
    filter.status = query.status;
  }

  if (query.category) {
    filter.category = toObjectId(query.category);
  }

  const { items, totalItems } = await getFacetPage({
    model: Brand,
    match: filter,
    sort: getSort(query),
    skip,
    limit,
    itemStages: [
      {
        $lookup: {
          from: Category.collection.name,
          localField: "category",
          foreignField: "_id",
          as: "category",
          pipeline: [
            {
              $project: {
                name: 1,
                status: 1,
                categoryImage: 1,
              },
            },
          ],
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          name: 1,
          category: 1,
          status: 1,
          brandLogo: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ],
  });

  return createPaginationResponse({
    items,
    page,
    limit,
    totalItems,
  });
};

export const getBrandByIdService = async (brandId) => {
  const brand = await Brand.findOne({
    _id: brandId,
    isDeleted: false,
  })
    .populate("category", "name status categoryImage")
    .lean();

  if (!brand) {
    throw ApiError(404, "Brand not found");
  }

  return brand;
};

export const updateBrandService = async (brandId, payload) => {
  const brand = await findBrandOrFail(brandId);

  const finalName =
    payload.name !== undefined ? payload.name.trim() : brand.name;

  const finalCategory =
    payload.category !== undefined ? payload.category : brand.category;
  const isCategoryChanging =
    payload.category !== undefined &&
    String(payload.category) !== String(brand.category);

  await findCategoryOrFail(finalCategory);

  await ensureBrandNotDuplicate({
    name: finalName,
    category: finalCategory,
    excludeId: brandId,
  });

  if (payload.name !== undefined) {
    brand.name = payload.name.trim();
  }

  if (isCategoryChanging) {
    const linkedModelExists = await CatalogModel.exists({
      brand: brandId,
      isDeleted: false,
    });

    if (linkedModelExists) {
      throw ApiError(
        409,
        "Brand category cannot be changed because models are linked with it",
      );
    }

    brand.category = payload.category;
  }

  const oldLogoKey = brand.brandLogo?.key;

  if (payload.newBrandLogo) {
    brand.brandLogo = payload.newBrandLogo;
  } else if (payload.removeImage) {
    brand.brandLogo = null;
  }

  await brand.save();

  if ((payload.newBrandLogo || payload.removeImage) && oldLogoKey) {
    try {
      await deleteFile(oldLogoKey);
    } catch (error) {
      console.error("[updateBrandService: delete old logo]", error);
    }
  }

  return Brand.findById(brand._id)
    .populate("category", "name status categoryImage")
    .lean();
};

export const updateBrandStatusService = async (brandId, status) => {
  const brand = await findBrandOrFail(brandId);

  brand.status = status;
  await brand.save();

  return Brand.findById(brand._id).populate("category", "name status").lean();
};

export const deleteBrandService = async (brandId) => {
  const brand = await findBrandOrFail(brandId);

  const linkedModelExists = await CatalogModel.exists({
    brand: brandId,
    isDeleted: false,
  });

  if (linkedModelExists) {
    throw ApiError(
      409,
      "Brand cannot be deleted because models are linked with it",
    );
  }

  brand.status = "INACTIVE";
  brand.isDeleted = true;

  await brand.save();

  return null;
};

const optionPageStages = ({ page, limit }) => page
  ? [{ $skip: (page - 1) * limit }, { $limit: limit + 1 }]
  : [];

export const getBrandOptionsService = async (query, language = "en") => {
  const filter = {
    isDeleted: false,
    status: query.status || "ACTIVE",
  };

  if (query.category) {
    filter.category = toOptionalObjectId(query.category);
  }

  if (query.excludeBrandId) {
    filter._id = {
      $ne: toOptionalObjectId(query.excludeBrandId),
    };
  }

  if (query.search) {
    filter.name = {
      $regex: escapeRegex(query.search),
      $options: "i",
    };
  }

  const brands = await Brand.aggregate([
    { $match: filter },
    { $sort: query.page ? { name: 1, _id: 1 } : { name: 1 } },
    ...optionPageStages(query),
    {
      $project: {
        name: 1,
        category: 1,
        status: 1,
        brandLogo: 1,
        translations: 1,
      },
    },
  ]);

  return translateDocuments({
    documents: brands,
    model: Brand,
    language,
    paths: ["name"],
  });
};

/*
|--------------------------------------------------------------------------
| Catalog model duplicate helper
|--------------------------------------------------------------------------
*/

const ensureCatalogModelNotDuplicate = async ({
  name,
  category,
  brand,
  excludeId = null,
}) => {
  const filter = {
    name: createExactRegex(name),
    category,
    brand,
    isDeleted: false,
  };

  if (excludeId) {
    filter._id = {
      $ne: excludeId,
    };
  }

  const existingModel = await CatalogModel.findOne(filter);

  if (existingModel) {
    throw ApiError(
      409,
      "Model already exists for the selected category and brand",
    );
  }
};

/*
|--------------------------------------------------------------------------
| Catalog model services
|--------------------------------------------------------------------------
*/

export const createCatalogModelService = async (payload) => {
  await findCategoryOrFail(payload.category);

  await validateBrandRelationship({
    brandId: payload.brand,
    categoryId: payload.category,
  });

  await ensureCatalogModelNotDuplicate({
    name: payload.name,
    category: payload.category,
    brand: payload.brand,
  });

  const catalogModel = await CatalogModel.create({
    name: payload.name.trim(),
    category: payload.category,
    brand: payload.brand,
    status: payload.status || "ACTIVE",
  });

  return CatalogModel.findById(catalogModel._id)
    .populate("category", "name status")
    .populate("brand", "name status brandLogo")
    .lean();
};

export const getCatalogModelsService = async (query) => {
  const { page, limit, skip } = getPagination(query);

  const filter = {
    isDeleted: false,
  };

  if (query.search) {
    filter.name = {
      $regex: escapeRegex(query.search),
      $options: "i",
    };
  }

  if (query.status) {
    filter.status = query.status;
  }

  if (query.category) {
    filter.category = toObjectId(query.category);
  }

  if (query.brand) {
    filter.brand = toObjectId(query.brand);
  }

  const { items, totalItems } = await getFacetPage({
    model: CatalogModel,
    match: filter,
    sort: getSort(query),
    skip,
    limit,
    itemStages: [
      {
        $lookup: {
          from: Category.collection.name,
          localField: "category",
          foreignField: "_id",
          as: "category",
          pipeline: [{ $project: { name: 1, status: 1 } }],
        },
      },
      {
        $lookup: {
          from: Brand.collection.name,
          localField: "brand",
          foreignField: "_id",
          as: "brand",
          pipeline: [{ $project: { name: 1, status: 1, brandLogo: 1 } }],
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      { $unwind: { path: "$brand", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          name: 1,
          category: 1,
          brand: 1,
          status: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ],
  });

  return createPaginationResponse({
    items,
    page,
    limit,
    totalItems,
  });
};

export const getCatalogModelByIdService = async (catalogModelId) => {
  const catalogModel = await CatalogModel.findOne({
    _id: catalogModelId,
    isDeleted: false,
  })
    .populate("category", "name status categoryImage")
    .populate("brand", "name status brandLogo")
    .lean();

  if (!catalogModel) {
    throw ApiError(404, "Catalog model not found");
  }

  return catalogModel;
};

export const updateCatalogModelService = async (catalogModelId, payload) => {
  const catalogModel = await findCatalogModelOrFail(catalogModelId);

  const finalName =
    payload.name !== undefined ? payload.name.trim() : catalogModel.name;

  const finalCategory =
    payload.category !== undefined ? payload.category : catalogModel.category;

  const finalBrand =
    payload.brand !== undefined ? payload.brand : catalogModel.brand;

  await findCategoryOrFail(finalCategory);

  await validateBrandRelationship({
    brandId: finalBrand,
    categoryId: finalCategory,
  });

  await ensureCatalogModelNotDuplicate({
    name: finalName,
    category: finalCategory,
    brand: finalBrand,
    excludeId: catalogModelId,
  });

  const relationshipChanging =
    String(finalCategory) !== String(catalogModel.category) ||
    String(finalBrand) !== String(catalogModel.brand);

  if (relationshipChanging) {
    const linkedVariantExists = await Variant.exists({
      catalogModel: catalogModelId,
      isDeleted: false,
    });

    if (linkedVariantExists) {
      throw ApiError(
        409,
        "Model category or brand cannot be changed because variants are linked with it",
      );
    }
  }

  if (payload.name !== undefined) {
    catalogModel.name = payload.name.trim();
  }

  if (payload.category !== undefined) {
    catalogModel.category = payload.category;
  }

  if (payload.brand !== undefined) {
    catalogModel.brand = payload.brand;
  }

  await catalogModel.save();

  return CatalogModel.findById(catalogModel._id)
    .populate("category", "name status")
    .populate("brand", "name status brandLogo")
    .lean();
};

export const updateCatalogModelStatusService = async (
  catalogModelId,
  status,
) => {
  const catalogModel = await findCatalogModelOrFail(catalogModelId);

  catalogModel.status = status;
  await catalogModel.save();

  return CatalogModel.findById(catalogModel._id)
    .populate("category", "name status")
    .populate("brand", "name status")
    .lean();
};

export const deleteCatalogModelService = async (catalogModelId) => {
  const catalogModel = await findCatalogModelOrFail(catalogModelId);

  const linkedVariantExists = await Variant.exists({
    catalogModel: catalogModelId,
    isDeleted: false,
  });

  if (linkedVariantExists) {
    throw ApiError(
      409,
      "Model cannot be deleted because variants are linked with it",
    );
  }

  catalogModel.status = "INACTIVE";
  catalogModel.isDeleted = true;

  await catalogModel.save();

  return null;
};

export const getCatalogModelOptionsService = async (query, language = "en") => {
  const filter = {
    isDeleted: false,
    status: query.status || "ACTIVE",
  };

  if (query.category) {
    filter.category = toOptionalObjectId(query.category);
  }

  if (query.brand) {
    filter.brand = toOptionalObjectId(query.brand);
  }

  if (query.excludeCatalogModelId) {
    filter._id = {
      $ne: toOptionalObjectId(query.excludeCatalogModelId),
    };
  }

  if (query.search) filter.name = new RegExp(escapeRegex(query.search), "i");

  const models = await CatalogModel.aggregate([
    { $match: filter },
    { $sort: query.page ? { name: 1, _id: 1 } : { name: 1 } },
    ...optionPageStages(query),
    {
      $project: {
        name: 1,
        category: 1,
        brand: 1,
        status: 1,
        translations: 1,
      },
    },
  ]);

  return translateDocuments({
    documents: models,
    model: CatalogModel,
    language,
    paths: ["name"],
  });
};

/*
|--------------------------------------------------------------------------
| Variant duplicate helper
|--------------------------------------------------------------------------
*/

const ensureVariantNotDuplicate = async ({
  name,
  category,
  brand,
  catalogModel,
  excludeId = null,
}) => {
  const filter = {
    name: createExactRegex(name),
    category,
    brand,
    catalogModel,
    isDeleted: false,
  };

  if (excludeId) {
    filter._id = {
      $ne: excludeId,
    };
  }

  const existingVariant = await Variant.findOne(filter);

  if (existingVariant) {
    throw ApiError(409, "Variant already exists for the selected model");
  }
};

/*
|--------------------------------------------------------------------------
| Variant services
|--------------------------------------------------------------------------
*/

export const createVariantService = async (payload) => {
  await findCategoryOrFail(payload.category);

  await validateBrandRelationship({
    brandId: payload.brand,
    categoryId: payload.category,
  });

  await validateCatalogModelRelationship({
    catalogModelId: payload.catalogModel,
    categoryId: payload.category,
    brandId: payload.brand,
  });

  await ensureVariantNotDuplicate({
    name: payload.name,
    category: payload.category,
    brand: payload.brand,
    catalogModel: payload.catalogModel,
  });

  const variant = await Variant.create({
    name: payload.name.trim(),
    category: payload.category,
    brand: payload.brand,
    catalogModel: payload.catalogModel,
    status: payload.status || "ACTIVE",
  });

  return Variant.findById(variant._id)
    .populate("category", "name status")
    .populate("brand", "name status brandLogo")
    .populate("catalogModel", "name status")
    .lean();
};

export const getVariantsService = async (query) => {
  const { page, limit, skip } = getPagination(query);

  const filter = {
    isDeleted: false,
  };

  if (query.search) {
    filter.name = {
      $regex: escapeRegex(query.search),
      $options: "i",
    };
  }

  if (query.status) {
    filter.status = query.status;
  }

  if (query.category) {
    filter.category = toObjectId(query.category);
  }

  if (query.brand) {
    filter.brand = toObjectId(query.brand);
  }

  if (query.catalogModel) {
    filter.catalogModel = toObjectId(query.catalogModel);
  }

  const { items, totalItems } = await getFacetPage({
    model: Variant,
    match: filter,
    sort: getSort(query),
    skip,
    limit,
    itemStages: [
      {
        $lookup: {
          from: Category.collection.name,
          localField: "category",
          foreignField: "_id",
          as: "category",
          pipeline: [{ $project: { name: 1, status: 1 } }],
        },
      },
      {
        $lookup: {
          from: Brand.collection.name,
          localField: "brand",
          foreignField: "_id",
          as: "brand",
          pipeline: [{ $project: { name: 1, status: 1, brandLogo: 1 } }],
        },
      },
      {
        $lookup: {
          from: CatalogModel.collection.name,
          localField: "catalogModel",
          foreignField: "_id",
          as: "catalogModel",
          pipeline: [{ $project: { name: 1, status: 1 } }],
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      { $unwind: { path: "$brand", preserveNullAndEmptyArrays: true } },
      { $unwind: { path: "$catalogModel", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          name: 1,
          category: 1,
          brand: 1,
          catalogModel: 1,
          status: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ],
  });

  return createPaginationResponse({
    items,
    page,
    limit,
    totalItems,
  });
};

export const getVariantByIdService = async (variantId) => {
  const variant = await Variant.findOne({
    _id: variantId,
    isDeleted: false,
  })
    .populate("category", "name status categoryImage")
    .populate("brand", "name status brandLogo")
    .populate("catalogModel", "name status")
    .lean();

  if (!variant) {
    throw ApiError(404, "Variant not found");
  }

  return variant;
};

export const updateVariantService = async (variantId, payload) => {
  const variant = await findVariantOrFail(variantId);

  const finalName =
    payload.name !== undefined ? payload.name.trim() : variant.name;

  const finalCategory =
    payload.category !== undefined ? payload.category : variant.category;

  const finalBrand =
    payload.brand !== undefined ? payload.brand : variant.brand;

  const finalCatalogModel =
    payload.catalogModel !== undefined
      ? payload.catalogModel
      : variant.catalogModel;

  await findCategoryOrFail(finalCategory);

  await validateBrandRelationship({
    brandId: finalBrand,
    categoryId: finalCategory,
  });

  await validateCatalogModelRelationship({
    catalogModelId: finalCatalogModel,
    categoryId: finalCategory,
    brandId: finalBrand,
  });

  await ensureVariantNotDuplicate({
    name: finalName,
    category: finalCategory,
    brand: finalBrand,
    catalogModel: finalCatalogModel,
    excludeId: variantId,
  });

  if (payload.name !== undefined) {
    variant.name = payload.name.trim();
  }

  if (payload.category !== undefined) {
    variant.category = payload.category;
  }

  if (payload.brand !== undefined) {
    variant.brand = payload.brand;
  }

  if (payload.catalogModel !== undefined) {
    variant.catalogModel = payload.catalogModel;
  }

  await variant.save();

  return Variant.findById(variant._id)
    .populate("category", "name status")
    .populate("brand", "name status brandLogo")
    .populate("catalogModel", "name status")
    .lean();
};

export const updateVariantStatusService = async (variantId, status) => {
  const variant = await findVariantOrFail(variantId);

  variant.status = status;
  await variant.save();

  return Variant.findById(variant._id)
    .populate("category", "name status")
    .populate("brand", "name status")
    .populate("catalogModel", "name status")
    .lean();
};

export const deleteVariantService = async (variantId) => {
  const variant = await findVariantOrFail(variantId);

  variant.status = "INACTIVE";
  variant.isDeleted = true;

  await variant.save();

  return null;
};

export const getVariantOptionsService = async (query, language = "en") => {
  const filter = {
    isDeleted: false,
    status: query.status || "ACTIVE",
  };

  if (query.category) {
    filter.category = toOptionalObjectId(query.category);
  }

  if (query.brand) {
    filter.brand = toOptionalObjectId(query.brand);
  }

  if (query.catalogModel) {
    filter.catalogModel = toOptionalObjectId(query.catalogModel);
  }

  if (query.excludeVariantId) {
    filter._id = {
      $ne: toOptionalObjectId(query.excludeVariantId),
    };
  }

  if (query.search) filter.name = new RegExp(escapeRegex(query.search), "i");

  const variants = await Variant.aggregate([
    { $match: filter },
    { $sort: query.page ? { name: 1, _id: 1 } : { name: 1 } },
    ...optionPageStages(query),
    {
      $project: {
        name: 1,
        category: 1,
        brand: 1,
        catalogModel: 1,
        status: 1,
        translations: 1,
      },
    },
  ]);

  return translateDocuments({
    documents: variants,
    model: Variant,
    language,
    paths: ["name"],
  });
};

/*
|--------------------------------------------------------------------------
| Facet option services
|--------------------------------------------------------------------------
*/

const findFacetOptionOrFail = async (facetOptionId) => {
  const facetOption = await FacetOption.findOne({
    _id: facetOptionId,
    isDeleted: false,
  });

  if (!facetOption) {
    throw ApiError(404, "Body type option not found");
  }

  return facetOption;
};

const resolveMenuCategoryForFacetOptions = async ({ category, categoryKey }) => {
  if (category) {
    return findCategoryOrFail(category);
  }

  const group = getMenuGroupByKey(categoryKey);

  if (!group) {
    return null;
  }

  return Category.findOne({
    isDeleted: false,
    status: "ACTIVE",
    parentCategory: group.parentCategory,
    name: {
      $in: getMenuCategoryNames(group).map(createExactRegex),
    },
  });
};

const ensureFacetOptionNotDuplicate = async ({
  category,
  facetKey,
  value,
  excludeId = null,
}) => {
  const filter = {
    category,
    facetKey,
    value,
    isDeleted: false,
  };

  if (excludeId) {
    filter._id = { $ne: excludeId };
  }

  const existing = await FacetOption.findOne(filter);

  if (existing) {
    throw ApiError(409, "Body type option already exists in this category");
  }
};

export const createFacetOptionService = async (payload) => {
  await findCategoryOrFail(payload.category);

  const label = payload.label.trim();
  const value = payload.value || createSearchValue(label);
  const facetKey = payload.facetKey || "type";

  await ensureFacetOptionNotDuplicate({
    category: payload.category,
    facetKey,
    value,
  });

  const facetOption = await FacetOption.create({
    category: payload.category,
    facetKey,
    label,
    value,
    status: payload.status || "ACTIVE",
  });

  return FacetOption.findById(facetOption._id)
    .populate("category", "name parentCategory vehicleFormType status")
    .lean();
};

export const getFacetOptionsService = async (query) => {
  const { page, limit, skip } = getPagination(query);

  const filter = {
    isDeleted: false,
  };

  if (query.search) {
    filter.label = {
      $regex: escapeRegex(query.search),
      $options: "i",
    };
  }

  if (query.status) {
    filter.status = query.status;
  }

  if (query.category) {
    filter.category = toObjectId(query.category);
  }

  if (query.facetKey) {
    filter.facetKey = query.facetKey;
  }

  const { items, totalItems } = await getFacetPage({
    model: FacetOption,
    match: filter,
    sort: { label: 1 },
    skip,
    limit,
    itemStages: [
      {
        $lookup: {
          from: Category.collection.name,
          localField: "category",
          foreignField: "_id",
          as: "category",
          pipeline: [
            {
              $project: {
                name: 1,
                parentCategory: 1,
                vehicleFormType: 1,
                status: 1,
              },
            },
          ],
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          category: 1,
          facetKey: 1,
          name: "$label",
          label: 1,
          value: 1,
          status: 1,
          createdAt: 1,
          updatedAt: 1,
        },
      },
    ],
  });

  return createPaginationResponse({
    items,
    page,
    limit,
    totalItems,
  });
};

export const getFacetOptionOptionsService = async (query, language = "en") => {
  const category = await resolveMenuCategoryForFacetOptions(query);

  if (!category) {
    return [];
  }

  const criteria = {
    category: category._id,
    facetKey: query.facetKey || "type",
    isDeleted: false,
    status: query.status || "ACTIVE",
  };
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    criteria.$or = [{ label: pattern }, { value: pattern }];
  }
  const lookup = FacetOption.find(criteria)
    .sort(query.page ? { label: 1, _id: 1 } : { label: 1 })
    .select("category facetKey label value status translations");
  if (query.page) lookup.skip((query.page - 1) * query.limit).limit(query.limit + 1);
  const options = await lookup.lean();

  if (options.length) {
    await translateDocuments({
      documents: options,
      model: FacetOption,
      language,
      paths: ["label"],
    });

    return options.map(getFacetOptionPayload);
  }

  return [];
};

export const updateFacetOptionService = async (facetOptionId, payload) => {
  const facetOption = await findFacetOptionOrFail(facetOptionId);

  const nextCategory = payload.category || facetOption.category;
  const nextLabel =
    payload.label !== undefined ? payload.label.trim() : facetOption.label;
  const nextFacetKey = payload.facetKey || facetOption.facetKey || "type";
  const nextValue = payload.value || createSearchValue(nextLabel);

  await findCategoryOrFail(nextCategory);

  await ensureFacetOptionNotDuplicate({
    category: nextCategory,
    facetKey: nextFacetKey,
    value: nextValue,
    excludeId: facetOptionId,
  });

  facetOption.category = nextCategory;
  facetOption.facetKey = nextFacetKey;
  facetOption.label = nextLabel;
  facetOption.value = nextValue;

  if (payload.status !== undefined) {
    facetOption.status = payload.status;
  }

  await facetOption.save();

  return FacetOption.findById(facetOption._id)
    .populate("category", "name parentCategory vehicleFormType status")
    .lean();
};

export const updateFacetOptionStatusService = async (facetOptionId, status) => {
  const facetOption = await findFacetOptionOrFail(facetOptionId);

  facetOption.status = status;
  await facetOption.save();

  return FacetOption.findById(facetOption._id)
    .populate("category", "name parentCategory vehicleFormType status")
    .lean();
};

export const deleteFacetOptionService = async (facetOptionId) => {
  const facetOption = await findFacetOptionOrFail(facetOptionId);

  facetOption.status = "INACTIVE";
  facetOption.isDeleted = true;
  await facetOption.save();

  return null;
};

/*
|--------------------------------------------------------------------------
| Catalog overview
|--------------------------------------------------------------------------
*/

export const getCatalogOverviewService = async () => {
  const [
    totalCategories,
    activeCategories,
    vehicleCategories,
    equipmentCategories,
    totalBrands,
    activeBrands,
    totalModels,
    activeModels,
    totalVariants,
    activeVariants,
    totalFacetOptions,
    activeFacetOptions,
    totalListingAttributes,
    activeListingAttributes,
    totalDealerProfileMasters,
    activeDealerProfileMasters,
  ] = await Promise.all([
    Category.countDocuments({
      isDeleted: false,
    }),

    Category.countDocuments({
      isDeleted: false,
      status: "ACTIVE",
    }),

    Category.countDocuments({
      isDeleted: false,
      parentCategory: "VEHICLE",
    }),

    Category.countDocuments({
      isDeleted: false,
      parentCategory: "EQUIPMENT",
    }),

    Brand.countDocuments({
      isDeleted: false,
    }),

    Brand.countDocuments({
      isDeleted: false,
      status: "ACTIVE",
    }),

    CatalogModel.countDocuments({
      isDeleted: false,
    }),

    CatalogModel.countDocuments({
      isDeleted: false,
      status: "ACTIVE",
    }),

    Variant.countDocuments({
      isDeleted: false,
    }),

    Variant.countDocuments({
      isDeleted: false,
      status: "ACTIVE",
    }),

    FacetOption.countDocuments({
      isDeleted: false,
    }),

    FacetOption.countDocuments({
      isDeleted: false,
      status: "ACTIVE",
    }),

    ListingAttributeMaster.countDocuments({}),

    ListingAttributeMaster.countDocuments({
      isActive: true,
    }),

    DealerProfileMaster.countDocuments({}),

    DealerProfileMaster.countDocuments({
      isActive: true,
    }),
  ]);

  return {
    categories: {
      total: totalCategories,
      active: activeCategories,
      inactive: totalCategories - activeCategories,
      vehicle: vehicleCategories,
      equipment: equipmentCategories,
    },

    brands: {
      total: totalBrands,
      active: activeBrands,
      inactive: totalBrands - activeBrands,
    },

    models: {
      total: totalModels,
      active: activeModels,
      inactive: totalModels - activeModels,
    },

    variants: {
      total: totalVariants,
      active: activeVariants,
      inactive: totalVariants - activeVariants,
    },

    bodyTypes: {
      total: totalFacetOptions,
      active: activeFacetOptions,
      inactive: totalFacetOptions - activeFacetOptions,
    },

    listingAttributes: {
      total: totalListingAttributes,
      active: activeListingAttributes,
      inactive: totalListingAttributes - activeListingAttributes,
    },

    dealerProfileMasters: {
      total: totalDealerProfileMasters,
      active: activeDealerProfileMasters,
      inactive: totalDealerProfileMasters - activeDealerProfileMasters,
    },
  };
};

/*
|--------------------------------------------------------------------------
| Public catalog mega menu
|--------------------------------------------------------------------------
*/

export const getCatalogMegaMenuService = async (language = "en") => {
  const menuCategoryNames = CATALOG_MENU_GROUPS.flatMap(getMenuCategoryNames);

  const categories = await Category.aggregate([
    {
      $match: {
        isDeleted: false,
        status: "ACTIVE",
        name: {
          $in: menuCategoryNames.map(createExactRegex),
        },
      },
    },
    {
      $project: {
        name: 1,
        parentCategory: 1,
        status: 1,
        categoryImage: 1,
        megaMenuImage: 1,
        translations: 1,
      },
    },
  ]);

  const categoryByName = new Map(
    categories.map((category) => [normalizeLookupValue(category.name), category]),
  );

  const categoryIds = categories.map((category) => category._id);

  const brands = await Brand.aggregate([
    {
      $match: {
        isDeleted: false,
        status: "ACTIVE",
        category: {
          $in: categoryIds,
        },
      },
    },
    { $sort: { name: 1 } },
    {
      $project: {
        name: 1,
        category: 1,
        status: 1,
        brandLogo: 1,
        translations: 1,
      },
    },
  ]);

  const brandsByCategory = brands.reduce((result, brand) => {
    const categoryId = String(brand.category);

    if (!result.has(categoryId)) {
      result.set(categoryId, []);
    }

    result.get(categoryId).push(brand);

    return result;
  }, new Map());

  const facetOptions = await FacetOption.find({
    isDeleted: false,
    status: "ACTIVE",
    facetKey: "type",
    category: { $in: categoryIds },
  })
    .sort({ label: 1 })
    .select("category label value translations")
    .lean();

  await Promise.all([
    translateDocuments({
      documents: categories,
      model: Category,
      language,
      paths: ["name"],
    }),
    translateDocuments({
      documents: brands,
      model: Brand,
      language,
      paths: ["name"],
    }),
    translateDocuments({
      documents: facetOptions,
      model: FacetOption,
      language,
      paths: ["label"],
    }),
  ]);

  const facetOptionsByCategory = facetOptions.reduce((result, option) => {
    const categoryId = String(option.category);

    if (!result.has(categoryId)) {
      result.set(categoryId, []);
    }

    result.get(categoryId).push(getFacetOptionPayload(option));

    return result;
  }, new Map());

  const groups = CATALOG_MENU_GROUPS.map((rawGroupConfig) => {
    const groupConfig = getMenuLabels(rawGroupConfig, language);
    const category = getMenuCategoryNames(groupConfig)
      .map((name) => categoryByName.get(normalizeLookupValue(name)))
      .find(Boolean);

    if (!category || category.parentCategory !== groupConfig.parentCategory) {
      return null;
    }

    const categoryId = String(category._id);
    const categoryBrands = brandsByCategory.get(categoryId) || [];
    const menuFacetOptions = facetOptionsByCategory.get(categoryId) || [];
    const baseParams = {
      category: groupConfig.key,
      categoryId,
    };

    const brandTabs = ["new", "used", "rental"].map((listingType) => {
      const listingTypeLabel =
        language === "ar"
          ? ARABIC_MENU_LABELS[listingType]
          : `${listingType[0].toUpperCase()}${listingType.slice(1)}`;

      return {
      key: listingType,
      label: `${listingTypeLabel} ${groupConfig.singularLabel}`,
      contentTitle: `${listingTypeLabel} ${groupConfig.singularLabel}`,
      contentType: "brands",
      columnCount: groupConfig.brandColumns,
      viewAllHref: createSearchHref({
        ...baseParams,
        listingType,
      }),
      items: mapMenuItems(categoryBrands, {
        ...baseParams,
        listingType,
      }),
      };
    });

    return {
      key: groupConfig.key,
      label: groupConfig.label,
      categoryId,
      parentCategory: category.parentCategory,
      categoryImage: category.categoryImage || null,
      megaMenuImage: category.megaMenuImage || null,
      viewAllHref: createSearchHref(baseParams),
      tabs: [
        ...brandTabs,
        {
          key: groupConfig.facetLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          label: groupConfig.facetLabel,
          contentTitle: groupConfig.facetLabel,
          contentType: "facets",
          columnCount: groupConfig.facetColumns,
          viewAllHref: createSearchHref({
            ...baseParams,
          }),
          items: mapFacetOptionsToMenuItems({
            options: menuFacetOptions,
            categoryKey: groupConfig.key,
            categoryId,
          }),
        },
      ],
    };
  }).filter(Boolean);

  return {
    groups,
  };
};
