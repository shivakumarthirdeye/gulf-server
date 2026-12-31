import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";

import {
  getDealerProfileMasterOptionsService,
  getDealerProfileMastersService,
  updateDealerProfileMasterService,
} from "./dealerProfileMaster.service.js";

export const getDealerProfileMasters = asyncHandler(async (req, res) => {
  const result = await getDealerProfileMastersService(req.validated.query);

  return ApiResponse(
    res,
    200,
    result,
    "Dealer profile masters fetched successfully",
  );
});

export const getDealerProfileMasterOptions = asyncHandler(async (req, res) => {
  const options = await getDealerProfileMasterOptionsService(
    req.validated.query,
  );

  return ApiResponse(
    res,
    200,
    options,
    "Dealer profile master options fetched successfully",
  );
});

export const updateDealerProfileMaster = asyncHandler(async (req, res) => {
  const master = await updateDealerProfileMasterService(
    req.validated.params.key,
    req.validated.body,
  );

  return ApiResponse(
    res,
    200,
    master,
    "Dealer profile master updated successfully",
  );
});
