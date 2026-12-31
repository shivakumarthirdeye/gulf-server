import mongoose from "mongoose";

import {
  PAYMENT_EVENT_STATUSES,
  PAYMENT_PROVIDERS,
  PAYMENT_PURPOSES,
  PAYMENT_STATUSES,
} from "./payment.constants.js";

const moneyField = {
  type: Number,
  min: 0,
  default: 0,
  set: (value) => Number(Number(value || 0).toFixed(3)),
};

const paymentIntentSchema = new mongoose.Schema(
  {
    publicId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      uppercase: true,
      trim: true,
    },

    provider: {
      type: String,
      enum: Object.values(PAYMENT_PROVIDERS),
      required: true,
      default: PAYMENT_PROVIDERS.TAP,
    },

    purpose: {
      type: String,
      enum: Object.values(PAYMENT_PURPOSES),
      required: true,
      index: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    targetModel: {
      type: String,
      required: true,
      trim: true,
    },

    targetId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      minlength: 3,
      maxlength: 3,
      required: true,
    },

    amount: {
      ...moneyField,
      required: true,
    },

    walletAmount: moneyField,
    onlineAmount: moneyField,

    status: {
      type: String,
      enum: Object.values(PAYMENT_STATUSES),
      default: PAYMENT_STATUSES.CREATED,
      index: true,
    },

    providerChargeId: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    providerStatus: {
      type: String,
      trim: true,
      default: "",
    },

    redirectUrl: {
      type: String,
      trim: true,
      default: "",
    },

    idempotencyKey: {
      type: String,
      trim: true,
      required: true,
      unique: true,
    },

    walletTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WalletTransaction",
      default: null,
    },

    failureReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    paidAt: {
      type: Date,
      default: null,
    },

    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },

    requestSnapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      select: false,
    },

    providerResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      select: false,
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

paymentIntentSchema.index({ purpose: 1, targetId: 1, status: 1 });
paymentIntentSchema.index({ provider: 1, providerChargeId: 1 });

const paymentEventSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      enum: Object.values(PAYMENT_PROVIDERS),
      required: true,
    },

    eventType: {
      type: String,
      trim: true,
      default: "",
    },

    providerChargeId: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    paymentIntent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentIntent",
      default: null,
      index: true,
    },

    status: {
      type: String,
      enum: Object.values(PAYMENT_EVENT_STATUSES),
      default: PAYMENT_EVENT_STATUSES.RECEIVED,
      index: true,
    },

    signatureValid: {
      type: Boolean,
      default: false,
    },

    receivedHash: {
      type: String,
      trim: true,
      default: "",
      select: false,
    },

    computedHash: {
      type: String,
      trim: true,
      default: "",
      select: false,
    },

    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      select: false,
    },

    headers: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
      select: false,
    },

    errorMessage: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },

    processedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

export const PaymentIntent = mongoose.model(
  "PaymentIntent",
  paymentIntentSchema,
);

export const PaymentEvent = mongoose.model("PaymentEvent", paymentEventSchema);
