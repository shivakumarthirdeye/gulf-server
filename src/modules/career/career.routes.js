import express from "express";
import * as careerController from "./career.controller.js";
import {
  createPositionSchema,
  updatePositionSchema,
  idParamSchema,
} from "./career.validation.js";import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";

const router = express.Router();

router.use(authenticateAdmin);

router.get("/positions", careerController.getOpenPositions);
router.get("/stats", careerController.getStats);
router.get("/deleted", careerController.getDeletedItems);

router.post(
  "/positions",
  validateRequest(createPositionSchema, "body"),
  careerController.createPosition
);

router.delete(
  "/positions/:id",
  validateRequest(idParamSchema, "params"),
  careerController.deletePosition
);
router.put(
  "/positions/:id",
  validateRequest(idParamSchema, "params"),
  validateRequest(updatePositionSchema, "body"),
  careerController.updatePosition
);
router.get("/applications", careerController.getApplications);

router.delete(
  "/applications/:id",
  validateRequest(idParamSchema, "params"),
  careerController.deleteApplication
);

export default router;
