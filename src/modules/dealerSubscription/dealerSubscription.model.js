// src/modules/dealerSubscription/dealerSubscription.model.js

import mongoose from "mongoose";

const dealerSubscriptionSchema = new mongoose.Schema(
  {
    // Unique subscription ID
    subId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },

    // Dealer owning this subscription
    dealer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Dealer",
      required: true,
      index: true,
    },

    // Selected subscription plan
    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true,
    },

    // Snapshot of the plan name at purchase time
    planNameSnapshot: {
      type: String,
      required: true,
      trim: true,
    },

    // Subscription start date
    startDate: {
      type: Date,
      default: null,
    },

    // Subscription expiry date
    endDate: {
      type: Date,
      default: null,
    },

    // Amount paid
    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      minlength: 3,
      maxlength: 3,
      default: "BHD",
    },

    durationDaysSnapshot: {
      type: Number,
      default: null,
    },

    homepageBannerSnapshot: {
      type: Number,
      default: null,
    },

    listingBannerSnapshot: {
      type: Number,
      default: null,
    },

    smallAdsSpaceSnapshot: {
      type: Number,
      default: null,
    },

    isAddOn: {
      type: Boolean,
      default: false,
      index: true,
    },

    isRenewal: {
      type: Boolean,
      default: false,
      index: true,
    },

    previousSubscription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DealerSubscription",
      default: null,
      index: true,
    },

    renewalSelection: {
      listingIds: {
        type: [mongoose.Schema.Types.ObjectId],
        ref: "VehicleListing",
        default: [],
      },
      advertisementIdsByType: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
      },
    },

    promotionTypeSnapshot: {
      type: String,
      default: "NONE",
      index: true,
    },

    launchOfferEnabledSnapshot: {
      type: Boolean,
      default: false,
    },

    launchOfferLabelSnapshot: {
      type: String,
      trim: true,
      default: "Launch Offer",
    },

    launchOfferFreeMonthsSnapshot: {
      type: Number,
      default: 0,
    },

    launchOfferFirstPurchaseOnlySnapshot: {
      type: Boolean,
      default: true,
    },

    launchOfferApplied: {
      type: Boolean,
      default: false,
    },

    activatedAt: {
      type: Date,
      default: null,
    },

    cycleStartDate: {
      type: Date,
      default: null,
    },

    cycleEndDate: {
      type: Date,
      default: null,
    },

    cycleNumber: {
      type: Number,
      default: 1,
      min: 1,
    },

    totalCycles: {
      type: Number,
      default: 1,
      min: 1,
    },

    lastCycleProcessedAt: {
      type: Date,
      default: null,
    },

    paymentMethod: {
      type: String,
      enum: ["CARD", "WALLET", "MIXED", "ADMIN_GRANT", "OFFLINE", "MANUAL"],
      default: "CARD",
    },

    walletAmountUsed: {
      type: Number,
      min: 0,
      default: 0,
    },

    onlineAmountPaid: {
      type: Number,
      min: 0,
      default: 0,
    },

    paymentReference: {
      type: String,
      trim: true,
      default: "",
    },

    paymentIntent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentIntent",
      default: null,
      index: true,
    },

    // Subscription status
    status: {
      type: String,
      enum: ["PENDING_ACTIVATION", "ACTIVE", "EXPIRED", "CANCELLED"],
      default: "ACTIVE",
      index: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// Helpful indexes
dealerSubscriptionSchema.index({ dealer: 1, status: 1 });
dealerSubscriptionSchema.index({ plan: 1 });

const DealerSubscription = mongoose.model(
  "DealerSubscription",
  dealerSubscriptionSchema
);

export default DealerSubscription;
