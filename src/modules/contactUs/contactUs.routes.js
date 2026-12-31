import { Router } from "express";

import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";

import {
  contactUsIdParamSchema,
  contactUsListQuerySchema,
} from "./contactUs.validation.js";

import {
  getContactUsOverview,
  getAllContactUs,
  getContactUsById,
  deleteContactUs,
} from "./contactUs.controller.js";

const router = Router();

router.use(authenticateAdmin);

router.get("/overview", getContactUsOverview);

router.get("/", validateRequest(contactUsListQuerySchema, "query"), getAllContactUs);

router.get(
  "/:id",
  validateRequest(contactUsIdParamSchema, "params"),
  getContactUsById
);

router.delete(
  "/:id",
  validateRequest(contactUsIdParamSchema, "params"),
  deleteContactUs
);

export default router;