import mongoose from "mongoose";

import {
  ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_DURATIONS,
} from "./advertisementSubscription.constants.js";
import {
  PLAN_COUNTRY_STATUSES,
  SUPPORTED_PLAN_COUNTRY_ISOS,
  getCurrencyForCountry,
  getCountryName,
  normalizeCountryIso,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";

const pricingTierSchema = new mongoose.Schema(
  {
    durationDays: {
      type: Number,
      enum: ADVERTISEMENT_DURATIONS,
      required: true,
    },

    price: {
      type: Number,
      min: 0,
      required: true,
    },

    isMostPopular: {
      type: Boolean,
      default: false,
    },
  },
  { _id: false },
);

const countryAdvertisementPricingSchema = new mongoose.Schema(
  {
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
    currency: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      minlength: 3,
      maxlength: 3,
    },
    pricingTiers: {
      type: [pricingTierSchema],
      required: true,
      validate: {
        validator: (tiers) =>
          ADVERTISEMENT_DURATIONS.every((days) =>
            tiers.some((tier) => tier.durationDays === days),
          ),
        message: "Pricing is required for every advertisement duration",
      },
    },
    vatEnabled: {
      type: Boolean,
      default: false,
    },
    vatPercentage: {
      type: Number,
      min: 0,
      default: 0,
    },
    taxName: {
      type: String,
      trim: true,
      default: "VAT",
    },
    status: {
      type: String,
      enum: PLAN_COUNTRY_STATUSES,
      default: "COMING_SOON",
    },
  },
  { _id: false },
);

const advertisementSubscriptionSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      enum: ADVERTISEMENT_CATEGORIES,
      required: true,
    },

    pricingTiers: {
      type: [pricingTierSchema],
      required: true,
      validate: {
        validator: (tiers) =>
          ADVERTISEMENT_DURATIONS.every((days) =>
            tiers.some((tier) => tier.durationDays === days),
          ),
        message: "Pricing is required for every advertisement duration",
      },
    },

    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
    },

    isMostPopular: {
      type: Boolean,
      default: false,
    },

    countryPricing: {
      type: [countryAdvertisementPricingSchema],
      default: [],
      validate: {
        validator: (entries) => {
          if (!Array.isArray(entries)) return true;
          const countries = entries.map((entry) => normalizeCountryIso(entry.countryIso));
          return new Set(countries).size === countries.length;
        },
        message: "Country pricing must contain only one entry per country",
      },
    },

    isDeleted: {
      type: Boolean,
      default: false,
      select: false,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

advertisementSubscriptionSchema.index(
  { category: 1, isDeleted: 1 },
  { unique: true },
);
advertisementSubscriptionSchema.index({ "countryPricing.countryIso": 1, "countryPricing.status": 1 });

advertisementSubscriptionSchema.pre("validate", function () {
  this.countryPricing = (this.countryPricing || []).map((entry) => {
    const entryObject = entry.toObject?.() || entry;
    const countryIso = normalizeCountryIso(entryObject.countryIso);

    return {
      ...entryObject,
      countryIso,
      countryName: entryObject.countryName || getCountryName(countryIso),
      currency: String(entryObject.currency || getCurrencyForCountry(countryIso))
        .trim()
        .toUpperCase(),
      pricingTiers: entryObject.pricingTiers,
      vatEnabled: Boolean(entryObject.vatEnabled),
      vatPercentage: entryObject.vatEnabled ? Number(entryObject.vatPercentage || 0) : 0,
      taxName: String(entryObject.taxName || "VAT").trim() || "VAT",
      status: entryObject.status || "COMING_SOON",
    };
  });
});

const AdvertisementSubscription = mongoose.model(
  "AdvertisementSubscription",
  advertisementSubscriptionSchema,
);

export default AdvertisementSubscription;
