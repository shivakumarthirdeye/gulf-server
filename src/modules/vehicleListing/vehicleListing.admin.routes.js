import { Router } from "express";
import { updateListingPriceSchema } from "./vehicleListing.price.js";
import { updateAdminListingPrice } from "./vehicleListing.admin.controller.js";

import {
  authenticateAdmin,
  authorizeAdminRoles,
} from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";

import uploadVehicleMedia from "../../middlewares/uploadVehicleMedia.middleware.js";
import {
  uploadMultipleFiles,
  cleanupMultipleUploadsOnError,
} from "../../middlewares/fileStorage.middleware.js";

import {
  listingIdParamSchema,
  reportIdParamSchema,
  listingListQuerySchema,
  trialDealerListingsQuerySchema,
  rejectListingSchema,
  blockListingSchema,
  pendingApprovalQuerySchema,
  reportListQuerySchema,
  adminCountryQuerySchema,
  updateReportStatusSchema,
  listingBehalfAccountQuerySchema,
  listingBehalfUserParamSchema,
  adminMediaDirectUploadStartSchema,
  createListingByAdminSchema
} from "./vehicleListing.admin.validation.js";

import {
  getReportOverview,
  getListingReports,
  getListingOverview,
  getAllListings,
  getTrialDealerListings,
  getPendingApprovalListings,
  getListingDetail,
  getListingBehalfDealerAvailability,
  searchListingBehalfDealers,
  approveListing,
  rejectListing,
  toggleListingBlock,
  createListingByAdmin,
  startAdminListingMediaDirectUpload,
  updateListingReportStatus,
} from "./vehicleListing.admin.controller.js";

import { getTrialOptions, trialOptionsQuerySchema } from "./vehicleListing.trialOptions.js";

const parseJsonFields = (req, res, next) => {
  const jsonFields = ["vehicleInfo", "specs", "features", "location", "pricing", "media"];

  jsonFields.forEach((field) => {
    if (typeof req.body[field] === "string") {
      try {
        req.body[field] = JSON.parse(req.body[field]);
      } catch {
        // Leave as-is; Joi validation will catch the malformed shape.
      }
    }
  });

  next();
};

const router = Router();

router.use(authenticateAdmin);

const allowListingWrite = authorizeAdminRoles("SUPER_ADMIN", "ADMIN");

router.patch(
  "/:listingId/price",
  allowListingWrite,
  validateRequest(listingIdParamSchema, "params"),
  validateRequest(updateListingPriceSchema, "body"),
  updateAdminListingPrice
);

router.get(
  "/reports/overview",
  validateRequest(adminCountryQuerySchema, "query"),
  getReportOverview
);

router.get(
  "/reports",
  validateRequest(reportListQuerySchema, "query"),
  getListingReports
);

router.patch(
  "/reports/:reportId/status",
  allowListingWrite,
  validateRequest(reportIdParamSchema, "params"),
  validateRequest(updateReportStatusSchema, "body"),
  updateListingReportStatus
);

router.get(
  "/overview",
  validateRequest(adminCountryQuerySchema, "query"),
  getListingOverview
);

router.get(
  "/pending-approval",
  validateRequest(pendingApprovalQuerySchema, "query"),
  getPendingApprovalListings
);

router.get(
  "/behalf/dealers",
  allowListingWrite,
  validateRequest(listingBehalfAccountQuerySchema, "query"),
  searchListingBehalfDealers
);

router.get(
  "/behalf/dealer/:userId/availability",
  allowListingWrite,
  validateRequest(listingBehalfUserParamSchema, "params"),
  getListingBehalfDealerAvailability
);

router.get(
  "/testing-form/options",
  allowListingWrite,
  validateRequest(trialOptionsQuerySchema, "query"),
  getTrialOptions
);

router.get(
  "/testing-form/dealers/:userId/listings",
  allowListingWrite,
  validateRequest(listingBehalfUserParamSchema, "params"),
  validateRequest(trialDealerListingsQuerySchema, "query"),
  getTrialDealerListings
);

router.get(
  "/",
  validateRequest(listingListQuerySchema, "query"),
  getAllListings
);

router.post(
  "/media/direct/start",
  allowListingWrite,
  validateRequest(adminMediaDirectUploadStartSchema, "body"),
  startAdminListingMediaDirectUpload
);

router.post(
  "/",
  allowListingWrite,
  uploadVehicleMedia.fields([
    { name: "featuredImage", maxCount: 1 },
    { name: "images", maxCount: 20 },
    { name: "secondaryImages", maxCount: 20 },
    { name: "video", maxCount: 1 },
    { name: "brochure", maxCount: 1 },
  ]),
  uploadMultipleFiles({
    folder: "vehicle-listings/media",
  }),
  parseJsonFields,
  validateRequest(createListingByAdminSchema, "body"),
  createListingByAdmin
);

router.get(
  "/:listingId",
  validateRequest(listingIdParamSchema, "params"),
  validateRequest(adminCountryQuerySchema, "query"),
  getListingDetail
);

router.patch(
  "/:listingId/approve",
  allowListingWrite,
  validateRequest(listingIdParamSchema, "params"),
  approveListing
);

router.patch(
  "/:listingId/reject",
  allowListingWrite,
  validateRequest(listingIdParamSchema, "params"),
  validateRequest(rejectListingSchema, "body"),
  rejectListing
);

router.patch(
  "/:listingId/toggle-block",
  allowListingWrite,
  validateRequest(listingIdParamSchema, "params"),
  validateRequest(blockListingSchema, "body"),
  toggleListingBlock
);

router.use(cleanupMultipleUploadsOnError);

export default router;

