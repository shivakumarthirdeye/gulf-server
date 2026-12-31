import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import { getHomeStatsService, recordSiteVisitorService } from "./homeStats.service.js";

export const recordSiteVisitor = asyncHandler(async (req, res) => {
  const countryIso = await recordSiteVisitorService(req.body?.visitorId, req.body?.countryIso);
  return ApiResponse(res, 200, countryIso ? { countryIso } : null, "Site visit recorded successfully");
});

export const getHomeStats = asyncHandler(async (req, res) => {
  const stats = await getHomeStatsService(req.query.countryIso);
  return ApiResponse(res, 200, stats, "Home stats fetched successfully");
});
