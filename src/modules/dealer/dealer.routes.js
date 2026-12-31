// [SERVER] /Users/personal/Desktop/Gulf-server/gulf-server/src/modules/dealer/dealer.routes.js
import { Router } from "express";

import authUser from "../../middlewares/authUser.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";

import * as dealerController from "./dealer.controller.js";

import {
  dealerProfileUpdateSchema,
  planStepSchema,
  paymentStepSchema,
} from "./dealer.validation.js";

import upload from "../../middlewares/upload.middleware.js";


const router = Router();


router.use(authUser);


// Draft

router.get(
  "/draft",
  dealerController.getDraft
);


router.patch(
  "/draft",
  dealerController.patchDraft
);



// Upload Documents

router.post(
  "/upload-document",
  upload.single("document"),
  dealerController.uploadDealerDocument
);



// Plans

router.get(
  "/plans",
  dealerController.getPlans
);

router.get(
  "/renewal-review",
  dealerController.getRenewalReview
);


router.get(
  "/addon-plans",
  dealerController.getAddOnPlans
);



// Submit

router.post(
  "/submit",
  validateRequest(planStepSchema),
  dealerController.submitPlan
);



// Payment

router.post(
  "/payment",
  validateRequest(paymentStepSchema),
  dealerController.pay
);

router.post(
  "/resubmit",
  dealerController.resubmit
);



// Existing profile check

router.get(
  "/profile/check",
  dealerController.checkDealerProfile
);


// Profile (NEW — added for dealer portal profile page)

router.get(
  "/profile",
  dealerController.getProfile
);


router.patch(
  "/profile",
  validateRequest(dealerProfileUpdateSchema),
  dealerController.updateProfile
);

router.delete(
  "/profile",
  dealerController.deleteProfile
);
// Current Subscription
router.get(
  "/subscription",
  dealerController.getSubscription
);

router.get(
  "/billing-history",
  dealerController.getBillingHistory
);


// Status
router.patch(
  "/profile/logo",
  upload.single("logo"),
  dealerController.updateLogo
);

router.patch(
  "/profile/cover-banner",
  upload.single("coverBanner"),
  dealerController.updateCoverBanner
);
router.post(
  "/profile/showroom-gallery",
  upload.array("showroomGallery", 12),
  dealerController.uploadShowroomGallery
);
router.delete(
  "/profile/showroom-gallery",
  dealerController.removeShowroomGalleryImage
);
router.post("/profile/tour-video/multipart/start", dealerController.startTourVideoMultipartUpload);
router.post("/profile/tour-video/multipart/part-url", dealerController.getTourVideoMultipartPartUrl);
router.post("/profile/tour-video/multipart/complete", dealerController.completeTourVideoMultipartUpload);
router.post("/profile/tour-video/multipart/abort", dealerController.abortTourVideoMultipartUpload);
router.get(
  "/status",
  dealerController.getStatus
);




export default router;
