import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  getAdminAnalyticsOverviewService,
  getAdminAnalyticsReportsService,
  getAdminAnalyticsRevenueService,
} from "./analytics.service.js";

export const getAdminAnalyticsOverview = asyncHandler(async (req, res) => {
  const result = await getAdminAnalyticsOverviewService(req.validated.query);

  return ApiResponse(res, 200, result, "Analytics overview fetched successfully");
});

export const getAdminAnalyticsRevenue = asyncHandler(async (req, res) => {
  const result = await getAdminAnalyticsRevenueService(req.validated.query);

  return ApiResponse(res, 200, result, "Revenue analytics fetched successfully");
});

export const getAdminAnalyticsReports = asyncHandler(async (req, res) => {
  const result = await getAdminAnalyticsReportsService(req.validated.query);

  return ApiResponse(res, 200, result, "Reports analytics fetched successfully");
});
