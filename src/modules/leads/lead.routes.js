import { Router } from "express";

import {
  authenticateUser,
} from "../../middlewares/authUser.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import { publicFormLimiter } from "../../middlewares/security.middleware.js";
import {
  createLead,
  createSellerLead,
  getReceivedLeads,
  getSentLeads,
} from "./lead.controller.js";
import {
  createLeadSchema,
  leadListQuerySchema,
  listingLeadParamSchema,
  sellerLeadParamSchema,
} from "./lead.validation.js";

const router = Router();

router.post(
  "/listings/:listingId",
  publicFormLimiter,
  authenticateUser,
  validateRequest(listingLeadParamSchema, "params"),
  validateRequest(createLeadSchema),
  createLead,
);

router.post(
  "/sellers/:sellerId",
  publicFormLimiter,
  authenticateUser,
  validateRequest(sellerLeadParamSchema, "params"),
  validateRequest(createLeadSchema),
  createSellerLead,
);

router.use(authenticateUser);

router.get(
  "/sent",
  validateRequest(leadListQuerySchema, "query"),
  getSentLeads,
);

router.get(
  "/received",
  validateRequest(leadListQuerySchema, "query"),
  getReceivedLeads,
);

export default router;
