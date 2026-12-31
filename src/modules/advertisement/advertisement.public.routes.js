import { Router } from "express";

import {
  authenticateUser,
  optionalAuthenticateUser,
} from "../../middlewares/authUser.middleware.js";
import upload from "../../middlewares/upload.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  createAdvertisement,
  endUserAdvertisement,
  getPublicAdvertisements,
  getUserAdvertisementById,
  getUserAdvertisements,
  incrementAdvertisementClick,
  incrementAdvertisementView,
  renewAdvertisement,
  saveAdvertisementDraft,
  submitAdvertisementDraft,
} from "./advertisement.controller.js";
import {
  advertisementIdParamSchema,
  advertisementClickSchema,
  createAdvertisementSchema,
  publicAdvertisementListQuerySchema,
  saveAdvertisementDraftSchema,
  userAdvertisementListQuerySchema,
} from "./advertisement.validation.js";

const router = Router();
const creativeUpload = upload.any();

router.get(
  "/",
  validateRequest(publicAdvertisementListQuerySchema, "query"),
  getPublicAdvertisements,
);

router.post(
  "/",
  authenticateUser,
  creativeUpload,
  validateRequest(createAdvertisementSchema, "body"),
  createAdvertisement,
);

router.post(
  "/draft",
  authenticateUser,
  creativeUpload,
  validateRequest(saveAdvertisementDraftSchema, "body"),
  saveAdvertisementDraft,
);

router.get(
  "/my",
  authenticateUser,
  validateRequest(userAdvertisementListQuerySchema, "query"),
  getUserAdvertisements,
);

router.get(
  "/my/:advertisementId",
  authenticateUser,
  validateRequest(advertisementIdParamSchema, "params"),
  getUserAdvertisementById,
);

router.patch(
  "/my/:advertisementId/draft",
  authenticateUser,
  validateRequest(advertisementIdParamSchema, "params"),
  creativeUpload,
  validateRequest(saveAdvertisementDraftSchema, "body"),
  saveAdvertisementDraft,
);

router.post(
  "/my/:advertisementId/submit",
  authenticateUser,
  validateRequest(advertisementIdParamSchema, "params"),
  creativeUpload,
  validateRequest(createAdvertisementSchema, "body"),
  submitAdvertisementDraft,
);

router.post(
  "/my/:advertisementId/renew",
  authenticateUser,
  validateRequest(advertisementIdParamSchema, "params"),
  creativeUpload,
  validateRequest(createAdvertisementSchema, "body"),
  renewAdvertisement,
);

router.patch(
  "/:advertisementId/end",
  authenticateUser,
  validateRequest(advertisementIdParamSchema, "params"),
  endUserAdvertisement,
);

router.post(
  "/:advertisementId/view",
  validateRequest(advertisementIdParamSchema, "params"),
  incrementAdvertisementView,
);

router.post(
  "/:advertisementId/click",
  optionalAuthenticateUser,
  validateRequest(advertisementIdParamSchema, "params"),
  validateRequest(advertisementClickSchema, "body"),
  incrementAdvertisementClick,
);

export default router;
