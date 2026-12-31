import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import * as seoService from "./seo.service.js";
import { resolveLanguage } from "../translation/translation.service.js";

export const getSeoSetting = asyncHandler(async (req, res) => {
  const { pageType } = req.params;
  const setting = await seoService.getByPageType(pageType, resolveLanguage(req), req.validated.query.countryIso);
  return ApiResponse(res, 200, setting, "SEO setting fetched");
});

export const getAdminSeoSetting = asyncHandler(async (req, res) => {
  const setting = await seoService.getByPageType(req.params.pageType, "en", req.validated.query.countryIso, { inherit: false });
  return ApiResponse(res, 200, setting, "SEO setting fetched");
});

export const updateSeoSetting = asyncHandler(async (req, res) => {
  const { pageType } = req.params;
  const setting = await seoService.updateByPageType(pageType, req.validated.body, req.validated.query.countryIso);
  return ApiResponse(res, 200, setting, "SEO setting updated");
});

export const getAllSeoSettings = asyncHandler(async (req, res) => {
  const settings = await seoService.getAll(req.validated.query.countryIso);
  return ApiResponse(res, 200, settings, "All SEO settings fetched");
});
