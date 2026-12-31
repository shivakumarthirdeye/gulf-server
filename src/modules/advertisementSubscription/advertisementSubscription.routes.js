import { Router } from "express";

import {
  authenticateAdmin,
  authorizeAdminRoles,
} from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  createAdvertisementSubscription,
  deleteAdvertisementSubscription,
  getAdvertisementSubscriptions,
  updateAdvertisementSubscription,
} from "./advertisementSubscription.controller.js";
import {
  advertisementSubscriptionIdParamSchema,
  createAdvertisementSubscriptionSchema,
  updateAdvertisementSubscriptionSchema,
} from "./advertisementSubscription.validation.js";

const router = Router();

router.use(authenticateAdmin);

const allowAdvertisementWrite = authorizeAdminRoles("SUPER_ADMIN", "ADMIN");

router
  .route("/")
  .get(getAdvertisementSubscriptions)
  .post(
    allowAdvertisementWrite,
    validateRequest(createAdvertisementSubscriptionSchema, "body"),
    createAdvertisementSubscription,
  );

router
  .route("/:advertisementSubscriptionId")
  .patch(
    allowAdvertisementWrite,
    validateRequest(advertisementSubscriptionIdParamSchema, "params"),
    validateRequest(updateAdvertisementSubscriptionSchema, "body"),
    updateAdvertisementSubscription,
  )
  .delete(
    allowAdvertisementWrite,
    validateRequest(advertisementSubscriptionIdParamSchema, "params"),
    deleteAdvertisementSubscription,
  );

export default router;
