import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  getAdvertisementPromotionSettingsService,
  updateAdvertisementLaunchOfferService,
  updateAdvertisementPromotionBundleService,
} from "./advertisementPromotion.service.js";

export const getAdvertisementPromotionSettings = asyncHandler(async (req, res) => {
  const settings = await getAdvertisementPromotionSettingsService({
    countryIso: req.validated.query.country,
  });

  return ApiResponse(
    res,
    200,
    settings,
    "Advertisement promotion settings fetched successfully",
  );
});

export const updateAdvertisementPromotionBundle = asyncHandler(async (req, res) => {
  const bundle = await updateAdvertisementPromotionBundleService({
    bundleId: req.validated.params.bundleId,
    payload: req.validated.body,
    adminId: req.auth?.adminId,
  });

  return ApiResponse(
    res,
    200,
    bundle,
    "Advertisement promotion bundle updated successfully",
  );
});

export const updateAdvertisementLaunchOffer = asyncHandler(async (req, res) => {
  const launchOffer = await updateAdvertisementLaunchOfferService({
    countryIso: req.validated.query.country,
    payload: req.validated.body,
    adminId: req.auth?.adminId,
  });

  return ApiResponse(
    res,
    200,
    launchOffer,
    "Advertisement launch offer updated successfully",
  );
});
