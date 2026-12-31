import nodemailer from "nodemailer";

import { createAdvertisementRejectionEmail } from "./mailTemplates/advertisementRejection.template.js";
import {
  createFigmaEmailTemplate,
  escapeHtml,
} from "./mailTemplates/baseEmailTemplate.js";

let transporter;

const getTransporter = () => {
  if (transporter) return transporter;

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS) {
    throw new Error(
      "SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS are required"
    );
  }

  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure:
      process.env.SMTP_SECURE === "true" || Number(SMTP_PORT) === 465,
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  return transporter;
};

export const sendEmail = async ({ to, subject, html, text }) => {
  const mailer = getTransporter();

  return mailer.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER,
    to,
    subject,
    html,
    text,
  });
};

export const sendUserEmailVerification = async ({
  to,
  fullName,
  verificationUrl,
  extraMessage,
}) => {
  const safeName = escapeHtml(fullName || "there");
  const safeUrl = escapeHtml(verificationUrl);
  const safeExtraMessage = extraMessage ? escapeHtml(extraMessage) : "";

  return sendEmail({
    to,
    subject: "Welcome to GulfInCart - Verify Your Email",
    text:
      `Hi ${fullName || "there"}, thank you for joining GulfInCart.\n\n` +
      "You are just one step away from accessing our marketplace for buying, selling, and renting vehicles and heavy equipment across the Gulf.\n\n" +
      (extraMessage ? `${extraMessage}\n\n` : "") +
      `Verify your account here: ${verificationUrl}\n\nThis link expires in 24 hours.`,
    html: createFigmaEmailTemplate({
      heroTitle: "Welcome to GulfInCart - Verify Your Email",
      lead: "Complete your account setup and start exploring GulfInCart.",
      bodyLines: [
        `Hi ${safeName},`,
        "Thank you for joining GulfInCart.",
        "You're just one step away from accessing our marketplace for buying, selling, and renting vehicles and heavy equipment across the Gulf.",
        ...(safeExtraMessage ? [safeExtraMessage] : []),
        `Use the verification link to activate your account and start using all platform features.`,
        `<span style="font-size:14px;line-height:1.6;word-break:break-all;color:#2855df">${safeUrl}</span>`,
        "This link expires in 24 hours.",
      ],
      ctaLabel: "Verify Email",
      ctaUrl: verificationUrl,
    }),
  });
};

export const sendRegistrationOtpEmail = async ({ to, fullName, otp }) => {
  const safeName = escapeHtml(fullName || "there");
  const safeOtp = escapeHtml(otp);

  return sendEmail({
    to,
    subject: "Your GulfInCart verification code",
    text: `Hi ${fullName || "there"}, your GulfInCart verification code is ${otp}. It expires in 5 minutes. If you did not try to create an account, you can ignore this email.`,
    html: createFigmaEmailTemplate({
      heroTitle: "Verify Your Email",
      lead: "Use this code to finish creating your GulfInCart account.",
      bodyLines: [
        `Hi ${safeName},`,
        `Your verification code is <span style="color:#2855df;font-weight:700;font-size:20px;letter-spacing:4px">${safeOtp}</span>.`,
        "This code expires in 5 minutes.",
        "If you did not try to create an account, you can ignore this email.",
      ],
    }),
  });
};

export const sendPasswordResetOtpEmail = async ({ to, fullName, otp }) => {
  const safeName = escapeHtml(fullName || "there");
  const safeOtp = escapeHtml(otp);

  return sendEmail({
    to,
    subject: "Your GulfInCart password reset OTP",
    text: `Hi ${fullName || "there"}, your GulfInCart password reset OTP is ${otp}. It expires in 10 minutes.`,
    html: createFigmaEmailTemplate({
      heroTitle: "Password Reset OTP",
      lead: "Use this OTP to reset your GulfInCart password.",
      bodyLines: [
        `Hi ${safeName},`,
        "We received a request to reset your GulfInCart password.",
        `Your OTP is <span style="color:#2855df;font-weight:700">${safeOtp}</span>.`,
        "This OTP expires in 10 minutes.",
        "If you did not request it, you can ignore this email.",
      ],
    }),
  });
};

export const sendAdvertisementRejectionEmail = async ({
  to,
  fullName,
  advertisementId,
  advertisementName,
  reason,
  remark,
}) => {
  const template = createAdvertisementRejectionEmail({
    fullName,
    advertisementId,
    advertisementName,
    reason,
    remark,
  });

  return sendEmail({
    to,
    subject: template.subject,
    text: template.text,
    html: template.html,
  });
};
