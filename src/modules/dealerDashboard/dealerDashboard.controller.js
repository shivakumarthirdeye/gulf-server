// src/modules/dealerDashboard/dealerDashboard.controller.js

import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";

import {
  getDealerDashboardSummary,
  getDealerDashboardMonthlyViews,
} from "./dealerDashboard.service.js";

export const getDashboardSummary = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const data = await getDealerDashboardSummary(userId);

  return ApiResponse(
    res,
    200,
    data,
    "Dealer dashboard fetched successfully"
  );
});

export const getDashboardMonthlyViews = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const data = await getDealerDashboardMonthlyViews(userId);

  return ApiResponse(
    res,
    200,
    data,
    "Dealer monthly views fetched successfully"
  );
});