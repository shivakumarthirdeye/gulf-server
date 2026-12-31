import { resendRegistrationOtpService, completeRegistrationService } from "./registration.service.js";
import ApiResponse from "../../utils/ApiResponse.js";
import ApiError from "../../utils/ApiError.js";
import asyncHandler from "../../utils/asyncHandler.js";

import {
  forgotPasswordService,
  getAdminProfileService,
  getCompanyProfileService,
  loginAdminService,
  loginUserService,
  refreshUserTokenService,
  refreshAdminTokenService,
  registerUserService,
  resetPasswordService,
  sendEmailVerificationService,
  sendPhoneOtpService,
  verifyEmailService,
  verifyPasswordOtpService,
  verifyPhoneOtpService,
  updatePasswordService,
  updateAdminPasswordService,
  updateCompanyAddressService,
} from "./auth.service.js";

const getRefreshTokenCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
  maxAge: Number(
    process.env.REFRESH_TOKEN_COOKIE_MAX_AGE ||
      7 * 24 * 60 * 60 * 1000
  ),
  path: "/",
});

export const loginAdmin = asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  const result = await loginAdminService({
    email,
    password,
  });

  res.cookie(
    "adminRefreshToken",
    result.refreshToken,
    getRefreshTokenCookieOptions()
  );

  return ApiResponse(
    res,
    200,
    {
      admin: result.admin,
      accessToken: result.accessToken,
    },
    "Admin logged in successfully"
  );
});

export const refreshAdminToken = asyncHandler(async (req, res) => {
  const refreshToken = req.cookies?.adminRefreshToken;

  if (!refreshToken) {
    throw ApiError(401, "Refresh token cookie not found");
  }

  const result = await refreshAdminTokenService(refreshToken);

  return ApiResponse(
    res,
    200,
    result,
    "Access token refreshed successfully"
  );
});

export const logoutAdmin = asyncHandler(async (req, res) => {
  res.clearCookie("adminRefreshToken", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
  });

  return ApiResponse(res, 200, null, "Admin logged out successfully");
});

export const getCurrentAdmin = asyncHandler(async (req, res) => {
  const admin = await getAdminProfileService(req.admin._id);

  return ApiResponse(
    res,
    200,
    admin,
    "Admin profile fetched successfully"
  );
});

export const getCompanyProfile = asyncHandler(async (req, res) => {
  const profile = await getCompanyProfileService();

  return ApiResponse(res, 200, profile, "Company profile fetched successfully");
});

export const updateAdminPassword = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await updateAdminPasswordService(req.admin._id, payload);

  return ApiResponse(res, 200, result, "Admin password updated successfully");
});

export const updateCompanyAddress = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await updateCompanyAddressService(req.admin._id, payload);

  return ApiResponse(res, 200, result, "Company address updated successfully");
});

const otpSentMessage = (result) => (result?.channel === "email"
  ? "Verification code sent to your email"
  : "Phone verification OTP sent successfully");

const runRegistrationRequest = async (operation, service, payload) => {
  try {
    return await service(payload);
  } catch (error) {
    const statusCode = error?.statusCode || 500;
    const details = {
      operation,
      statusCode,
      errorName: error?.name,
      errorCode: error?.code,
      // Only include messages explicitly created for API responses.
      ...(error?.success === false ? { reason: error.message } : {}),
    };

    if (statusCode >= 500) {
      console.error("[registration] Request failed", details);
    } else {
      console.warn("[registration] Request rejected", details);
    }
    throw error;
  }
};

export const registerUser = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await runRegistrationRequest("send-otp", registerUserService, payload);

  res.clearCookie("userRefreshToken", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
  });

  return ApiResponse(res, 201, result, otpSentMessage(result));
});

export const loginUser = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await loginUserService(payload);

  res.cookie(
    "userRefreshToken",
    result.refreshToken,
    getRefreshTokenCookieOptions()
  );

  return ApiResponse(
    res,
    200,
    {
      user: result.user,
      accessToken: result.accessToken,
    },
    "User logged in successfully"
  );
});

export const refreshUserToken = asyncHandler(async (req, res) => {
  const refreshToken = req.cookies?.userRefreshToken;

  if (!refreshToken) {
    // Session discovery may run for guests. Explicit refresh still requires a session.
    if (req.query.bootstrap === "1") {
      return res.set("Cache-Control", "no-store").status(204).end();
    }
    throw ApiError(401, "Refresh token cookie not found");
  }

  const result = await refreshUserTokenService(refreshToken);

  return ApiResponse(
    res,
    200,
    result,
    "Access token refreshed successfully"
  );
});

export const logoutUser = asyncHandler(async (req, res) => {
  res.clearCookie("userRefreshToken", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    path: "/",
  });

  return ApiResponse(res, 200, null, "User logged out successfully");
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await forgotPasswordService(payload);

  return ApiResponse(res, 200, result, "Password reset OTP sent successfully");
});

export const verifyPasswordOtp = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await verifyPasswordOtpService(payload);

  return ApiResponse(res, 200, result, "OTP verified successfully");
});

export const resetPassword = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await resetPasswordService(payload);

  return ApiResponse(res, 200, result, "Password reset successfully");
});

export const sendEmailVerification = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await sendEmailVerificationService(payload);

  return ApiResponse(
    res,
    200,
    result,
    result.alreadyVerified
      ? "Email is already verified"
      : "Verification email sent successfully"
  );
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await verifyEmailService(payload);

  return ApiResponse(res, 200, result, "Email verified successfully");
});

export const sendPhoneOtp = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await sendPhoneOtpService(payload);

  return ApiResponse(
    res,
    200,
    result,
    result.alreadyVerified
      ? "Phone number is already verified"
      : "Phone OTP sent successfully"
  );
});

export const verifyPhoneOtp = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const result = await verifyPhoneOtpService(payload);

  return ApiResponse(res, 200, result, "Phone number verified successfully");
});

export const updatePassword = asyncHandler(async (req, res) => {
  const payload = req.validated?.body || req.body;
  const userId = req.user._id;

  const result = await updatePasswordService(userId, payload);

  return ApiResponse(res, 200, result, "Password updated successfully");
});

export const resendRegistrationOtp = asyncHandler(async (req, res) => {
  const result = await runRegistrationRequest("resend-otp", resendRegistrationOtpService, req.validated?.body || req.body);
  return ApiResponse(res, 200, result, otpSentMessage(result));
});
export const completeRegistration = asyncHandler(async (req, res) => {
  const result = await runRegistrationRequest("verify-otp-and-complete-signup", completeRegistrationService, req.validated?.body || req.body);
  let message = "Phone verified. Please check your email to finish signing up.";
  if (result.emailVerified && !result.phoneVerified) message = "Email verified. Your account is ready, please sign in.";
  else if (result.emailSent === false) message = "Phone verified. Please resend the verification email to finish signing up.";
  return ApiResponse(res, 200, result, message);
});
