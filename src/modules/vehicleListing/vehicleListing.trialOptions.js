import Joi from "joi";
import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  getBrandOptionsService,
  getCatalogModelOptionsService,
  getCategoryOptionsService,
  getFacetOptionOptionsService,
  getVariantOptionsService,
} from "../catalog/catalog.service.js";
import { getListingAttributeOptionPage, getListingAttributesForCategoryService } from "../catalog/listingAttributeMaster.service.js";
import { getTrialSubscriptionPlans } from "../subscriptionPlan/subscriptionPlan.service.js";
import { getUsersService } from "../user/user.service.js";
import { searchListingBehalfDealersService } from "./vehicleListing.admin.service.js";

const objectId = Joi.string().hex().length(24);
const catalog = {
  brands: getBrandOptionsService,
  models: getCatalogModelOptionsService,
  variants: getVariantOptionsService,
  facets: getFacetOptionOptionsService,
};

export const trialOptionsQuerySchema = Joi.object({
  kind: Joi.string().valid("categories", "attributes", "attributeOptions", "plans", "dealers", "users", ...Object.keys(catalog)).required(),
  category: objectId.when("kind", { is: Joi.valid("attributes", "attributeOptions", ...Object.keys(catalog)), then: Joi.required() }),
  brand: objectId.when("kind", { is: Joi.valid("models", "variants"), then: Joi.required() }),
  catalogModel: objectId.when("kind", { is: "variants", then: Joi.required() }),
  key: Joi.string().max(100).when("kind", { is: "attributeOptions", then: Joi.required() }),
  planCategory: Joi.string().valid("CARS_BIKES", "COMMERCIAL_VEHICLES", "HEAVY_EQUIPMENT")
    .when("kind", { is: "plans", then: Joi.required() }),
  addOn: Joi.boolean().default(false),
  id: objectId,
  search: Joi.string().trim().max(100).allow("").default(""),
  page: Joi.number().integer().min(1).max(10000).default(1),
  limit: Joi.number().integer().min(1).max(20).default(20),
});

const pack = (rows, limit) => ({ items: rows.slice(0, limit), hasMore: rows.length > limit });

export async function getTrialOptionsPage(query) {
  const { kind, page, limit, search } = query;

  if (kind === "categories") {
    const categories = await getCategoryOptionsService({ status: "ACTIVE" });
    const term = search.toLowerCase();
    const matching = categories.filter((category) => (!query.id || String(category._id) === query.id)
      && String(category.name).toLowerCase().includes(term));
    const start = (page - 1) * limit;
    return pack(matching.slice(start, start + limit + 1), limit);
  }

  if (kind === "attributes") {
    return getListingAttributesForCategoryService({ categoryId: query.category, metadataOnly: true });
  }

  if (kind === "users") {
    const result = await getUsersService({ page, limit, search, status: "ACTIVE", excludeDealerUsers: true });
    return { items: result.users, hasMore: result.pagination.hasNextPage };
  }

  if (kind === "dealers") return pack(await searchListingBehalfDealersService({ query }), limit);
  if (kind === "plans") return pack(await getTrialSubscriptionPlans(query), limit);
  if (kind === "attributeOptions") return pack(await getListingAttributeOptionPage(query), limit);
  return pack(await catalog[kind]({ ...query, status: "ACTIVE", facetKey: "type" }), limit);
}

export const getTrialOptions = asyncHandler(async (req, res) => {
  const result = await getTrialOptionsPage(req.validated.query);
  return ApiResponse(res, 200, result, "Testing form options fetched successfully");
});
