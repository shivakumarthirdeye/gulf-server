import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { getCountryCallingCode } from "libphonenumber-js";
import Registration from "./registration.model.js";
import User from "../user/user.model.js";
import ApiError from "../../utils/ApiError.js";
import { generateUserId } from "../../utils/user.utils.js";
import { isMessageCentralConfigured, sendMessageCentralOtp, verifyMessageCentralOtp, resolveSmsDestinationCountry } from "../../utils/sms.service.js";
import { sendUserEmailVerification, sendRegistrationOtpEmail } from "../../utils/email.service.js";

const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const token = () => crypto.randomBytes(32).toString("hex");
const after = (seconds) => new Date(Date.now() + seconds * 1000);
const secrets = "+passwordHash +otpHash +verificationId";

// Ops switch: REGISTRATION_SMS_ENABLED=false sends every sign-up code by email.
const isSmsEnabled = () => process.env.REGISTRATION_SMS_ENABLED !== "false";
const isTestMode = () => process.env.NODE_ENV !== "production" && process.env.REGISTRATION_OTP_TEST_MODE === "true";
const isVerified = (session) => Boolean(session.phoneVerified || session.emailVerified);
const channelOf = (session) => (session.provider === "email" ? "email" : "sms");

const metadata = (session, registrationToken) => ({
  registrationToken,
  channel: channelOf(session),
  phone: `${session.countryCode} ${session.phone}`,
  email: session.email,
  sessionExpiresAt: session.expiresAt.getTime(),
  resendAt: session.resendAt.getTime(),
  expiresInSeconds: Math.max(0, Math.ceil((session.otpExpiresAt - Date.now()) / 1000)),
  resendAfterSeconds: Math.max(0, Math.ceil((session.resendAt - Date.now()) / 1000)),
});

const assertAvailable = async (payload) => {
  const existing = await User.findOne({ $or: [{ email: payload.email }, { countryCode: payload.countryCode, phone: payload.phone }] });
  if (existing) throw ApiError(409, existing.email === payload.email ? "User already exists with this email" : "User already exists with this phone number");
};

const issueOwnOtp = (session, provider) => {
  const otp = String(crypto.randomInt(100000, 1000000));
  session.otpHash = hash(otp);
  session.verificationId = null;
  session.provider = provider;
  return otp;
};

const sendSmsOtp = async (session) => {
  if (isTestMode() && !isMessageCentralConfigured()) {
    return { otp: issueOwnOtp(session, "local") };
  }
  const result = await sendMessageCentralOtp({ countryCode: session.countryCode, phone: session.phone });
  session.verificationId = result.verificationId;
  session.otpHash = null;
  session.provider = "messagecentral";
  return {};
};

const sendEmailOtp = async (session) => {
  const otp = issueOwnOtp(session, "email");
  await sendRegistrationOtpEmail({ to: session.email, fullName: session.fullName, otp });
  return isTestMode() ? { otp } : {};
};

/*
| Sends the sign-up code. SMS is the default; if SMS is disabled or the SMS
| provider fails, the code is sent to the email address instead. The dealer
| can also ask for the email channel explicitly ("send to my email instead").
*/
const deliverOtp = async (session, requestedChannel = "sms") => {
  // Count and throttle delivery attempts even when the provider fails.
  session.sends += 1;
  session.resendAt = after(60);
  await session.save();
  const log = { sessionId: String(session._id), country: session.countryIso, attempt: session.sends };
  let channel = requestedChannel === "email" ? "email" : "sms";
  let fallbackReason;
  let development = {};

  if (channel === "sms" && !isSmsEnabled()) {
    channel = "email";
    fallbackReason = "sms_disabled";
  }
  if (channel === "sms") {
    try {
      development = await sendSmsOtp(session);
    } catch (error) {
      console.warn("[registration] SMS OTP failed, falling back to email", {
        ...log, errorName: error?.name, statusCode: error?.statusCode,
      });
      channel = "email";
      fallbackReason = "sms_failed";
    }
  }
  if (channel === "email") {
    try {
      development = await sendEmailOtp(session);
    } catch (error) {
      console.error("[registration] Email OTP delivery failed", { ...log, errorName: error?.name });
      throw ApiError(503, "We couldn't send your verification code right now. Please try again in a minute.");
    }
  }

  session.otpExpiresAt = new Date(Math.min(after(300).getTime(), session.expiresAt.getTime()));
  await session.save();
  console.info("[registration] OTP send accepted", { ...log, provider: session.provider, ...(fallbackReason ? { fallbackReason } : {}) });
  return { ...(fallbackReason ? { fallbackReason } : {}), ...development };
};

