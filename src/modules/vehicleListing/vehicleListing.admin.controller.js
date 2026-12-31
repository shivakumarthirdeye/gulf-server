import ApiResponse from "../../utils/ApiResponse.js";
import { updateListingPriceService } from "./vehicleListing.price.js";
import asyncHandler from "../../utils/asyncHandler.js";

export const updateAdminListingPrice = asyncHandler(async (req, res) => {
  const result = await updateListingPriceService(req.validated.params.listingId, { adminId: req.admin._id }, req.validated.body);
  return ApiResponse(res, 200, result, "Price updated successfully");
});
import {
  createListingByAdminService,
  getReportOverviewService,
  getListingReportsService,
  getListingOverviewService,
  getAllListingsService,
  getTrialDealerListingsService,
  getPendingApprovalListingsService,
  getListingDetailService,
  getListingBehalfDealerAvailabilityService,
  searchListingBehalfDealersService,
  approveListingService,
  rejectListingService,
  toggleListingBlockService,
  startAdminListingMediaDirectUploadService,
  updateListingReportStatusService,
} from "./vehicleListing.admin.service.js";

export const startAdminListingMediaDirectUpload = asyncHandler(async (req, res) => {
  const upload = await startAdminListingMediaDirectUploadService(req.validated.body);

  return ApiResponse(res, 201, upload, "Media upload URL generated successfully");
});

export const getReportOverview = asyncHandler(async (req, res) => {
  const overview = await getReportOverviewService(req.validated.query);

  return ApiResponse(res, 200, overview, "Report overview fetched successfully");
});

export const getListingReports = asyncHandler(async (req, res) => {
  const result = await getListingReportsService(req.validated.query);

  return ApiResponse(res, 200, result, "Reports fetched successfully");
});

export const updateListingReportStatus = asyncHandler(async (req, res) => {
  const { reportId } = req.validated.params;
  const { status } = req.validated.body;

  const report = await updateListingReportStatusService(reportId, status);

  return ApiResponse(res, 200, report, "Report updated successfully");
});

export const getListingOverview = asyncHandler(async (req, res) => {
  const overview = await getListingOverviewService(req.validated.query);

  return ApiResponse(res, 200, overview, "Listing overview fetched successfully");
});

export const getTrialDealerListings = asyncHandler(async (req, res) => {
  const result = await getTrialDealerListingsService(req.validated.params.userId, req.validated.query);
  return ApiResponse(res, 200, result, "Dealer listings fetched successfully");
});

export const getAllListings = asyncHandler(async (req, res) => {
  const result = await getAllListingsService(req.validated.query);

  return ApiResponse(res, 200, result, "Listings fetched successfully");
});

export const getPendingApprovalListings = asyncHandler(async (req, res) => {
  const { limit, country } = req.validated.query;

  const listings = await getPendingApprovalListingsService({ limit, country });

  return ApiResponse(res, 200, listings, "Pending approval listings fetched successfully");
});

export const getListingDetail = asyncHandler(async (req, res) => {
  const { listingId } = req.validated.params;

  const detail = await getListingDetailService(listingId, req.validated.query?.country);
  const listing = detail.toObject();

  listing.canEditPrice = listing.status === "PUBLISHED" &&
    ["SUPER_ADMIN", "ADMIN"].includes(req.admin.role) &&
    listing.createdByAdmin === true && !listing.owner && !listing.filledByAdmin?.isFilled &&
    String(listing.createdByAdminId?._id || listing.createdByAdminId) === String(req.admin._id);

  return ApiResponse(res, 200, listing, "Listing detail fetched successfully");
});

export const searchListingBehalfDealers = asyncHandler(async (req, res) => {
  const dealers = await searchListingBehalfDealersService({
    query: req.validated.query,
  });

  return ApiResponse(res, 200, dealers, "Dealers fetched successfully");
});

export const getListingBehalfDealerAvailability = asyncHandler(async (req, res) => {
  const result = await getListingBehalfDealerAvailabilityService({
    userId: req.validated.params.userId,
  });

  return ApiResponse(res, 200, result, "Dealer listing availability fetched successfully");
});

export const approveListing = asyncHandler(async (req, res) => {
  const { listingId } = req.validated.params;
  const adminId = req.admin._id;

  const listing = await approveListingService(listingId, adminId);

  return ApiResponse(res, 200, listing, "Listing approved and published successfully");
});

export const rejectListing = asyncHandler(async (req, res) => {
  const { listingId } = req.validated.params;
  const adminId = req.admin._id;

  const listing = await rejectListingService(listingId, adminId, req.validated.body);

  return ApiResponse(res, 200, listing, "Listing rejected successfully");
});

export const toggleListingBlock = asyncHandler(async (req, res) => {
  const { listingId } = req.validated.params;
  const adminId = req.admin._id;

  const listing = await toggleListingBlockService(listingId, adminId, req.validated.body);

  return ApiResponse(
    res,
    200,
    listing,
    `Listing ${listing.isBlocked ? "blocked" : "unblocked"} successfully`
  );
});

export const createListingByAdmin = asyncHandler(async (req, res) => {
  const adminId = req.admin._id;

  const directMedia = req.validated.body.media || {};
  const media = {
    featuredImage: req.uploadedFeaturedImage || directMedia.featuredImage || null,
    images: req.uploadedImages?.length ? req.uploadedImages : directMedia.images || [],
    secondaryImages: req.uploadedSecondaryImages?.length
      ? req.uploadedSecondaryImages
      : directMedia.secondaryImages || [],
    video: req.uploadedVideo || directMedia.video || null,
    brochure: req.uploadedBrochure || directMedia.brochure || null,
  };

  const listing = await createListingByAdminService(adminId, {
    ...req.validated.body,
    media,
  });

  return ApiResponse(res, 201, listing, "Listing created and published successfully");
});
