import mongoose from "mongoose";

const moneyField = {
  type: Number,
  min: 0,
  default: 0,
  set: (value) => Number(Number(value || 0).toFixed(3)),
};

const listingPlanPurchaseSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    listing: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "VehicleListing",
      required: true,
      unique: true,
      index: true,
    },

    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: true,
      index: true,
    },

    category: {
      type: String,
      enum: ["CARS_BIKES", "COMMERCIAL_VEHICLES", "HEAVY_EQUIPMENT"],
      required: true,
      index: true,
    },

    planNameSnapshot: {
      type: String,
      required: true,
      trim: true,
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

    visibilitySnapshot: {
      type: String,
      default: "Standard",
    },

    hasFeaturedListingSnapshot: {
      type: Boolean,
      default: false,
    },

    hasAutomaticListingRefreshSnapshot: {
      type: Boolean,
      default: false,
    },

    hasWhatsappPhoneEnquiriesSnapshot: {
      type: Boolean,
      default: true,
    },

    requiresAdminApprovalSnapshot: {
      type: Boolean,
      default: true,
    },

    basePrice: moneyField,
    vatEnabled: {
      type: Boolean,
      default: false,
    },
    vatPercentage: moneyField,
    taxName: {
      type: String,
      trim: true,
      default: "VAT",
    },
    vatAmount: moneyField,
    finalPrice: moneyField,

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      minlength: 3,
      maxlength: 3,
      default: "BHD",
    },

    isFreePlan: {
      type: Boolean,
      default: false,
      index: true,
    },

    userCountryCodeSnapshot: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    userCountryIsoSnapshot: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
      index: true,
    },

    userPhoneSnapshot: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    userEmailSnapshot: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      index: true,
    },

    paymentMethod: {
      type: String,
      enum: ["CARD", "WALLET", "MIXED"],
      default: "CARD",
    },

    walletAmountUsed: moneyField,
    onlineAmountPaid: moneyField,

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

    paymentReference: {
      type: String,
      trim: true,
      default: "",
    },

    status: {
      type: String,
      enum: ["PAID", "CANCELLED", "REFUNDED"],
      default: "PAID",
      index: true,
    },

    purchasedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

listingPlanPurchaseSchema.index({ user: 1, plan: 1, purchasedAt: -1 });
listingPlanPurchaseSchema.index({
  isFreePlan: 1,
  userCountryIsoSnapshot: 1,
  userCountryCodeSnapshot: 1,
  userPhoneSnapshot: 1,
});
listingPlanPurchaseSchema.index({
  isFreePlan: 1,
  userEmailSnapshot: 1,
});

const ListingPlanPurchase = mongoose.model(
  "ListingPlanPurchase",
  listingPlanPurchaseSchema,
);

export default ListingPlanPurchase;
