import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { getSitemapUrlsService } from "./sitemap.service.js";

export const getSitemapUrls = asyncHandler(async (req, res) => {
  const urls = await getSitemapUrlsService();

  return ApiResponse(res, 200, urls, "Sitemap URLs fetched successfully");
});