export const startRegistrationService = async (payload) => {
  if (payload.countryCode !== `+${getCountryCallingCode(payload.countryIso)}`) throw ApiError(400, "Country code does not match selected country");
  resolveSmsDestinationCountry(`${payload.countryCode}${payload.phone}`);
  await assertAvailable(payload);
  const registrationToken = token();
  const passwordHash = await bcrypt.hash(payload.password, 12);
  const phoneKey = `${payload.countryCode}${payload.phone}`;
  // A unique phone key plus a lease makes limits apply across concurrent requests and IPs.
  let session;
  try {
    session = await Registration.findOneAndUpdate({
      phoneKey,
      lockedUntil: { $not: { $gt: new Date() } },
      $or: [{ expiresAt: { $lte: new Date() } }, { resendAt: { $lte: new Date() }, lockedUntil: { $not: { $gt: new Date() } }, sends: { $lt: 5 }, attempts: { $lt: 5 }, phoneVerified: false, emailVerified: { $ne: true } }],
    }, { $set: { tokenHash: hash(registrationToken), lockedUntil: after(120) }, $setOnInsert: { phoneKey, expiresAt: after(1800), resendAt: new Date(), sends: 0, attempts: 0 } }, { upsert: true, returnDocument: "after" }).select(secrets);
  } catch (error) {
    if (error.code === 11000) throw ApiError(429, "Please wait before starting registration again, or continue your existing verification");
    throw error;
  }
  if (session.expiresAt <= new Date()) {
    session.expiresAt = after(1800);
    session.sends = 0;
    session.attempts = 0;
    session.phoneVerified = false;
    session.emailVerified = false;
    session.emailSent = false;
    session.user = undefined;
  }
  Object.assign(session, { fullName: payload.fullName, email: payload.email, countryIso: payload.countryIso, countryCode: payload.countryCode, phone: payload.phone, passwordHash });
  try {
    const development = await deliverOtp(session);
    return { ...metadata(session, registrationToken), ...development };
  } catch (error) {
    await Registration.updateOne({ _id: session._id, tokenHash: hash(registrationToken) }, { $set: { lockedUntil: null, resendAt: after(60) } });
    throw error;
  } finally {
    await Registration.updateOne({ _id: session._id }, { $set: { lockedUntil: null } });
  }
};

const acquire = async (registrationToken) => {
  const session = await Registration.findOneAndUpdate({ tokenHash: hash(registrationToken), expiresAt: { $gt: new Date() }, lockedUntil: { $not: { $gt: new Date() } } }, { $set: { lockedUntil: after(120) } }, { returnDocument: "after" }).select(secrets);
  if (!session) throw ApiError(400, "Registration session expired or busy. Please retry or start registration again");
  return session;
};

export const resendRegistrationOtpService = async ({ registrationToken, channel }) => {
  const session = await acquire(registrationToken);
  try {
    if (isVerified(session)) throw ApiError(400, "Your account is already verified. Please continue registration");
    const requestedChannel = channel === "email" ? "email" : "sms";
    // Switching channel (e.g. "send to my email instead") skips the 60s wait; the 5-send cap still applies.
    const switchingChannel = requestedChannel !== channelOf(session);
    if (!switchingChannel && session.resendAt > new Date()) throw ApiError(429, "Please wait 60 seconds before requesting another OTP");
    if (session.sends >= 5 || session.attempts >= 5) throw ApiError(429, "Too many OTP attempts. Please start again after this registration session expires");
    const development = await deliverOtp(session, requestedChannel);
    return { ...metadata(session, registrationToken), ...development };
  } finally {
    await Registration.updateOne({ _id: session._id }, { $set: { lockedUntil: null } });
  }
};

