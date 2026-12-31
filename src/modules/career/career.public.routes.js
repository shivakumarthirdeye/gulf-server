import express from "express";
import * as careerController from "./career.controller.js";
import { submitApplicationSchema } from "./career.validation.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";

const router = express.Router();

router.get("/positions", careerController.getPublicPositions);

router.post(
  "/applications",
  validateRequest(submitApplicationSchema, "body"),
  careerController.createApplication
);

export default router;