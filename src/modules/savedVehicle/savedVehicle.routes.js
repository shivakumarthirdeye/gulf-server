import { Router } from "express";

import { authenticateUser } from "../../middlewares/authUser.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  getSavedVehicleStatus,
  getSavedVehicleStatuses,
  getSavedVehicles,
  removeSavedVehicle,
  saveVehicle,
} from "./savedVehicle.controller.js";
import {
  savedVehicleListQuerySchema,
  savedVehicleParamSchema,
  savedVehicleStatusBodySchema,
} from "./savedVehicle.validation.js";

const router = Router();

router.use(authenticateUser);

router.get("/", validateRequest(savedVehicleListQuerySchema, "query"), getSavedVehicles);

router.get(
  "/status/:listingId",
  validateRequest(savedVehicleParamSchema, "params"),
  getSavedVehicleStatus,
);

router.post(
  "/status",
  validateRequest(savedVehicleStatusBodySchema, "body"),
  getSavedVehicleStatuses,
);

router.post(
  "/:listingId",
  validateRequest(savedVehicleParamSchema, "params"),
  saveVehicle,
);

router.delete(
  "/:listingId",
  validateRequest(savedVehicleParamSchema, "params"),
  removeSavedVehicle,
);

export default router;
