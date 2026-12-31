import { Router } from "express";

import {
  bulkDeleteSubscriptionPlans,
  bulkUpdateSubscriptionPlans,
  createSubscriptionPlan,
  deleteSubscriptionPlan,
  getPlanById,
  getPlansByCategory,
  getSubscriptionHistory,
  updateSubscriptionPlan,
} from "./subscriptionPlan.controller.js";

import {
  bulkDeleteSubscriptionPlansSchema,
  bulkUpdateSubscriptionPlansSchema,
  categoryQuerySchema,
  createSubscriptionPlanSchema,
  subscriptionHistoryQuerySchema,
  updateSubscriptionPlanSchema,
  validateBody,
  validateQuery,
} from "./subscriptionPlan.validation.js";

import {
  authenticateAdmin,
  authorizeAdminRoles,
} from "../../middlewares/authAdmin.middleware.js";

const router = Router();

router.use(authenticateAdmin);

router.get(
  "/",
  validateQuery(categoryQuerySchema),
  getPlansByCategory
);

router.get(
  "/subscriptions",
  validateQuery(subscriptionHistoryQuerySchema),
  getSubscriptionHistory
);

router.get("/:id", getPlanById);

router.post(
  "/",
  authorizeAdminRoles("SUPER_ADMIN"),
  validateBody(createSubscriptionPlanSchema),
  createSubscriptionPlan
);

router.patch(
  "/bulk-update",
  authorizeAdminRoles("SUPER_ADMIN"),
  validateBody(bulkUpdateSubscriptionPlansSchema),
  bulkUpdateSubscriptionPlans
);

router.delete(
  "/bulk-delete",
  authorizeAdminRoles("SUPER_ADMIN"),
  validateBody(bulkDeleteSubscriptionPlansSchema),
  bulkDeleteSubscriptionPlans
);

router.patch(
  "/:id",
  authorizeAdminRoles("SUPER_ADMIN"),
  validateBody(updateSubscriptionPlanSchema),
  updateSubscriptionPlan
);

router.delete(
  "/:id",
  authorizeAdminRoles("SUPER_ADMIN"),
  deleteSubscriptionPlan
);

export default router;
