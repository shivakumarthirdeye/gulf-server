import mongoose from "mongoose";

export const USER_SUBSCRIPTION_SOURCES = Object.freeze({
  USER_PURCHASE: "USER_PURCHASE",
  DEALER_BUSINESS: "DEALER_BUSINESS",
});

const userSubscriptionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    subscriptionSource: {
      type: String,
      enum: Object.values(USER_SUBSCRIPTION_SOURCES),
      default: USER_SUBSCRIPTION_SOURCES.USER_PURCHASE,
      index: true,
    },

    dealer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Dealer",
      default: null,
      index: true,
    },

    dealerSubscription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DealerSubscription",
      default: null,
    },

    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true,
    },

    category: {
      type: String,
      enum: [
        "CARS_BIKES",
        "COMMERCIAL_VEHICLES",
        "HEAVY_EQUIPMENT",
        "BULK_LISTING",
        "BUSINESS_PAGE",
        "ADVERTISEMENT",
      ],
      required: true,
    },

    isAddOn: {
      type: Boolean,
      default: false,
    },

    promotionTypeSnapshot: {
      type: String,
      enum: ["NONE", "FEATURED_LISTING", "BUMP_TO_TOP", "HOMEPAGE_FEATURED"],
      default: "NONE",
    },

    // Snapshot of the plan's details at time of purchase.
    // Prevents admin edits to the live plan from silently
    // changing what a user already paid for.
    planNameSnapshot: {
      type: String,
      required: true,
    },

    listingDurationSnapshot: {
      type: String,
      default: null,
    },

    maxPhotosSnapshot: {
      type: Number,
      default: null,
    },

    maxVideosSnapshot: {
      type: Number,
      default: null,
    },

    activeListingCountSnapshot: {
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

    featuresSnapshot: {
      type: [String],
      default: [],
    },

    pricePaid: {
      type: Number,
      required: true,
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      minlength: 3,
      maxlength: 3,
      default: "BHD",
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

    walletTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WalletTransaction",
      default: null,
    },

    paymentIntent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentIntent",
      default: null,
      index: true,
    },

    // How many listings/slots have been consumed from this
    // specific purchased plan so far.
    listingsUsed: {
      type: Number,
      default: 0,
    },

    validityDaysSnapshot: {
      type: Number,
      default: null,
    },

    activatedAt: {
      type: Date,
      default: null,
    },

    expiresAt: {
      type: Date,
      default: null,
    },

    firstApprovedListing: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "VehicleListing",
      default: null,
    },

    status: {
      type: String,
      enum: ["PENDING_ACTIVATION", "ACTIVE", "EXHAUSTED", "CANCELLED"],
      default: "ACTIVE",
    },

    paymentReference: {
      type: String,
      default: null,
    },

    translations: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    purchasedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

// FIFO lookup: oldest active, non-exhausted plan for a category first.
userSubscriptionSchema.index({ user: 1, category: 1, status: 1, subscriptionSource: 1, purchasedAt: 1 });

const UserSubscription = mongoose.model(
  "UserSubscription",
  userSubscriptionSchema
);

export default UserSubscription;
