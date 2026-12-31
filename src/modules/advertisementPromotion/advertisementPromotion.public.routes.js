import { Router } from "express";

import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  getAdvertisementPromotionSettings,
} from "./advertisementPromotion.controller.js";
import {
  advertisementPromotionSettingsQuerySchema,
} from "./advertisementPromotion.validation.js";

const router = Router();

router.get(
  "/",
  validateRequest(advertisementPromotionSettingsQuerySchema, "query"),
  getAdvertisementPromotionSettings,
);

export default router;
