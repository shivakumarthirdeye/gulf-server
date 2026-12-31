import { protectPublicContacts } from "../../utils/publicContactPrivacy.js";
import ApiResponse from "../../utils/ApiResponse.js";
import { updateListingPriceService } from "./vehicleListing.price.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { resolveListingMapLink } from "./listingMap.js";

export const updateListingPrice = asyncHandler(async (req, res) => {
  const result = await updateListingPriceService(req.validated.params.listingId, { userId: req.user._id }, req.validated.body);
  return ApiResponse(res, 200, result, "Price updated successfully");
});
import { resolveLanguage } from "../translation/translation.service.js";

import {
  searchPublicListingsService,
  comparePublicListingsService,
  getPublicSellerProfileService,
  recordPublicDealerProfileViewService,
  ratePublicDealerService,
  getFeaturedDealersService,
  getHomeCategoryTypeCountsService,
  getRecentViewedListingsService,
  createListingReportService,
  createDraftListingService,
  getListingByIdService,
  getMyListingsService,
  getPublicListingByIdService,
  getPublicListingMapService,
  saveListingStepService,
  saveListingPlanStepService,
  saveListingMediaStepService,
  saveAsDraftService,
  submitListingService,
  resubmitListingService,
  renewDealerExpiredListingService,
  deleteDraftListingService,
  toggleListingActiveService,
  createBulkDraftListingService,
  getBulkListingFormService,
  saveDealerDraftInputsService,
  getBulkSessionListingsService,
  submitBulkSessionService,
  toggleBumpToTopService,
  toggleListingSoldService,
  submitSingleBulkListingService,
  startListingImageDirectUploadService,
  startListingBrochureDirectUploadService,
  completeListingImageDirectUploadService,
  startListingVideoMultipartUploadService,
  getListingVideoMultipartPartUrlService,
  completeListingVideoMultipartUploadService,
  abortListingVideoMultipartUploadService
} from "./vehicleListing.service.js";

export const searchPublicListings = asyncHandler(async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.vary("Authorization");
  const result = await searchPublicListingsService(
    req.validated.query,
    req.auth?.userId,
    resolveLanguage(req),
  );

  return ApiResponse(res, 200, result, Boolean(req.user || req.admin), "Marketplace listings fetched successfully");
});

export const getPublicListingById = asyncHandler(async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.vary("Authorization");
  const { listingId } = req.validated.params;
  const listing = await getPublicListingByIdService(listingId, {
    userId: req.auth?.userId,
    accountType: req.auth?.accountType,
    ip: req.ip,
    canViewContacts: Boolean(req.user || req.admin),
  }, resolveLanguage(req));

  return ApiResponse(res, 200, listing, "Listing fetched successfully");
});

export const getPublicListingMap = asyncHandler(async (req, res) => {
  const result = await getPublicListingMapService(req.validated.params.listingId);
  return ApiResponse(res, 200, result);
});

export const previewListingMap = asyncHandler(async (req, res) => {
  const { mapsLink, country } = req.validated.body;
  const result = await resolveListingMapLink(mapsLink, country);
  return ApiResponse(res, 200, result);
});

export const createListingReport = asyncHandler(async (req, res) => {
  const { listingId } = req.validated.params;
  const report = await createListingReportService(
    listingId,
    req.validated.body,
    req.auth?.userId || null,
  );

  return ApiResponse(res, 201, report, "Report submitted successfully");
});

export const getRecentViewedListings = asyncHandler(async (req, res) => {
  const result = await getRecentViewedListingsService(
    req.auth.userId,
    req.validated.query,
    resolveLanguage(req),
  );

  return ApiResponse(res, 200, result, "Recently viewed listings fetched successfully");
});

export const getFeaturedDealers = asyncHandler(async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.vary("Authorization");
  const result = await getFeaturedDealersService(req.validated.query, resolveLanguage(req));

  return ApiResponse(res, 200, protectPublicContacts(result, Boolean(req.user || req.admin)), "Dealers fetched successfully");
});

