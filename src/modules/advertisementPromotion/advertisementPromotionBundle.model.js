import mongoose from "mongoose";

import {
  ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_DURATIONS,
} from "../advertisementSubscription/advertisementSubscription.constants.js";
import {
  ADVERTISEMENT_BUNDLE_CODES,
  ADVERTISEMENT_BUNDLE_STATUSES,
} from "./advertisementPromotion.defaults.js";
import {
  SUPPORTED_PLAN_COUNTRY_ISOS,
  getCountryName,
  normalizeCountryIso,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";

const bundleItemSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      enum: ADVERTISEMENT_CATEGORIES,
      required: true,
    },
    quantity: {
      type: Number,
      min: 1,
      required: true,
    },
  },
  { _id: false },
);

const advertisementPromotionBundleSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      enum: ADVERTISEMENT_BUNDLE_CODES,
      required: true,
      uppercase: true,
      trim: true,
    },
    countryIso: {
      type: String,
      enum: SUPPORTED_PLAN_COUNTRY_ISOS,
      required: true,
      uppercase: true,
      trim: true,
    },
    countryName: {
      type: String,
      trim: true,
      default: "",
    },
    name: {
      type: String,
      trim: true,
      required: true,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      default: "",
      maxlength: 240,
    },
    baseDurationDays: {
      type: Number,
      enum: ADVERTISEMENT_DURATIONS,
      default: 30,
      required: true,
    },
    items: {
      type: [bundleItemSchema],
      required: true,
      validate: {
        validator: (items) => Array.isArray(items) && items.length > 0,
        message: "At least one advertisement placement is required",
      },
    },
    bundlePrice: {
      type: Number,
      min: 0,
      required: true,
    },
    status: {
      type: String,
      enum: ADVERTISEMENT_BUNDLE_STATUSES,
      default: "ACTIVE",
    },
    displayOrder: {
      type: Number,
      min: 0,
      default: 0,
    },
    isBestValue: {
      type: Boolean,
      default: false,
    },
    createdByAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    updatedByAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

advertisementPromotionBundleSchema.index(
  { code: 1, countryIso: 1 },
  { unique: true },
);
advertisementPromotionBundleSchema.index({ countryIso: 1, status: 1 });

advertisementPromotionBundleSchema.pre("validate", function () {
  this.countryIso = normalizeCountryIso(this.countryIso);
  this.countryName = this.countryName || getCountryName(this.countryIso);
  this.items = (this.items || []).map((item) => ({
    category: item.category,
    quantity: Math.max(1, Number(item.quantity || 1)),
  }));
});

const AdvertisementPromotionBundle = mongoose.model(
  "AdvertisementPromotionBundle",
  advertisementPromotionBundleSchema,
);

export default AdvertisementPromotionBundle;
