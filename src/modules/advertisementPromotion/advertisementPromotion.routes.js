import { Router } from "express";

import {
  authenticateAdmin,
  authorizeAdminRoles,
} from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  getAdvertisementPromotionSettings,
  updateAdvertisementLaunchOffer,
  updateAdvertisementPromotionBundle,
} from "./advertisementPromotion.controller.js";
import {
  advertisementPromotionBundleParamSchema,
  advertisementPromotionSettingsQuerySchema,
  updateAdvertisementLaunchOfferSchema,
  updateAdvertisementPromotionBundleSchema,
} from "./advertisementPromotion.validation.js";

const router = Router();
const allowAdvertisementWrite = authorizeAdminRoles("SUPER_ADMIN", "ADMIN");

router.use(authenticateAdmin);

router.get(
  "/",
  validateRequest(advertisementPromotionSettingsQuerySchema, "query"),
  getAdvertisementPromotionSettings,
);

router.patch(
  "/bundles/:bundleId",
  allowAdvertisementWrite,
  validateRequest(advertisementPromotionBundleParamSchema, "params"),
  validateRequest(updateAdvertisementPromotionBundleSchema, "body"),
  updateAdvertisementPromotionBundle,
);

router.patch(
  "/launch-offer",
  allowAdvertisementWrite,
  validateRequest(advertisementPromotionSettingsQuerySchema, "query"),
  validateRequest(updateAdvertisementLaunchOfferSchema, "body"),
  updateAdvertisementLaunchOffer,
);

export default router;
