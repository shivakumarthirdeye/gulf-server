import { Router } from "express";

import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  getAdminAnalyticsOverview,
  getAdminAnalyticsReports,
  getAdminAnalyticsRevenue,
} from "./analytics.controller.js";
import {
  analyticsDateRangeQuerySchema,
  analyticsOverviewQuerySchema,
} from "./analytics.validation.js";

const router = Router();

router.use(authenticateAdmin);

router.get(
  "/overview",
  validateRequest(analyticsOverviewQuerySchema, "query"),
  getAdminAnalyticsOverview,
);
router.get(
  "/revenue",
  validateRequest(analyticsDateRangeQuerySchema, "query"),
  getAdminAnalyticsRevenue,
);
router.get(
  "/reports",
  validateRequest(analyticsDateRangeQuerySchema, "query"),
  getAdminAnalyticsReports,
);

export default router;
