import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  listAdminNotifications,
  listUserNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  registerNotificationToken,
  revokeNotificationToken,
  sendManualAdminNotification,
} from "./notification.service.js";
import { resolveLanguage } from "../translation/translation.service.js";

const manualNotificationAudiences = new Set([
  "all",
  "user",
  "browser",
  "category",
  "owners",
  "dealers",
  "buyers",
  "anonymous",
]);

export const registerBrowserToken = asyncHandler(async (req, res) => {
  const result = await registerNotificationToken({
    userId: req.auth?.userId || null,
    token: req.body?.token,
    browserId: req.body?.browserId || "",
    permission: req.body?.permission || "unknown",
    platform: req.body?.platform || "web",
    userAgent: req.headers["user-agent"] || "",
    ipAddress: req.ip,
  });

  return ApiResponse(res, 200, result, "Notification token saved");
});

export const unregisterBrowserToken = asyncHandler(async (req, res) => {
  const result = await revokeNotificationToken({
    token: req.body?.token,
    browserId: req.body?.browserId,
  });

  return ApiResponse(res, 200, result, "Notification token revoked");
});

export const getMyNotifications = asyncHandler(async (req, res) => {
  const result = await listUserNotifications({
    userId: req.auth.userId,
    page: req.query?.page,
    limit: req.query?.limit,
    category: req.query?.category,
    type: req.query?.type,
    search: req.query?.search,
    unreadOnly: req.query?.unreadOnly === "true",
    language: resolveLanguage(req),
  });

  return ApiResponse(res, 200, result, "Notifications fetched");
});

export const readNotification = asyncHandler(async (req, res) => {
  const result = await markNotificationAsRead({
    userId: req.auth.userId,
    notificationId: req.params.notificationId,
  });

  return ApiResponse(res, 200, result, "Notification marked as read");
});

export const readAllNotifications = asyncHandler(async (req, res) => {
  const result = await markAllNotificationsAsRead(req.auth.userId);

  return ApiResponse(res, 200, result, "Notifications marked as read");
});

export const getAdminNotifications = asyncHandler(async (req, res) => {
  const result = await listAdminNotifications({
    page: req.query?.page,
    limit: req.query?.limit,
    category: req.query?.category,
    type: req.query?.type,
    search: req.query?.search,
    deliveryStatus: req.query?.deliveryStatus,
  });

  return ApiResponse(res, 200, result, "Admin notifications fetched");
});

export const sendAdminNotification = asyncHandler(async (req, res) => {
  const audience = req.body?.audience;
  const title = req.body?.title?.trim();
  const body = req.body?.body?.trim();
  const userId = req.body?.userId?.trim();
  const browserId = req.body?.browserId?.trim();
  const categoryId = req.body?.categoryId?.trim();

  if (!manualNotificationAudiences.has(audience)) {
    throw new ApiError(400, "Valid audience is required");
  }

  if (!title || !body) {
    throw new ApiError(400, "Notification title and message are required");
  }

  if (audience === "user" && !userId) {
    throw new ApiError(400, "User id is required");
  }

  if (audience === "browser" && !browserId) {
    throw new ApiError(400, "Browser id is required");
  }

  if (audience === "category" && !categoryId) {
    throw new ApiError(400, "Category is required");
  }

  const result = await sendManualAdminNotification({
    audience,
    userId,
    browserId,
    categoryId,
    title,
    body,
    link: req.body?.link?.trim() || "",
    imageUrl: req.body?.imageUrl?.trim() || "",
  });

  return ApiResponse(res, 200, result, "Notification sent");
});
