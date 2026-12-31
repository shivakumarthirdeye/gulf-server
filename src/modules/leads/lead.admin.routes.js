import { Router } from "express";

import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  getAdminLeadAnalytics,
  getAdminListingLeads,
} from "./lead.controller.js";
import {
  adminLeadAnalyticsQuerySchema,
  leadListQuerySchema,
} from "./lead.validation.js";

const router = Router();

router.use(authenticateAdmin);

router.get(
  "/admin-listings",
  validateRequest(leadListQuerySchema, "query"),
  getAdminListingLeads,
);

router.get(
  "/analytics",
  validateRequest(adminLeadAnalyticsQuerySchema, "query"),
  getAdminLeadAnalytics,
);

export default router;
