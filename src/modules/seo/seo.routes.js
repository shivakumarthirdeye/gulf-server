import express from "express";
import * as seoController from "./seo.controller.js";
import { pageTypeParamSchema, updateSeoBodySchema, seoCountryQuerySchema } from "./seo.validation.js";
import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";

const router = express.Router();

// Public read — no auth. Used by the storefront to render <head> metadata.
router.get(
  "/public/:pageType",
  validateRequest(seoCountryQuerySchema, "query"),
  validateRequest(pageTypeParamSchema, "params"),
  seoController.getSeoSetting
);

// Everything below stays admin-only.
router.use(authenticateAdmin);

router.get("/", validateRequest(seoCountryQuerySchema, "query"), seoController.getAllSeoSettings);

router.get(
  "/:pageType",
  validateRequest(seoCountryQuerySchema, "query"),
  validateRequest(pageTypeParamSchema, "params"),
  seoController.getAdminSeoSetting
);

router.put(
  "/:pageType",
  validateRequest(seoCountryQuerySchema, "query"),
  validateRequest(pageTypeParamSchema, "params"),
  validateRequest(updateSeoBodySchema, "body"),
  seoController.updateSeoSetting
);

export default router;
