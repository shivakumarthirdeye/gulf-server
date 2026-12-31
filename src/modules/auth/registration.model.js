import mongoose from "mongoose";

// Pending details never become an account until possession of the phone
// (SMS code) or the email (email code) is proven.
const schema = new mongoose.Schema({
  phoneKey: { type: String, required: true, unique: true },
  tokenHash: { type: String, required: true, unique: true },
  fullName: String,
  email: String,
  countryIso: String,
  countryCode: String,
  phone: String,
  passwordHash: { type: String, select: false },
  otpHash: { type: String, select: false },
  verificationId: { type: String, select: false },
  provider: String,
  otpExpiresAt: Date,
  phoneVerified: { type: Boolean, default: false },
  // Set when the code was delivered and verified by email (SMS fallback).
  emailVerified: { type: Boolean, default: false },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  emailSent: { type: Boolean, default: false },
  attempts: { type: Number, default: 0 },
  sends: { type: Number, default: 0 },
  resendAt: Date,
  lockedUntil: Date,
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true });

export default mongoose.model("Registration", schema);
