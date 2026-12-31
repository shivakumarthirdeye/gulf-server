import mongoose from "mongoose";

import ApiError from "../../utils/ApiError.js";
import Category from "./models/category.model.js";
import ListingAttributeMaster from "./models/listingAttributeMaster.model.js";

const escapeRegex = (value = "") =>
  String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const createAttributeValue = (value = "") =>
  String(value)
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\([^)]*\)/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const COLOR_ATTRIBUTE_KEYS = new Set(["exteriorColor", "interiorColor"]);
const DISABLED_CREATE_ATTRIBUTE_KEYS = new Set(["availability"]);
const normalizeAttributeKey = (key = "") => String(key).trim().toLowerCase();

const assertCreateAttributeIsAllowed = (key = "") => {
  if (DISABLED_CREATE_ATTRIBUTE_KEYS.has(normalizeAttributeKey(key))) {
    throw ApiError(400, "Availability is no longer supported as a listing attribute");
  }
};

const normalizeHexColor = (value = "") => {
  const raw = String(value).trim();
  const withoutHash = raw.startsWith("#") ? raw.slice(1) : raw;

  if (!/^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(withoutHash)) {
    return "";
  }

  const fullHex =
    withoutHash.length === 3
      ? withoutHash
          .split("")
          .map((char) => `${char}${char}`)
          .join("")
      : withoutHash;

  return `#${fullHex.toLowerCase()}`;
};

const getPagination = ({ page = 1, limit = 10 }) => {
  const currentPage = Number(page);
  const currentLimit = Number(limit);

  return {
    page: currentPage,
    limit: currentLimit,
    skip: (currentPage - 1) * currentLimit,
  };
};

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

const normalizeOptions = (options = [], attributeKey = "") => {
  const byValue = new Map();
  const normalizedOptions = [];
  const isColorAttribute = COLOR_ATTRIBUTE_KEYS.has(attributeKey);

  options.forEach((option) => {
    const label = String(option.label || "").trim();
    const value = isColorAttribute
      ? normalizeHexColor(option.value)
      : label;

    if (isColorAttribute && label && !value) {
      throw ApiError(400, `${label} must have a valid HEX color value`);
    }

    if (!label || !value) {
      return;
    }

    if (byValue.has(value)) {
      throw ApiError(400, `Duplicate option value "${value}"`);
    }

    byValue.set(value, true);
    normalizedOptions.push({
      value,
      label,
      isActive: option.isActive !== false,
    });
  });

  return normalizedOptions;
};

const getPublicAttributePayload = (attribute) => ({
  _id: attribute._id,
  categoryId: attribute.categoryId,
  key: attribute.key,
  label: attribute.label,
  inputType: attribute.inputType,
  isRequired: attribute.isRequired,
  options: (attribute.options || [])
    .filter((option) => option.isActive)
    .map((option) => ({
      value: option.value,
      label: option.label,
    })),
});

