import express from "express";
import * as seoController from "./seo.controller.js";
import {
  pageTypeParamSchema,
  seoCountryQuerySchema,
} from "./seo.validation.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";

const router = express.Router();

// Public SEO endpoint - no admin authentication required
router.get(
  "/:pageType",
  validateRequest(seoCountryQuerySchema, "query"),
  validateRequest(pageTypeParamSchema, "params"),
  seoController.getSeoSetting
);

export default router;
