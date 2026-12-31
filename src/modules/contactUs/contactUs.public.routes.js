import { Router } from "express";

import validateRequest from "../../middlewares/validateRequest.middleware.js";
import { publicFormLimiter } from "../../middlewares/security.middleware.js";
import { createContactUsSchema } from "./contactUs.validation.js";
import { createContactUs } from "./contactUs.controller.js";

const router = Router();

router.post(
  "/",
  publicFormLimiter,
  validateRequest(createContactUsSchema, "body"),
  createContactUs
);

export default router;
