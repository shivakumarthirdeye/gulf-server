import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";

import {
  createContactUsService,
  getContactUsOverviewService,
  getAllContactUsService,
  getContactUsByIdService,
  deleteContactUsService,
} from "./contactUs.service.js";

export const createContactUs = asyncHandler(async (req, res) => {
  const entry = await createContactUsService(req.validated.body);

  return ApiResponse(res, 201, entry, "Your message has been sent successfully");
});

export const getContactUsOverview = asyncHandler(async (req, res) => {
  const overview = await getContactUsOverviewService();

  return ApiResponse(res, 200, overview, "Overview fetched successfully");
});

export const getAllContactUs = asyncHandler(async (req, res) => {
  const result = await getAllContactUsService(req.validated.query);

  return ApiResponse(res, 200, result, "Enquiries fetched successfully");
});

export const getContactUsById = asyncHandler(async (req, res) => {
  const { id } = req.validated.params;

  const entry = await getContactUsByIdService(id);

  return ApiResponse(res, 200, entry, "Enquiry fetched successfully");
});

export const deleteContactUs = asyncHandler(async (req, res) => {
  const { id } = req.validated.params;
  const adminId = req.admin._id;

  await deleteContactUsService(id, adminId);

  return ApiResponse(res, 200, null, "Enquiry deleted successfully");
});