export const getHomeCategoryTypeCounts = asyncHandler(async (req, res) => {
  const result = await getHomeCategoryTypeCountsService(req.validated.query);

  return ApiResponse(res, 200, result, "Category type counts fetched successfully");
});

export const comparePublicListings = asyncHandler(async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.vary("Authorization");
  const result = await comparePublicListingsService(
    req.validated.body.vehicleIds,
    req.auth?.userId,
    resolveLanguage(req),
  );

  return ApiResponse(res, 200, protectPublicContacts(result, Boolean(req.user || req.admin)), "Listings comparison fetched successfully");
});

export const getPublicSellerProfile = asyncHandler(async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  res.vary("Authorization");
  const result = await getPublicSellerProfileService({
    sellerId: req.validated.params.sellerId,
    query: req.validated.query,
    userId: req.auth?.userId,
    language: resolveLanguage(req),
  });

  return ApiResponse(res, 200, protectPublicContacts(result, Boolean(req.user || req.admin)), "Seller profile fetched successfully");
});

export const recordPublicDealerProfileView = asyncHandler(async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const result = await recordPublicDealerProfileViewService(req.validated.params.sellerId, {
    userId: req.auth?.userId,
    accountType: req.auth?.accountType,
    ip: req.ip,
  });

  return ApiResponse(res, 200, result);
});

export const ratePublicDealer = asyncHandler(async (req, res) => {
  const result = await ratePublicDealerService({
    sellerId: req.validated.params.sellerId,
    userId: req.user._id,
    rating: req.validated.body.rating,
  });

  return ApiResponse(res, 201, result, "Dealer rating saved successfully");
});

export const renewDealerExpiredListing = asyncHandler(async (req, res) => {
  const listing = await renewDealerExpiredListingService(
    req.validated.params.listingId,
    req.user._id,
  );

  return ApiResponse(
    res,
    200,
    listing,
    "Listing renewed for the current cycle"
  );
});

export const createDraftListing = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const listing = await createDraftListingService(userId);

  return ApiResponse(res, 201, listing, "Draft listing created successfully");
});

export const getListingById = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await getListingByIdService(listingId, userId);

  return ApiResponse(res, 200, listing, "Listing fetched successfully");
});



export const getMyListings = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const result = await getMyListingsService(
    userId,
    req.validated.query
  );

  return ApiResponse(res, 200, result, "Listings fetched successfully");
});

export const saveListingStep = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;
  const { step } = req.validated.params;

  let listing;

  if (Number(step) === 3) {
    listing = await saveListingPlanStepService(listingId, userId, req.validated.body);
  } else {
    listing = await saveListingStepService(
      listingId,
      userId,
      Number(step),
      req.validated.body
    );
  }

  return ApiResponse(res, 200, listing, "Step saved successfully");
});

export const saveListingMediaStep = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const removedImageKeys = req.body?.removedImageKeys
    ? JSON.parse(req.body.removedImageKeys)
    : [];

  const listing = await saveListingMediaStepService(listingId, userId, {
    featuredImage: req.uploadedFeaturedImage || undefined,
    images: req.uploadedImages || [],
    secondaryImages: req.uploadedSecondaryImages || [],
    video: req.uploadedVideo || undefined,
    brochure: req.uploadedBrochure || undefined,
    removedImageKeys,
  });
  return ApiResponse(res, 200, listing, "Media saved successfully");
});

export const startListingImageDirectUpload = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const upload = await startListingImageDirectUploadService(
    listingId,
    userId,
    req.validated.body
  );

  return ApiResponse(res, 201, upload, "Image upload URL generated successfully");
});

export const startListingBrochureDirectUpload = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const upload = await startListingBrochureDirectUploadService(
    listingId,
    userId,
    req.validated.body
  );

  return ApiResponse(res, 201, upload, "Brochure upload URL generated successfully");
});

export const completeListingImageDirectUpload = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await completeListingImageDirectUploadService(
    listingId,
    userId,
    req.validated.body
  );

  return ApiResponse(res, 200, listing, "Images saved successfully");
});

