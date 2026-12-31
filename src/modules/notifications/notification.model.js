import mongoose from "mongoose";

const notificationDeliverySchema = new mongoose.Schema(
  {
    token: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "NotificationToken",
      default: null,
    },
    status: {
      type: String,
      enum: ["PENDING", "SENT", "FAILED", "SKIPPED"],
      default: "PENDING",
    },
    providerMessageId: {
      type: String,
      trim: true,
      default: "",
    },
    errorCode: {
      type: String,
      trim: true,
      default: "",
    },
    errorMessage: {
      type: String,
      trim: true,
      default: "",
    },
    sentAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const notificationSchema = new mongoose.Schema(
  {
    recipientUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    recipientBrowserId: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },
    type: {
      type: String,
      trim: true,
      default: "GENERAL",
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    link: {
      type: String,
      trim: true,
      default: "",
    },
    data: {
      type: Map,
      of: String,
      default: {},
    },
    deliveryStatus: {
      type: String,
      enum: ["PENDING", "SENT", "PARTIAL", "FAILED", "SKIPPED"],
      default: "PENDING",
      index: true,
    },
    deliveries: {
      type: [notificationDeliverySchema],
      default: [],
    },
    readAt: {
      type: Date,
      default: null,
      index: true,
    },
    translations: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

notificationSchema.index({ recipientUser: 1, createdAt: -1 });
notificationSchema.index({ recipientBrowserId: 1, createdAt: -1 });

const Notification = mongoose.model("Notification", notificationSchema);

export default Notification;
