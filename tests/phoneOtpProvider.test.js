import assert from "node:assert/strict";
import test from "node:test";
import nodemailer from "nodemailer";
import User from "../src/modules/user/user.model.js";
import AdminDealerPhoneVerification from "../src/modules/dealer-verification/adminDealerPhoneVerification.model.js";
import {
  forgotPasswordService,
  resetPasswordService,
  sendPhoneOtpService,
  verifyPasswordOtpService,
  verifyPhoneOtpService,
} from "../src/modules/auth/auth.service.js";
import {
  sendAdminDealerPhoneOtp,
  verifyAdminDealerPhoneOtp,
} from "../src/modules/dealer-verification/dealer.verification.service.js";

const phone = { countryIso: "BH", countryCode: "+973", phone: "36001234" };
const phoneContact = `${phone.countryCode}${phone.phone}`;
const otp = "123456";

test("phone OTPs use MessageCentral while email reset uses SMTP", async (t) => {
  const originalEnv = { ...process.env };
  Object.assign(process.env, {
    NODE_ENV: "test",
    MESSAGE_CENTRAL_BASE_URL: "https://provider.example",
    MESSAGE_CENTRAL_CUSTOMER_ID: "customer",
    MESSAGE_CENTRAL_EMAIL: "provider@example.com",
    MESSAGE_CENTRAL_KEY: "key",
    SMTP_HOST: "test",
    SMTP_PORT: "587",
    SMTP_USER: "test",
    SMTP_PASS: "test",
  });
  t.after(() => { process.env = originalEnv; });

  const user = {
    ...phone,
    _id: "user",
    email: "user@example.com",
    isActive: true,
    isEmailVerified: true,
    save: async () => {},
  };
  const requests = [];
  const emails = [];
  let dealerVerification;
  t.mock.method(User, "findOne", () => ({ select: async () => user }));
  t.mock.method(User, "updateOne", async (filter, { $set }) => {
    if (filter.passwordResetOtpVerificationId !== user.passwordResetOtpVerificationId) {
      return { matchedCount: 0 };
    }
    Object.assign(user, $set);
    return { matchedCount: 1 };
  });
  t.mock.method(AdminDealerPhoneVerification, "create", async (data) => {
    dealerVerification = { ...data, save: async () => {} };
  });
  t.mock.method(AdminDealerPhoneVerification, "findOne", () => ({
    sort: () => ({ select: async () => dealerVerification }),
  }));
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async (message) => { emails.push(message); },
  }));
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith("/token")) {
      return { ok: true, text: async () => JSON.stringify({ token: "provider-token" }) };
    }
    requests.push(pathname);
    assert.equal(options.headers.authToken, "provider-token");
    if (pathname.endsWith("/send")) {
      assert.equal(options.method, "POST");
      assert.equal(searchParams.get("countryCode"), "973");
      assert.equal(searchParams.get("mobileNumber"), phone.phone);
      assert.equal(searchParams.get("flowType"), "SMS");
      assert.equal(searchParams.get("otpLength"), "6");
      return { ok: true, text: async () => JSON.stringify({ responseCode: 200, data: { verificationId: `id-${requests.length}` } }) };
    }
    assert.match(searchParams.get("verificationId"), /^id-\d+$/);
    const responseCode = searchParams.get("code") === otp ? 200 : 702;
    return { ok: true, text: async () => JSON.stringify({ responseCode }) };
  });

  await t.test("password reset by SMS validates and consumes the provider challenge", async () => {
    const result = await forgotPasswordService({ contact: phoneContact });
    assert.equal(result.otp, undefined);
    assert.equal(user.passwordResetOtpHash, null);
    assert.equal(user.passwordResetOtpVerificationId, "id-1");
    await assert.rejects(verifyPasswordOtpService({ contact: user.email, otp }), /request a new OTP/);
    await assert.rejects(verifyPasswordOtpService({ contact: phoneContact, otp: "111111" }), /Invalid OTP/);
    const { resetToken } = await verifyPasswordOtpService({ contact: phoneContact, otp });
    await assert.rejects(verifyPasswordOtpService({ contact: phoneContact, otp }), /request a new OTP/);
    await resetPasswordService({ contact: phoneContact, resetToken, password: "NewPassword1!" });
    assert.equal(user.passwordResetTokenHash, null);
  });

  await t.test("email reset still validates the emailed code", async () => {
    const requestCount = requests.length;
    const result = await forgotPasswordService({ contact: user.email });
    assert.equal(emails.length, 1);
    assert.match(emails[0].text, new RegExp(result.otp));
    await assert.rejects(verifyPasswordOtpService({ contact: phoneContact, otp: result.otp }), /request a new OTP/);
    assert.ok((await verifyPasswordOtpService({ contact: user.email, otp: result.otp })).resetToken);
    assert.equal(requests.length, requestCount);
  });

  await t.test("profile phone verification uses a provider challenge", async () => {
    const result = await sendPhoneOtpService(phone);
    assert.equal(result.otp, undefined);
    assert.equal(user.phoneOtpProvider, "messagecentral");
    await verifyPhoneOtpService({ ...phone, otp });
    assert.equal(user.isPhoneVerified, true);
  });

  await t.test("admin dealer verification sends SMS and returns only the verified token after validation", async () => {
    const adminUserId = "admin";
    const result = await sendAdminDealerPhoneOtp({ ...phone, adminUserId });
    assert.equal(result.otp, undefined);
    assert.equal(dealerVerification.provider, "messagecentral");
    assert.ok((await verifyAdminDealerPhoneOtp({ ...phone, otp, adminUserId })).phoneVerificationToken);
    assert.equal(dealerVerification.verificationId, null);
  });
});