export const completeRegistrationService = async ({ registrationToken, otp }) => {
  const session = await acquire(registrationToken);
  try {
    if (!isVerified(session)) {
      if (session.provider === "local" && process.env.NODE_ENV === "production") throw ApiError(400, "Please request a new SMS OTP");
      if (!session.otpExpiresAt || session.otpExpiresAt <= new Date()) throw ApiError(400, "OTP has expired. Please request a new OTP");
      if (session.attempts >= 5) throw ApiError(429, "Too many incorrect OTP attempts. Please start again after this registration session expires");
      // Persist the attempt before contacting the provider; concurrent requests cannot bypass it.
      await Registration.updateOne({ _id: session._id }, { $inc: { attempts: 1 } });
      if (session.provider === "messagecentral") {
        await verifyMessageCentralOtp({ countryCode: session.countryCode, verificationId: session.verificationId, otp });
      } else if (!session.otpHash || session.otpHash !== hash(otp)) {
        throw ApiError(400, "Invalid OTP");
      }
      if (session.provider === "email") session.emailVerified = true;
      else session.phoneVerified = true;
      session.otpHash = null;
      session.verificationId = null;
      await session.save();
    }
    let user = session.user ? await User.findById(session.user) : null;
    if (!user) {
      // Recovery after an account was persisted but the session update failed.
      user = await User.findOne({ registrationTokenHash: hash(registrationToken) });
    }
    if (!user) {
      await assertAvailable(session);
      const userId = await generateUserId();
      // insertMany skips the password pre-save hook: the pending password is already hashed.
      try {
        [user] = await User.insertMany([{ userId, fullName: session.fullName, email: session.email, countryIso: session.countryIso, countryCode: session.countryCode, phone: session.phone, password: session.passwordHash, isPhoneVerified: Boolean(session.phoneVerified), isEmailVerified: Boolean(session.emailVerified), registrationTokenHash: hash(registrationToken) }]);
      } catch (error) {
        if (error.code === 11000) throw ApiError(409, "An account already exists with this email or phone number");
        throw error;
      }
      session.user = user._id;
      await session.save();
    }
    if (!user.isActive) throw ApiError(403, "Your account is inactive");
    const phoneVerified = Boolean(user.isPhoneVerified);
    // Verified by email code: the account is complete, no verification link needed.
    if (user.isEmailVerified) return { phoneVerified, emailVerified: true, email: user.email };
    if (session.emailSent) return { phoneVerified, emailSent: true, email: user.email };
    const emailToken = token();
    const frontend = process.env.USER_FRONTEND_URL || process.env.FRONTEND_URL || "http://localhost:3000";
    // Match the existing email verification hashing scheme.
    user.emailVerificationTokenHash = hash(`${emailToken}:${process.env.JWT_REFRESH_SECRET || "gulfincart"}`);
    user.emailVerificationExpiresAt = after(86400);
    await user.save();
    let emailSent = true;
    try {
      await sendUserEmailVerification({ to: user.email, fullName: user.fullName, verificationUrl: `${frontend.replace(/\/$/, "")}/verify-email?token=${emailToken}` });
    } catch (error) {
      console.error("[registration] Verification email delivery failed", { errorName: error?.name });
      emailSent = false; // Account is recoverable through the existing resend-email action.
    }
    session.emailSent = emailSent;
    await session.save();
    return { phoneVerified, emailSent, email: user.email };
  } finally {
    await Registration.updateOne({ _id: session._id }, { $set: { lockedUntil: null } });
  }
};
