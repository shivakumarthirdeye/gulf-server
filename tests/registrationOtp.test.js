import assert from "node:assert/strict";
import test from "node:test";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import express from "express";
import authRoutes from "../src/modules/auth/auth.routes.js";
import Registration from "../src/modules/auth/registration.model.js";
import User from "../src/modules/user/user.model.js";
import Counter from "../src/shared/counter/counter.model.js";
import { startRegistrationService, resendRegistrationOtpService, completeRegistrationService } from "../src/modules/auth/registration.service.js";
import { registerUserSchema, registrationOtpSchema } from "../src/modules/auth/auth.validation.js";

const digest = (value) => crypto.createHash("sha256").update(value).digest("hex");
const payload = { fullName: "Test Buyer", email: "buyer@example.com", countryIso: "BH", countryCode: "+973", phone: "36001234", password: "Password1!", confirmPassword: "Password1!" };

test("registration phone OTP lifecycle", async (t) => {
  const originalEnv = { ...process.env };
  Object.assign(process.env, { NODE_ENV: "test", REGISTRATION_OTP_TEST_MODE: "true", MESSAGE_CENTRAL_CUSTOMER_ID: "", MESSAGE_CENTRAL_EMAIL: "", MESSAGE_CENTRAL_KEY: "", SMTP_HOST: "test", SMTP_PORT: "587", SMTP_USER: "test", SMTP_PASS: "test" });
  t.after(() => { process.env = originalEnv; });
  let session, user, mailFails, smsFails, events, otpMailFails, lastEmailOtp;
  const reset = () => { session = null; user = null; mailFails = false; smsFails = false; otpMailFails = false; lastEmailOtp = null; events = []; delete process.env.REGISTRATION_SMS_ENABLED; };
  reset();
  t.mock.method(nodemailer, "createTransport", () => ({ sendMail: async (mail) => {
    if (/verification code/i.test(mail.subject)) {
      // Sign-up code sent by email (SMS fallback / "send to my email instead").
      events.push("emailOtp");
      assert.equal(user, null, "no account may exist before the code is verified");
      if (otpMailFails) throw Error("SMTP offline");
      assert.equal(mail.to, payload.email);
      lastEmailOtp = mail.text.match(/code is (\d{6})/)[1];
      return;
    }
    events.push("email");
    assert.ok(user?.isPhoneVerified);
    if (mailFails) throw Error("SMTP offline");
    assert.equal(mail.to, payload.email);
    const emailToken = mail.text.match(/token=([a-f0-9]{64})/)[1];
    assert.equal(user.emailVerificationTokenHash, digest(`${emailToken}:${process.env.JWT_REFRESH_SECRET || "gulfincart"}`));
  } }));
  t.mock.method(User, "findOne", async (query) => query.registrationTokenHash ? (user?.registrationTokenHash === query.registrationTokenHash ? user : null) : user);
  t.mock.method(User, "findById", async () => user);
  t.mock.method(Counter, "findOneAndUpdate", () => ({ lean: async () => ({ sequence: 1 }) }));
  t.mock.method(User, "insertMany", async ([data]) => {
    events.push("account");
    assert.ok(session.phoneVerified || session.emailVerified, "account only after the phone or email code is verified");
    user = new User(data);
    await user.validate();
    user.save = async () => user;
    return [user];
  });
  t.mock.method(Registration, "findOneAndUpdate", (query, update, options) => ({ select: async () => {
    if (options.upsert) {
      if (session && (session.lockedUntil > new Date() || session.resendAt > new Date() || session.sends >= 5 || session.phoneVerified)) throw Object.assign(Error("duplicate"), { code: 11000 });
      if (!session) {
        session = new Registration({ ...update.$setOnInsert, ...update.$set });
        session.save = async () => session;
      }
    } else if (!session || session.tokenHash !== query.tokenHash || session.expiresAt <= new Date() || session.lockedUntil > new Date()) return null;
    Object.assign(session, update.$set);
    return session;
  } }));
  t.mock.method(Registration, "updateOne", async (query, update) => {
    if (update.$set) Object.assign(session, update.$set);
    if (update.$inc) session.attempts += update.$inc.attempts;
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    const path = new URL(url).pathname;
    if (smsFails) throw Error("SMS offline");
    if (path.endsWith("/send")) events.push("sms");
    const data = path.endsWith("/token") ? { token: "provider-token" } : path.endsWith("/send") ? { verificationId: "verification-123" } : { verificationStatus: "VERIFICATION_COMPLETED" };
    return { ok: true, text: async () => JSON.stringify({ responseCode: 200, data }) };
  });

  await t.test("validates phone, country and OTP inputs", () => {
    assert.equal(registerUserSchema.validate(payload).error, undefined);
    assert.ok(registerUserSchema.validate({ ...payload, countryCode: "+971" }).error);
    assert.ok(registrationOtpSchema.validate({ registrationToken: "bad", otp: "123456" }).error);
    assert.ok(registrationOtpSchema.validate({ registrationToken: "a".repeat(64), otp: "12345" }).error);
  });
  await t.test("no account or email before OTP; pending secrets are hashed", async () => {
    reset();
    const result = await startRegistrationService(payload);
    assert.equal(user, null);
    assert.deepEqual(events, []);
    assert.match(result.registrationToken, /^[a-f0-9]{64}$/);
    assert.equal(session.tokenHash, digest(result.registrationToken));
    assert.notEqual(session.otpHash, result.otp);
    assert.equal(await bcrypt.compare(payload.password, session.passwordHash), true);
    assert.equal(result.resendAfterSeconds, 60);
    assert.ok(result.expiresInSeconds <= 300);
  });
  await t.test("wrong OTP counts attempts; no account created", async () => {
    const token = (await (async () => { reset(); return startRegistrationService(payload); })()).registrationToken;
    for (let i = 0; i < 5; i++) await assert.rejects(completeRegistrationService({ registrationToken: token, otp: "000000" }), { statusCode: 400 });
    await assert.rejects(completeRegistrationService({ registrationToken: token, otp: "000000" }), { statusCode: 429 });
    assert.equal(session.attempts, 5);
    assert.equal(user, null);
  });
  await t.test("expired, invalid and concurrent sessions are rejected", async () => {
    reset();
    const result = await startRegistrationService(payload);
    await assert.rejects(completeRegistrationService({ registrationToken: "a".repeat(64), otp: result.otp }), { statusCode: 400 });
    session.lockedUntil = new Date(Date.now() + 60000);
    await assert.rejects(completeRegistrationService({ registrationToken: result.registrationToken, otp: result.otp }), { statusCode: 400 });
    session.lockedUntil = null;
    session.otpExpiresAt = new Date(0);
    await assert.rejects(completeRegistrationService({ registrationToken: result.registrationToken, otp: result.otp }), /expired/);
    session.expiresAt = new Date(0);
    await assert.rejects(resendRegistrationOtpService(result), /expired/);
  });
  await t.test("resend cooldown, replacement code and total send cap", async () => {
    reset();
    const result = await startRegistrationService(payload);
    await assert.rejects(resendRegistrationOtpService(result), { statusCode: 429 });
    await assert.rejects(startRegistrationService(payload), { statusCode: 429 });
    session.resendAt = new Date(0);
    const next = await resendRegistrationOtpService(result);
    assert.equal(session.otpHash, digest(next.otp));
    assert.equal(session.sends, 2);
    session.resendAt = new Date(0); session.sends = 5;
    await assert.rejects(resendRegistrationOtpService(result), { statusCode: 429 });
  });
  await t.test("correct OTP creates verified phone account then email; retries are idempotent", async () => {
    reset();
    const result = await startRegistrationService(payload);
    const completed = await completeRegistrationService({ ...result, otp: result.otp });
    assert.equal(completed.emailSent, true);
    assert.deepEqual(events, ["account", "email"]);
    assert.equal(user.isEmailVerified, false);
    assert.equal(await bcrypt.compare(payload.password, user.password), true);
    assert.equal(session.otpHash, null);
    await completeRegistrationService({ ...result, otp: result.otp });
    assert.deepEqual(events, ["account", "email"]);
    await assert.rejects(startRegistrationService(payload), { statusCode: 409 });
  });
  await t.test("email failure preserves account and allows retry without rechecking consumed OTP", async () => {
    reset();
    const result = await startRegistrationService(payload);
    mailFails = true;
    assert.equal((await completeRegistrationService({ ...result, otp: result.otp })).emailSent, false);
    assert.equal(user.isPhoneVerified, true);
    mailFails = false;
    assert.equal((await completeRegistrationService({ ...result, otp: result.otp })).emailSent, true);
    assert.equal(events.filter((event) => event === "account").length, 1);
  });
  await t.test("production cannot accept an OTP issued by development test mode", async () => {
    reset();
    const result = await startRegistrationService(payload);
    process.env.NODE_ENV = "production";
    await assert.rejects(completeRegistrationService({ ...result, otp: result.otp }), /new SMS OTP/);
    assert.equal(user, null);
    process.env.NODE_ENV = "test";
  });
  await t.test("production without SMS configuration falls back to an email code (never exposed)", async () => {
    reset();
    process.env.NODE_ENV = "production";
    const result = await startRegistrationService(payload);
    assert.equal(result.channel, "email");
    assert.equal(result.fallbackReason, "sms_failed");
    assert.equal(result.otp, undefined);
    assert.equal(session.provider, "email");
    assert.equal(session.otpHash, digest(lastEmailOtp));
    assert.equal(user, null);
    assert.deepEqual(events, ["emailOtp"]);
    process.env.NODE_ENV = "test";
  });
  await t.test("production uses SMS provider and never exposes OTP", async () => {
    reset();
    Object.assign(process.env, { NODE_ENV: "production", MESSAGE_CENTRAL_CUSTOMER_ID: "customer", MESSAGE_CENTRAL_EMAIL: "test@example.com", MESSAGE_CENTRAL_KEY: "key" });
    const result = await startRegistrationService(payload);
    assert.equal(result.otp, undefined);
    assert.equal(session.provider, "messagecentral");
    await completeRegistrationService({ ...result, otp: "123456" });
    assert.deepEqual(events, ["sms", "account", "email"]);
  });
  await t.test("SMS provider failure falls back to an email code; no account yet", async () => {
    reset(); smsFails = true;
    const result = await startRegistrationService(payload);
    assert.equal(result.channel, "email");
    assert.equal(result.fallbackReason, "sms_failed");
    assert.equal(result.otp, undefined);
    assert.equal(user, null);
    assert.equal(session.sends, 1);
    assert.deepEqual(events, ["emailOtp"]);
  });
  await t.test("SMS and email both failing creates no account and retains throttle", async () => {
    reset(); smsFails = true; otpMailFails = true;
    await assert.rejects(startRegistrationService(payload), { statusCode: 503 });
    assert.equal(user, null);
    assert.equal(session.lockedUntil, null);
    assert.equal(session.sends, 1);
    assert.ok(session.resendAt > new Date());
  });
  await t.test("email code verifies the email, creates the account and sends no link", async () => {
    reset();
    Object.assign(process.env, { NODE_ENV: "test", MESSAGE_CENTRAL_CUSTOMER_ID: "", MESSAGE_CENTRAL_EMAIL: "", MESSAGE_CENTRAL_KEY: "" });
    process.env.REGISTRATION_SMS_ENABLED = "false";
    const result = await startRegistrationService(payload);
    assert.equal(result.channel, "email");
    assert.equal(result.fallbackReason, "sms_disabled");
    assert.equal(result.otp, lastEmailOtp); // test mode exposes it, like the SMS test OTP
    await assert.rejects(completeRegistrationService({ ...result, otp: "000000" }), /Invalid OTP/);
    assert.equal(session.attempts, 1);
    assert.equal(user, null);
    const completed = await completeRegistrationService({ ...result, otp: lastEmailOtp });
    assert.deepEqual(completed, { phoneVerified: false, emailVerified: true, email: payload.email });
    assert.equal(user.isEmailVerified, true);
    assert.equal(user.isPhoneVerified, false);
    assert.equal(session.emailVerified, true);
    assert.equal(session.phoneVerified, false);
    assert.deepEqual(events, ["emailOtp", "account"]); // no verification-link email
    // Retry is idempotent and the session cannot send more codes.
    assert.deepEqual(await completeRegistrationService({ ...result, otp: lastEmailOtp }), completed);
    session.resendAt = new Date(0);
    await assert.rejects(resendRegistrationOtpService({ ...result, channel: "email" }), /already verified/);
  });
  await t.test("'send to my email instead' switches channel without the 60s wait; send cap still applies", async () => {
    reset();
    Object.assign(process.env, { NODE_ENV: "test", MESSAGE_CENTRAL_CUSTOMER_ID: "", MESSAGE_CENTRAL_EMAIL: "", MESSAGE_CENTRAL_KEY: "" });
    const result = await startRegistrationService(payload);
    assert.equal(result.channel, "sms");
    assert.equal(session.provider, "local");
    await assert.rejects(resendRegistrationOtpService(result), { statusCode: 429 }); // same channel waits
    const switched = await resendRegistrationOtpService({ ...result, channel: "email" });
    assert.equal(switched.channel, "email");
    assert.equal(session.provider, "email");
    assert.equal(session.otpHash, digest(lastEmailOtp));
    assert.equal(session.sends, 2);
    await assert.rejects(resendRegistrationOtpService({ ...result, channel: "email" }), { statusCode: 429 });
    // The old SMS code no longer works; the email code does.
    await assert.rejects(completeRegistrationService({ ...result, otp: result.otp === lastEmailOtp ? "000000" : result.otp }), /Invalid OTP/);
    const completed = await completeRegistrationService({ ...result, otp: lastEmailOtp });
    assert.equal(completed.emailVerified, true);
    reset();
    const capped = await startRegistrationService(payload);
    session.sends = 5;
    await assert.rejects(resendRegistrationOtpService({ ...capped, channel: "email" }), { statusCode: 429 });
  });
  await t.test("HTTP registration routes reject invalid country, sessions and OTP before DB access", async () => {
    reset();
    Object.assign(process.env, { NODE_ENV: "test", MESSAGE_CENTRAL_CUSTOMER_ID: "", MESSAGE_CENTRAL_EMAIL: "", MESSAGE_CENTRAL_KEY: "" });
    const app = express();
    app.use(express.json());
    app.use("/auth", authRoutes);
    app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    const post = (path, body) => fetch(`http://127.0.0.1:${server.address().port}/auth/user/${path}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    // Other tests replace fetch to isolate the SMS provider. Use the real native fetch here.
    t.mock.restoreAll();
    // These invalid requests must fail validation without database access.
    try {
      const invalid = await post("register", { ...payload, countryCode: "+971" });
      assert.equal(invalid.status, 400);
      const missingToken = await post("register/verify-otp", { otp: "123456" });
      assert.equal(missingToken.status, 400);
      const invalidOtp = await post("register/verify-otp", { registrationToken: "a".repeat(64), otp: "123" });
      assert.equal(invalidOtp.status, 400);
      const resend = await post("register/resend-otp", {});
      assert.equal(resend.status, 400);
      const badChannel = await post("register/resend-otp", { registrationToken: "a".repeat(64), channel: "whatsapp" });
      assert.equal(badChannel.status, 400);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

});
