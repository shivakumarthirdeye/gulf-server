import { resendRegistrationOtp, completeRegistration } from "./auth.controller.js";
import { registrationResendSchema, registrationOtpSchema } from "./auth.validation.js";
import { Router } from "express";

import {
  forgotPassword,
  getCompanyProfile,
  getCurrentAdmin,
  loginAdmin,
  loginUser,
  logoutAdmin,
  updateAdminPassword,
  updateCompanyAddress,
  logoutUser,
  refreshAdminToken,
  refreshUserToken,
  registerUser,
  resetPassword,
  sendEmailVerification,
  sendPhoneOtp,
  verifyEmail,
  verifyPasswordOtp,
  verifyPhoneOtp,
  updatePassword,
} from "./auth.controller.js";

import {
  forgotPasswordSchema,
  loginAdminSchema,
  loginUserSchema,
  registerUserSchema,
  resetPasswordSchema,
  sendEmailVerificationSchema,
  sendPhoneOtpSchema,
  verifyEmailSchema,
  verifyPasswordOtpSchema,
  verifyPhoneOtpSchema,
  updatePasswordSchema,
  updateCompanyAddressSchema,
} from "./auth.validation.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  authLimiter,
  otpLimiter,
  requireAllowedOrigin,
  userLoginLimiter,
} from "../../middlewares/security.middleware.js";

import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import { authenticateUser } from "../../middlewares/authUser.middleware.js";

const router = Router();

router.post(
  "/admin/login",
  authLimiter,
  validateRequest(loginAdminSchema),
  loginAdmin
);

router.post("/admin/refresh-token", requireAllowedOrigin, refreshAdminToken);

router.post("/admin/logout", requireAllowedOrigin, logoutAdmin);

router.get("/admin/me", authenticateAdmin, getCurrentAdmin);

router.get("/company-profile", getCompanyProfile);

router.patch(
  "/admin/update-password",
  authenticateAdmin,
  validateRequest(updatePasswordSchema),
  updateAdminPassword
);

router.patch(
  "/admin/company-address",
  authenticateAdmin,
  validateRequest(updateCompanyAddressSchema),
  updateCompanyAddress
);

router.post(
  "/user/register",
  authLimiter,
  validateRequest(registerUserSchema),
  registerUser
);

router.post(
  "/user/login",
  userLoginLimiter,
  validateRequest(loginUserSchema),
  loginUser
);

router.post("/user/refresh-token", requireAllowedOrigin, refreshUserToken);

router.post("/user/logout", requireAllowedOrigin, logoutUser);
router.patch(
  "/user/update-password",
  authenticateUser,
  validateRequest(updatePasswordSchema),
  updatePassword
);

router.post(
  "/user/forgot-password",
  otpLimiter,
  validateRequest(forgotPasswordSchema),
  forgotPassword
);

router.post(
  "/user/verify-password-otp",
  otpLimiter,
  validateRequest(verifyPasswordOtpSchema),
  verifyPasswordOtp
);

router.post(
  "/user/reset-password",
  otpLimiter,
  validateRequest(resetPasswordSchema),
  resetPassword
);

router.post(
  "/user/send-email-verification",
  otpLimiter,
  validateRequest(sendEmailVerificationSchema),
  sendEmailVerification
);

router.post(
  "/user/verify-email",
  validateRequest(verifyEmailSchema),
  verifyEmail
);

router.post(
  "/user/send-phone-otp",
  otpLimiter,
  validateRequest(sendPhoneOtpSchema),
  sendPhoneOtp
);

router.post(
  "/user/verify-phone-otp",
  otpLimiter,
  validateRequest(verifyPhoneOtpSchema),
  verifyPhoneOtp
);

router.post("/user/register/resend-otp", otpLimiter, validateRequest(registrationResendSchema), resendRegistrationOtp);
router.post("/user/register/verify-otp", authLimiter, validateRequest(registrationOtpSchema), completeRegistration);

export default router;
