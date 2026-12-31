import { Router } from "express";
import { updateListingPriceSchema } from "./vehicleListing.price.js";
import { updateListingPrice } from "./vehicleListing.controller.js";

import {
  authenticateUser,
  optionalAuthenticateUser,
} from "../../middlewares/authUser.middleware.js";
import { optionalAuthenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import { listingReportLimiter } from "../../middlewares/security.middleware.js";
import uploadVehicleMedia from "../../middlewares/uploadVehicleMedia.middleware.js";
import {
  uploadMultipleFiles,
  cleanupMultipleUploadsOnError,
} from "../../middlewares/fileStorage.middleware.js";


import {
  vehicleListingIdParamSchema,
  publicVehicleListingIdParamSchema,
  listingMapPreviewSchema,
  sellerIdParamSchema,
  listingIdWithStepParamSchema,
  stepSchemaMap,
  listQuerySchema,
  publicListingSearchQuerySchema,
  publicListingCompareSchema,
  publicListingReportSchema,
  publicSellerListingsQuerySchema,
  recentViewedListingsQuerySchema,
  featuredDealersQuerySchema,
  dealerRatingSchema,
  homeCategoryTypeCountsQuerySchema,
  createBulkDraftSchema,
  bulkListingFormParamSchema,
  savedDraftInputsSchema,
  toggleBumpToTopSchema,
  brochureDirectUploadStartSchema,
  imageDirectUploadCompleteSchema,
  imageDirectUploadStartSchema,
  videoMultipartAbortSchema,
  videoMultipartCompleteSchema,
  videoMultipartPartUrlSchema,
  videoMultipartStartSchema,
} from "./vehicleListing.validation.js";


import {
  searchPublicListings,
  comparePublicListings,
  getPublicSellerProfile,
  recordPublicDealerProfileView,
  ratePublicDealer,
  getFeaturedDealers,
  getHomeCategoryTypeCounts,
  getRecentViewedListings,
  createDraftListing,
  getListingById,
  getPublicListingById,
  getPublicListingMap,
  previewListingMap,
  createListingReport,
  getMyListings,
  saveListingStep,
  saveListingMediaStep,
  saveAsDraft,
  submitListing,
  resubmitListing,
  renewDealerExpiredListing,
  deleteDraftListing,
  toggleListingActive,
  createBulkDraftListing,
  getBulkSessionListings,
  getBulkListingForm,
  saveDealerDraftInputs,
  submitBulkSession,
  toggleBumpToTop,
  toggleListingSold,
  submitSingleBulkListing,
  startListingImageDirectUpload,
  startListingBrochureDirectUpload,
  completeListingImageDirectUpload,
  startListingVideoMultipartUpload,
  getListingVideoMultipartPartUrl,
  completeListingVideoMultipartUpload,
  abortListingVideoMultipartUpload,
} from "./vehicleListing.controller.js";



const router = Router();

/**
 * Public Routes
 */
router.get(
  "/search",
  optionalAuthenticateUser,
  validateRequest(publicListingSearchQuerySchema, "query"),
  searchPublicListings
);

router.get(
  "/featured-dealers",
  validateRequest(featuredDealersQuerySchema, "query"),
  getFeaturedDealers
);

router.get(
  "/category-type-counts",
  validateRequest(homeCategoryTypeCountsQuerySchema, "query"),
  getHomeCategoryTypeCounts
);

router.post(
  "/compare",
  optionalAuthenticateUser,
  validateRequest(publicListingCompareSchema, "body"),
  comparePublicListings
);

router.get(
  "/sellers/:sellerId",
  optionalAuthenticateUser,
  validateRequest(sellerIdParamSchema, "params"),
  validateRequest(publicSellerListingsQuerySchema, "query"),
  getPublicSellerProfile
);

router.post(
  "/sellers/:sellerId/views",
  optionalAuthenticateUser,
  optionalAuthenticateAdmin,
  validateRequest(sellerIdParamSchema, "params"),
  recordPublicDealerProfileView
);

router.post(
  "/sellers/:sellerId/rating",
  authenticateUser,
  validateRequest(sellerIdParamSchema, "params"),
  validateRequest(dealerRatingSchema, "body"),
  ratePublicDealer
);

router.get(
  "/public/:listingId",
  optionalAuthenticateUser,
  optionalAuthenticateAdmin,
  validateRequest(publicVehicleListingIdParamSchema, "params"),
  getPublicListingById
);

router.post(
  "/public/:listingId/report",
  listingReportLimiter,
  optionalAuthenticateUser,
  validateRequest(publicVehicleListingIdParamSchema, "params"),
  validateRequest(publicListingReportSchema, "body"),
  createListingReport
);

router.get(
  "/public/:listingId/map",
  validateRequest(publicVehicleListingIdParamSchema, "params"),
  getPublicListingMap
);

/**
 * Protected Routes
 */
router.use(authenticateUser);

router.post(
  "/map-preview",
  validateRequest(listingMapPreviewSchema, "body"),
  previewListingMap
);

router.patch(
  "/:listingId/price",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(updateListingPriceSchema, "body"),
  updateListingPrice
);

router.get(
  "/",
  validateRequest(listQuerySchema, "query"),
  getMyListings
);

router.post("/", createDraftListing);

router.post(
  "/bulk",
  validateRequest(createBulkDraftSchema, "body"),
  createBulkDraftListing
);

router.get(
  "/recent-views",
  validateRequest(recentViewedListingsQuerySchema, "query"),
  getRecentViewedListings
);

router.get("/bulk/:subscriptionId/form", validateRequest(bulkListingFormParamSchema, "params"), getBulkListingForm);
router.get("/bulk/:subscriptionId", getBulkSessionListings);

router.patch("/:listingId/draft-inputs", validateRequest(vehicleListingIdParamSchema, "params"), validateRequest(savedDraftInputsSchema, "body"), saveDealerDraftInputs);

router.post("/bulk/:subscriptionId/submit", submitBulkSession);

router.patch(
  "/:listingId/bump-to-top",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(toggleBumpToTopSchema, "body"),
  toggleBumpToTop
);

router.get(
  "/:listingId",
  validateRequest(vehicleListingIdParamSchema, "params"),
  getListingById
);

router.delete(
  "/:listingId",
  validateRequest(vehicleListingIdParamSchema, "params"),
  deleteDraftListing
);

router.patch(
  "/:listingId/toggle-active",
  validateRequest(vehicleListingIdParamSchema, "params"),
  toggleListingActive
);

router.patch(
  "/:listingId/toggle-sold",
  validateRequest(vehicleListingIdParamSchema, "params"),
  toggleListingSold
);

router.patch(
  "/:listingId/draft",
  validateRequest(vehicleListingIdParamSchema, "params"),
  saveAsDraft
);

router.post(
  "/:listingId/submit",
  validateRequest(vehicleListingIdParamSchema, "params"),
  submitListing
);

router.post(
  "/:listingId/resubmit",
  validateRequest(vehicleListingIdParamSchema, "params"),
  resubmitListing
);

router.post(
  "/:listingId/renew-dealer-cycle",
  validateRequest(vehicleListingIdParamSchema, "params"),
  renewDealerExpiredListing
);

router.post(
  "/:listingId/submit-single",
  validateRequest(vehicleListingIdParamSchema, "params"),
  submitSingleBulkListing
);

const validateStepBody = (req, res, next) => {
  const step = Number(req.params.step);
  const schema = stepSchemaMap[step];

  if (!schema) {
    return next();
  }

  return validateRequest(schema, "body")(req, res, next);
};

router.patch(
  "/:listingId/step/:step",
  validateRequest(listingIdWithStepParamSchema, "params"),
  validateStepBody,
  saveListingStep
);

router.post(
  "/:listingId/images/direct/start",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(imageDirectUploadStartSchema, "body"),
  startListingImageDirectUpload
);

router.post(
  "/:listingId/brochure/direct/start",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(brochureDirectUploadStartSchema, "body"),
  startListingBrochureDirectUpload
);

router.post(
  "/:listingId/images/direct/complete",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(imageDirectUploadCompleteSchema, "body"),
  completeListingImageDirectUpload
);

router.post(
  "/:listingId/video/multipart/start",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(videoMultipartStartSchema, "body"),
  startListingVideoMultipartUpload
);

router.post(
  "/:listingId/video/multipart/part-url",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(videoMultipartPartUrlSchema, "body"),
  getListingVideoMultipartPartUrl
);

router.post(
  "/:listingId/video/multipart/complete",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(videoMultipartCompleteSchema, "body"),
  completeListingVideoMultipartUpload
);

router.post(
  "/:listingId/video/multipart/abort",
  validateRequest(vehicleListingIdParamSchema, "params"),
  validateRequest(videoMultipartAbortSchema, "body"),
  abortListingVideoMultipartUpload
);

router.patch(
  "/:listingId/media",
  validateRequest(vehicleListingIdParamSchema, "params"),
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
  saveListingMediaStep
);

router.use(cleanupMultipleUploadsOnError);

export default router;