export const getListingAttributeMastersService = async (query) => {
  const { page, limit, skip } = getPagination(query);
  const filter = { key: { $nin: Array.from(DISABLED_CREATE_ATTRIBUTE_KEYS) } };

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), "i");
    filter.$or = [{ key: regex }, { label: regex }, { "options.label": regex }];
  }

  if (query.categoryId) {
    filter.categoryId = new mongoose.Types.ObjectId(query.categoryId);
  }

  if (query.key) {
    filter.key = DISABLED_CREATE_ATTRIBUTE_KEYS.has(normalizeAttributeKey(query.key))
      ? "__disabled__"
      : query.key;
  }

  if (query.isActive !== undefined) {
    filter.isActive = query.isActive;
  }

  const [result = {}] = await ListingAttributeMaster.aggregate([
    { $match: filter },
    {
      $facet: {
        items: [
          { $sort: { "category.name": 1, label: 1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: Category.collection.name,
              localField: "categoryId",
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
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);

  const totalItems = result.metadata?.[0]?.totalItems || 0;
  const totalPages = Math.ceil(totalItems / limit);

  return {
    items: result.items || [],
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

export const getListingAttributesForCategoryService = async ({
  categoryId,
  isActive = true,
  metadataOnly = false,
}) => {
  await findCategoryOrFail(categoryId);

  const filter = {
    categoryId,
    showInCreateListing: true,
  };

  if (isActive) {
    filter.isActive = true;
  }

  if (metadataOnly) {
    const rows = await ListingAttributeMaster.aggregate([
      { $match: { ...filter, categoryId: new mongoose.Types.ObjectId(categoryId) } },
      { $sort: { label: 1 } },
      { $project: {
        key: 1, label: 1, inputType: 1, isRequired: 1,
        hasOptions: { $anyElementTrue: [{ $map: {
          input: { $ifNull: ["$options", []] }, as: "option", in: "$$option.isActive",
        } }] },
      } },
    ]);
    return rows.filter(({ key }) => !DISABLED_CREATE_ATTRIBUTE_KEYS.has(normalizeAttributeKey(key)));
  }

  const attributes = await ListingAttributeMaster.find(filter)
    .sort({ label: 1 })
    .lean();

  return attributes
    .filter((attribute) => !DISABLED_CREATE_ATTRIBUTE_KEYS.has(normalizeAttributeKey(attribute.key)))
    .map(getPublicAttributePayload);
};

export const getListingAttributeOptionPage = async ({ category, key, search, page, limit }) => {
  if (DISABLED_CREATE_ATTRIBUTE_KEYS.has(normalizeAttributeKey(key))) return [];
  const match = { categoryId: new mongoose.Types.ObjectId(category), key, isActive: true, showInCreateListing: true };
  const options = { $filter: {
    input: { $ifNull: ["$options", []] },
    as: "option",
    cond: { $and: [
      { $eq: ["$$option.isActive", true] },
      ...(search ? [{ $or: ["label", "value"].map((field) => ({
        $regexMatch: { input: "$$option." + field, regex: escapeRegex(search), options: "i" },
      })) }] : []),
    ] },
  } };
  const [row] = await ListingAttributeMaster.aggregate([
    { $match: match },
    { $project: { options: { $slice: [options, (page - 1) * limit, limit + 1] } } },
  ]);
  return row?.options || [];
};

export const createListingAttributeMasterService = async (payload) => {
  await findCategoryOrFail(payload.categoryId);
  assertCreateAttributeIsAllowed(payload.key);

  const attribute = await ListingAttributeMaster.create({
    categoryId: payload.categoryId,
    key: payload.key.trim(),
    label: payload.label.trim(),
    inputType: payload.inputType || "select",
    isRequired: Boolean(payload.isRequired),
    isActive: payload.isActive !== false,
    showInCreateListing: true,
    options: normalizeOptions(payload.options || [], payload.key),
  });

  return ListingAttributeMaster.findById(attribute._id)
    .populate("categoryId", "name parentCategory vehicleFormType status")
    .lean();
};

export const updateListingAttributeMasterService = async (
  listingAttributeMasterId,
  payload,
) => {
  const attribute = await ListingAttributeMaster.findById(listingAttributeMasterId);

  if (!attribute) {
    throw ApiError(404, "Listing attribute not found");
  }

  assertCreateAttributeIsAllowed(attribute.key);

  if (payload.categoryId) {
    await findCategoryOrFail(payload.categoryId);
    attribute.categoryId = payload.categoryId;
  }

  if (payload.key !== undefined) {
    assertCreateAttributeIsAllowed(payload.key);
    attribute.key = payload.key.trim();
  }

  if (payload.label !== undefined) {
    attribute.label = payload.label.trim();
  }

  if (payload.inputType !== undefined) {
    attribute.inputType = payload.inputType;
  }

  if (payload.isRequired !== undefined) {
    attribute.isRequired = Boolean(payload.isRequired);
  }

  if (payload.isActive !== undefined) {
    attribute.isActive = Boolean(payload.isActive);
  }

  if (payload.options !== undefined) {
    attribute.options = normalizeOptions(payload.options, attribute.key);
  }

  attribute.showInCreateListing = true;

  await attribute.save();

  return ListingAttributeMaster.findById(attribute._id)
    .populate("categoryId", "name parentCategory vehicleFormType status")
    .lean();
};

export const deleteListingAttributeMasterService = async (
  listingAttributeMasterId,
) => {
  const attribute = await ListingAttributeMaster.findById(listingAttributeMasterId);

  if (!attribute) {
    throw ApiError(404, "Listing attribute not found");
  }

  attribute.isActive = false;
  await attribute.save();

  return null;
};

const isEmptyValue = (value) =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

const normalizeComparable = (value) => createAttributeValue(String(value || ""));

const getSectionValue = (data, key) => data?.[key];
const ELECTRIC_OPTIONAL_ATTRIBUTE_KEYS = new Set(["engineCapacity", "numberOfCylinders"]);

const isElectricFuelType = (data) =>
  String(data?.fuelType || "").trim().toLowerCase() === "electric";

const hasCatalogOtherValue = (data, key) => {
  if (key === "brand") return !isEmptyValue(data?.brandOther);
  if (key === "catalogModel") return !isEmptyValue(data?.catalogModelOther);
  if (key === "variantTrim") return Boolean(data?.variantIsOther) && !isEmptyValue(data?.variantTrim);
  return false;
};

export const validateListingAttributeValues = async ({
  categoryId,
  data,
  section,
  requiredKeys,
}) => {
  if (!categoryId || !["vehicleInfo", "specs", "features"].includes(section)) {
    return;
  }

  const attributes = await ListingAttributeMaster.find({
    categoryId,
    isActive: true,
  }).lean();

  if (!attributes.length) {
    return;
  }

  const submittedRequiredKeys = Array.isArray(requiredKeys)
    ? new Set(requiredKeys.map((key) => String(key)))
    : null;

  for (const attribute of attributes) {
    const key = normalizeAttributeKey(attribute.key);
    // VIN is optional free text validated by the vehicle listing request schema.
    if (DISABLED_CREATE_ATTRIBUTE_KEYS.has(key) || (section === "vehicleInfo" && key === "vinnumber")) {
      continue;
    }

    const hasSubmittedKey = Object.prototype.hasOwnProperty.call(
      data || {},
      attribute.key,
    );

    if (!hasSubmittedKey) {
      continue;
    }

    const value = getSectionValue(data, attribute.key);
    const hasOtherValue =
      section === "vehicleInfo" && hasCatalogOtherValue(data, attribute.key);

    const skipsRequiredForElectric =
      isElectricFuelType(data) && ELECTRIC_OPTIONAL_ATTRIBUTE_KEYS.has(attribute.key);

    const shouldEnforceRequired =
      attribute.isRequired &&
      !skipsRequiredForElectric &&
      (!submittedRequiredKeys || submittedRequiredKeys.has(attribute.key));

    if (shouldEnforceRequired && isEmptyValue(value) && !hasOtherValue) {
      throw ApiError(400, `${attribute.label} is required`);
    }

    if (hasOtherValue) {
      continue;
    }

    if (isEmptyValue(value)) {
      continue;
    }

    const activeOptions = (attribute.options || []).filter((option) => option.isActive);
    const allowedValues = new Set(
      activeOptions.flatMap((option) => [
        option.value,
        normalizeComparable(option.label),
      ]),
    );

    if (attribute.inputType === "multi_select") {
      if (!Array.isArray(value)) {
        throw ApiError(400, `${attribute.label} must be a list`);
      }

      const invalid = value.find((item) => !allowedValues.has(normalizeComparable(item)));

      if (invalid) {
        throw ApiError(400, `${invalid} is not a valid ${attribute.label} option`);
      }

      continue;
    }

    if (!allowedValues.has(normalizeComparable(value))) {
      throw ApiError(400, `${value} is not a valid ${attribute.label} option`);
    }
  }
};
