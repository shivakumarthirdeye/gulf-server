import { Router } from "express";

import { authenticateUser } from "../../middlewares/authUser.middleware.js";
import upload from "../../middlewares/upload.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  advertisementIdParamSchema,
  createAdvertisementSchema,
  saveAdvertisementDraftSchema,
} from "./advertisement.validation.js";
import {
  createAdvertisement,
  deleteDealerAdvertisementDraft,
  endUserAdvertisement,
  getDealerAdvertisementById,
  getDealerAdvertisementSummary,
  renewDealerCycleAdvertisement,
  saveAdvertisementDraft,
  submitAdvertisementDraft,
} from "./advertisement.controller.js";

const router = Router();
const creativeUpload = upload.any();

router.use(authenticateUser);

router.get("/summary", getDealerAdvertisementSummary);

router.post(
  "/",
  creativeUpload,
  validateRequest(createAdvertisementSchema, "body"),
  createAdvertisement,
);

router.post(
  "/draft",
  creativeUpload,
  validateRequest(saveAdvertisementDraftSchema, "body"),
  saveAdvertisementDraft,
);

router.get(
  "/:advertisementId",
  validateRequest(advertisementIdParamSchema, "params"),
  getDealerAdvertisementById,
);

router.patch(
  "/:advertisementId/draft",
  validateRequest(advertisementIdParamSchema, "params"),
  creativeUpload,
  validateRequest(saveAdvertisementDraftSchema, "body"),
  saveAdvertisementDraft,
);

router.delete(
  "/:advertisementId/draft",
  validateRequest(advertisementIdParamSchema, "params"),
  deleteDealerAdvertisementDraft,
);

router.post(
  "/:advertisementId/submit",
  validateRequest(advertisementIdParamSchema, "params"),
  creativeUpload,
  validateRequest(createAdvertisementSchema, "body"),
  submitAdvertisementDraft,
);

router.patch(
  "/:advertisementId/end",
  validateRequest(advertisementIdParamSchema, "params"),
  endUserAdvertisement,
);

router.post(
  "/:advertisementId/renew-dealer-cycle",
  validateRequest(advertisementIdParamSchema, "params"),
  renewDealerCycleAdvertisement,
);

export default router;
