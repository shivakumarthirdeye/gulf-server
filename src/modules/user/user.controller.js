import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  blockUserService,
  deleteUserByAdminService,
  deleteMyAccountService,
  getMyAccountDeletionPreviewService,
  getUserProfileService,
  getUserByIdService,
  getDeletedAccountsService,
  getUsersService,
  getUserStatisticsService,
  updateUserCurrentLocationService,
  updateUserProfileService,
} from "./user.service.js";

export const getUserStatistics = asyncHandler(async (req, res) => {
  const statistics = await getUserStatisticsService(req.query);

  return ApiResponse(res, 200, { statistics }, "User statistics fetched successfully");
});

export const getCurrentUser = asyncHandler(async (req, res) => {
  const user = await getUserProfileService(req.user._id,req.query);

  return ApiResponse(res, 200, { user }, "User profile fetched successfully");
});

export const updateCurrentUser = asyncHandler(async (req, res) => {
  const user = await updateUserProfileService({
    userId: req.user._id,
    payload: req.validated?.body || req.body,
    uploadedFile: req.uploadedFile,
  });

  return ApiResponse(res, 200, { user }, "User profile updated successfully");
});

export const updateCurrentUserLocation = asyncHandler(async (req, res) => {
  const user = await updateUserCurrentLocationService({
    userId: req.user._id,
    payload: req.validated?.body || req.body,
  });

  return ApiResponse(res, 200, { user }, "Current location updated successfully");
});

export const getMyAccountDeletionPreview = asyncHandler(async (req, res) => {
  const preview = await getMyAccountDeletionPreviewService(req.user._id);

  return ApiResponse(res, 200, { preview }, "Account deletion preview fetched successfully");
});

export const deleteMyAccount = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await deleteMyAccountService({
    userId: req.user._id,
    password: payload.password,
    reason: payload.reason,
  });

  res.clearCookie("userRefreshToken", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
  });

  return ApiResponse(res, 200, result, "Account deleted successfully");
});

export const getUsers = asyncHandler(async (req, res) => {
  const result = await getUsersService(req.query);

  return ApiResponse(res, 200, result, "Users fetched successfully");
});

export const getDeletedAccounts = asyncHandler(async (req, res) => {
  const result = await getDeletedAccountsService(req.query);

  return ApiResponse(res, 200, result, "Deleted accounts fetched successfully");
});

export const getUserById = asyncHandler(async (req, res) => {
  const result = await getUserByIdService(req.query);

  return ApiResponse(res, 200, { user: result }, "User fetched successfully");
});

export const blockUser = asyncHandler(async (req, res) => {
  const result = await blockUserService({
    ...req.body,
    adminId: req.admin?._id,
  });

  return ApiResponse(
    res,
    200,
    { user: result },
    result.isActive ? "User unblocked successfully" : "User blocked successfully",
  );
});

export const deleteUserByAdmin = asyncHandler(async (req, res) => {
  const result = await deleteUserByAdminService({
    ...req.body,
    adminId: req.admin?._id,
  });

  return ApiResponse(res, 200, result, "User account deleted successfully");
});
