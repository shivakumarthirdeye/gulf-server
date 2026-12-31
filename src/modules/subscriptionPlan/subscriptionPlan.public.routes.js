import { Router } from "express";

import { getPublicPlansByCategory } from "./subscriptionPlan.controller.js";
import {
  categoryQuerySchema,
  validateQuery,
} from "./subscriptionPlan.validation.js";
import { authenticateUser } from "../../middlewares/authUser.middleware.js";

const router = Router();

router.use(authenticateUser);

router.get(
  "/",
  validateQuery(categoryQuerySchema),
  getPublicPlansByCategory
);

export default router;