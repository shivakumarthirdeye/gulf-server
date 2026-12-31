import mongoose from "mongoose";

import {
  ADVERTISEMENT_DURATIONS,
} from "../advertisementSubscription/advertisementSubscription.constants.js";
import {
  SUPPORTED_PLAN_COUNTRY_ISOS,
  getCountryName,
  normalizeCountryIso,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";

const advertisementLaunchOfferSchema = new mongoose.Schema(
  {
    countryIso: {
      type: String,
      enum: SUPPORTED_PLAN_COUNTRY_ISOS,
      required: true,
      uppercase: true,
      trim: true,
      unique: true,
    },
    countryName: {
      type: String,
      trim: true,
      default: "",
    },
    enabled: {
      type: Boolean,
      default: true,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "Book any 30-Day Advertisement and Get 15 Days FREE",
    },
    description: {
      type: String,
      trim: true,
      maxlength: 240,
      default: "30 Days + 15 Days FREE",
    },
    triggerDurationDays: {
      type: Number,
      enum: ADVERTISEMENT_DURATIONS,
      default: 30,
      required: true,
    },
    freeAdditionalDays: {
      type: Number,
      min: 0,
      default: 15,
      required: true,
    },
    validFrom: {
      type: Date,
      default: null,
    },
    validUntil: {
      type: Date,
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

advertisementLaunchOfferSchema.pre("validate", function () {
  this.countryIso = normalizeCountryIso(this.countryIso);
  this.countryName = this.countryName || getCountryName(this.countryIso);

  if (this.validFrom && this.validUntil && this.validUntil < this.validFrom) {
    this.invalidate("validUntil", "Offer validity end date must be after start date");
  }
});

const AdvertisementLaunchOffer = mongoose.model(
  "AdvertisementLaunchOffer",
  advertisementLaunchOfferSchema,
);

export default AdvertisementLaunchOffer;