export const startListingVideoMultipartUpload = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const upload = await startListingVideoMultipartUploadService(
    listingId,
    userId,
    req.validated.body
  );

  return ApiResponse(res, 201, upload, "Video upload started successfully");
});

export const getListingVideoMultipartPartUrl = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const part = await getListingVideoMultipartPartUrlService(
    listingId,
    userId,
    req.validated.body
  );

  return ApiResponse(res, 200, part, "Video part upload URL generated successfully");
});

export const completeListingVideoMultipartUpload = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await completeListingVideoMultipartUploadService(
    listingId,
    userId,
    req.validated.body
  );

  return ApiResponse(res, 200, listing, "Video uploaded successfully");
});

export const abortListingVideoMultipartUpload = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const result = await abortListingVideoMultipartUploadService(
    listingId,
    userId,
    req.validated.body
  );

  return ApiResponse(res, 200, result, "Video upload cancelled successfully");
});

export const saveAsDraft = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await saveAsDraftService(listingId, userId);

  return ApiResponse(res, 200, listing, "Listing saved as draft");
});

export const submitListing = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await submitListingService(listingId, userId);

  return ApiResponse(res, 201, listing, "Listing submitted for review successfully");
});

export const resubmitListing = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await resubmitListingService(listingId, userId);

  return ApiResponse(res, 200, listing, "Listing resubmitted for review successfully");
});

export const deleteDraftListing = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  await deleteDraftListingService(listingId, userId);

  return ApiResponse(res, 200, null, "Draft deleted successfully");
});

export const toggleListingActive = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await toggleListingActiveService(listingId, userId);

  return ApiResponse(
    res,
    200,
    listing,
    `Listing ${listing.isActive ? "activated" : "deactivated"} successfully`
  );
});

export const toggleListingSold = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await toggleListingSoldService(listingId, userId);

  return ApiResponse(
    res,
    200,
    listing,
    `Listing ${listing.isSold ? "marked as sold" : "unmarked as sold"} successfully`
  );
});

export const createBulkDraftListing = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { subscriptionId, draftRequestKey } = req.validated.body;

  const listing = await createBulkDraftListingService(userId, subscriptionId, draftRequestKey);

  return ApiResponse(res, 201, listing, "Draft listing created successfully");
});

export const getBulkSessionListings = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { subscriptionId } = req.params;

  const result = await getBulkSessionListingsService(userId, subscriptionId);

  return ApiResponse(res, 200, result, "Bulk session listings fetched successfully");
});

export const getBulkListingForm = asyncHandler(async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const result = await getBulkListingFormService(req.user._id, req.validated.params.subscriptionId);
  return ApiResponse(res, 200, result, "Listing form loaded successfully");
});

export const saveDealerDraftInputs = asyncHandler(async (req, res) => {
  const result = await saveDealerDraftInputsService(req.validated.params.listingId, req.user._id, req.validated.body);
  return ApiResponse(res, 200, result, "Draft inputs saved successfully");
});

export const submitBulkSession = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { subscriptionId } = req.params;

  const result = await submitBulkSessionService(userId, subscriptionId);

  return ApiResponse(res, 201, result, "Listings submitted for review successfully");
});

export const toggleBumpToTop = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;
  const { addOnSubscriptionId, addOnPlanId } = req.validated.body;

  const listing = await toggleBumpToTopService(listingId, userId, {
    addOnSubscriptionId,
    addOnPlanId,
  });

  return ApiResponse(
    res,
    200,
    listing,
    listing.bumpToTop?.isActive ? "Bump to Top activated" : "Bump to Top removed"
  );
});

export const submitSingleBulkListing = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const { listingId } = req.validated.params;

  const listing = await submitSingleBulkListingService(listingId, userId);

  return ApiResponse(res, 200, listing, listing.status === "PUBLISHED" ? "Listing published successfully" : "Listing submitted for review successfully");
});
