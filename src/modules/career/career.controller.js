import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import * as careerService from "./career.service.js";
import { resolveLanguage } from "../translation/translation.service.js";

export const createPosition = asyncHandler(async (req, res) => {
  const { title, description } = req.body;
  const position = await careerService.createPosition({ title, description });
  return ApiResponse(res, 201, position, "Position created successfully");
});

export const getOpenPositions = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 10;

  const result = await careerService.getOpenPositions(page, limit);

  return ApiResponse(res, 200, result, "Open positions fetched");
});

// Public: unpaginated, no auth — consumed by the user-facing career page
export const getPublicPositions = asyncHandler(async (req, res) => {
  const positions = await careerService.getPublicOpenPositions(resolveLanguage(req));
  return ApiResponse(res, 200, positions, "Open positions fetched");
});

export const getStats = asyncHandler(async (req, res) => {
  const stats = await careerService.getStats();
  return ApiResponse(res, 200, stats, "Career stats fetched");
});

export const deletePosition = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const position = await careerService.softDeletePosition(id);

  if (!position) {
    throw ApiError(404, "Position not found");
  }

  return ApiResponse(res, 200, position, "Position deleted successfully");
});

export const getApplications = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 10;

  const result = await careerService.getApplications(page, limit);

  return ApiResponse(res, 200, result, "Applications fetched");
});

// Public: create an application from the "Join Our Team" form
export const createApplication = asyncHandler(async (req, res) => {
  const application = await careerService.createApplication(req.body);
  return ApiResponse(res, 201, application, "Application submitted successfully");
});

export const deleteApplication = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const application = await careerService.softDeleteApplication(id);

  if (!application) {
    throw ApiError(404, "Application not found");
  }

  return ApiResponse(res, 200, application, "Application deleted successfully");
});

export const getDeletedItems = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 10;

  const result = await careerService.getDeletedItems(page, limit);

  return ApiResponse(res, 200, result, "Deleted items fetched");
});

export const updatePosition = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const position = await careerService.updatePosition(id, req.body);

  if (!position) {
    throw ApiError(404, "Position not found");
  }

  return ApiResponse(res, 200, position, "Position updated successfully");
});
