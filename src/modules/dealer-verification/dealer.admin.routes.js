// src/modules/dealer/dealer.admin.routes.js
import { Router } from "express";
import {
  authenticateAdmin,
} from "../../middlewares/authAdmin.middleware.js";
import upload from "../../middlewares/upload.middleware.js";
import uploadVehicleMedia from "../../middlewares/uploadVehicleMedia.middleware.js";
import { uploadSingleFile } from "../../middlewares/fileStorage.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import * as adminController from "./dealer.admin.controller.js";
import {
  adminCreateVerifiedDealerSchema,
  adminDealerSendPhoneOtpSchema,
  adminDealerVerifyPhoneOtpSchema,
  deleteAccountSchema,
  dealerDetailQuerySchema,
  dealerListQuerySchema,
  dealerStatsQuerySchema,
  reviewActionSchema,
} from "./dealer.admin.validation.js";

const router = Router();

router.use(authenticateAdmin);
router.get(
  "/stats",
  validateRequest(dealerStatsQuerySchema, "query"),
  adminController.getStats
);
router.get(
  "/subscription-reminders",
  validateRequest(dealerStatsQuerySchema, "query"),
  adminController.getSubscriptionReminders
);
router.get(
  "/",
  validateRequest(dealerListQuerySchema, "query"),
  adminController.getAll
);
router.post(
  "/create-verified",
  validateRequest(adminCreateVerifiedDealerSchema),
  adminController.createVerifiedDealer
);
// router.post(
//   "/assets/showroomTourVideo",
//   uploadVehicleMedia.single("video"),
//   uploadSingleFile({ folder: "dealer-admin-assets" }),
//   (req, _res, next) => {
//     req.params.assetType = "showroomTourVideo";
//     next();
//   },
//   adminController.uploadDealerAsset
// );
router.post(
  "/assets/:assetType",
  upload.single("file"),
  uploadSingleFile({ folder: "dealer-admin-assets" }),
  adminController.uploadDealerAsset
);
router.delete(
  "/assets",
  adminController.deleteDealerAsset
);
router.post(
  "/phone-otp/send",
  validateRequest(adminDealerSendPhoneOtpSchema),
  adminController.sendDealerPhoneOtp
);
router.post(
  "/phone-otp/verify",
  validateRequest(adminDealerVerifyPhoneOtpSchema),
  adminController.verifyDealerPhoneOtp
);

router.post("/assets/showroomTourVideo/multipart/start", adminController.startTourVideoUpload);
router.post("/assets/showroomTourVideo/multipart/part-url", adminController.getTourVideoPartUrl);
router.post("/assets/showroomTourVideo/multipart/complete", adminController.completeTourVideoUpload);
router.post("/assets/showroomTourVideo/multipart/abort", adminController.abortTourVideoUpload);

router.get(
  "/:id",
  validateRequest(dealerDetailQuerySchema, "query"),
  adminController.getById
);

router.patch("/:id/approve", adminController.approve);
router.patch(
  "/:id/reject",
  validateRequest(reviewActionSchema),
  adminController.reject
);
router.patch(
  "/:id/block",
  validateRequest(reviewActionSchema),
  adminController.block
);
router.patch("/:id/unblock", adminController.unblock);
router.delete(
  "/:id",
  validateRequest(deleteAccountSchema),
  adminController.deleteAccount
);
router.patch(
  "/:id/incomplete",
  validateRequest(reviewActionSchema),
  adminController.markIncomplete
);



export default router;
