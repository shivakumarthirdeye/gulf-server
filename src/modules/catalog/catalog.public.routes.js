import express from "express";

import validateRequest from "../../middlewares/validateRequest.middleware.js";

import {
  categoryOptionsQuerySchema,
  brandOptionsQuerySchema,
  catalogModelOptionsQuerySchema,
  facetOptionOptionsQuerySchema,
  variantOptionsQuerySchema,
} from "./catalog.validation.js";

import {
  listingAttributeMasterOptionsQuerySchema,
} from "./listingAttributeMaster.validation.js";

import {
  dealerProfileMasterOptionsQuerySchema,
} from "./dealerProfileMaster.validation.js";

import {
  getCatalogMegaMenu,
  getCategoryOptions,
  getBrandOptions,
  getCatalogModelOptions,
  getFacetOptionOptions,
  getVariantOptions,
} from "./catalog.controller.js";

import {
  getListingAttributesForCategory,
} from "./listingAttributeMaster.controller.js";

import {
  getDealerProfileMasterOptions,
} from "./dealerProfileMaster.controller.js";

const router = express.Router();

router.get("/menu", getCatalogMegaMenu);


router.get(
  "/categories/options",
  validateRequest(categoryOptionsQuerySchema, "query"),
  getCategoryOptions
);

router.get(
  "/brands/options",
  validateRequest(brandOptionsQuerySchema, "query"),
  getBrandOptions
);

router.get(
  "/models/options",
  validateRequest(catalogModelOptionsQuerySchema, "query"),
  getCatalogModelOptions
);

router.get(
  "/variants/options",
  validateRequest(variantOptionsQuerySchema, "query"),
  getVariantOptions
);

router.get(
  "/facet-options/options",
  validateRequest(facetOptionOptionsQuerySchema, "query"),
  getFacetOptionOptions
);

router.get(
  "/listing-attributes/options",
  validateRequest(listingAttributeMasterOptionsQuerySchema, "query"),
  getListingAttributesForCategory,
);

router.get(
  "/dealer-profile-masters/options",
  validateRequest(dealerProfileMasterOptionsQuerySchema, "query"),
  getDealerProfileMasterOptions,
);

export default router;
