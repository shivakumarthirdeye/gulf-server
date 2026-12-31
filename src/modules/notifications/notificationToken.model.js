import mongoose from "mongoose";

const notificationTokenSchema = new mongoose.Schema(
  {
    token: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    browserId: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    platform: {
      type: String,
      trim: true,
      default: "web",
    },
    provider: {
      type: String,
      trim: true,
      default: "firebase",
    },
    permission: {
      type: String,
      enum: ["default", "granted", "denied", "unknown"],
      default: "unknown",
      index: true,
    },
    status: {
      type: String,
      enum: ["ACTIVE", "REVOKED", "INVALID"],
      default: "ACTIVE",
      index: true,
    },
    userAgent: {
      type: String,
      trim: true,
      default: "",
    },
    ipHash: {
      type: String,
      trim: true,
      default: "",
      select: false,
    },
    lastSeenAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

notificationTokenSchema.index({ user: 1, status: 1, lastSeenAt: -1 });
notificationTokenSchema.index({ browserId: 1, status: 1, lastSeenAt: -1 });

const NotificationToken = mongoose.model(
  "NotificationToken",
  notificationTokenSchema
);

export default NotificationToken;
