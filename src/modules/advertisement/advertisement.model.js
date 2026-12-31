import mongoose from "mongoose";

import {
  ADVERTISEMENT_CATEGORIES,
  ADVERTISEMENT_DURATIONS,
} from "../advertisementSubscription/advertisementSubscription.constants.js";
import {
  ADVERTISEMENT_BUNDLE_CODES,
} from "../advertisementPromotion/advertisementPromotion.defaults.js";

export const ADVERTISEMENT_SOURCES = Object.freeze({
  USER_INDIVIDUAL: "USER_INDIVIDUAL",
  DEALER_DASHBOARD: "DEALER_DASHBOARD",
  ADMIN: "ADMIN",
});

const imageSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      trim: true,
      required: true,
    },

    key: {
      type: String,
      trim: true,
      required: true,
    },
  },
  { _id: false },
);

const advertisementDetailsSchema = new mongoose.Schema(
  {
    businessName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },

    businessCategoryCode: {
      type: String,
      trim: true,
      default: "",
    },

    businessCategoryLabelSnapshot: {
      type: String,
      trim: true,
      default: "",
    },

    countryIso: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },

    countryNameSnapshot: {
      type: String,
      trim: true,
      default: "",
    },

    callPhone: {
      type: String,
      trim: true,
      default: "",
    },

    whatsappPhone: {
      type: String,
      trim: true,
      default: "",
    },

    tagline: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "",
    },

    phones: {
      type: [String],
      default: [],
    },

    website: {
      type: String,
      trim: true,
      default: "",
    },

    email: {
      type: String,
      trim: true,
      default: "",
    },
  },
  { _id: false },
);

const reviewHistorySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      enum: ["APPROVED", "REJECTED"],
      required: true,
    },

    reason: {
      type: String,
      trim: true,
      default: "",
    },

    remark: {
      type: String,
      trim: true,
      default: "",
    },

    reviewedAt: {
      type: Date,
      default: Date.now,
    },

    reviewedByAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
  },
  { _id: false },
);

const advertisementSchema = new mongoose.Schema(
  {
    advertisementId: {
      type: String,
      unique: true,
      sparse: true,
      immutable: true,
      uppercase: true,
      trim: true,
    },

    name: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },

    category: {
      type: String,
      enum: ADVERTISEMENT_CATEGORIES,
      default: null,
    },

    redirectTo: {
      type: String,
      trim: true,
      default: "",
    },

    durationDays: {
      type: Number,
      enum: ADVERTISEMENT_DURATIONS,
      default: null,
    },

    packageType: {
      type: String,
      enum: ["INDIVIDUAL", "BUNDLE"],
      default: "INDIVIDUAL",
    },

    bundleCode: {
      type: String,
      enum: [...ADVERTISEMENT_BUNDLE_CODES, ""],
      trim: true,
      default: "",
    },

    bundleNameSnapshot: {
      type: String,
      trim: true,
      default: "",
    },

    bundleItemsSnapshot: {
      type: [
        {
          category: {
            type: String,
            enum: ADVERTISEMENT_CATEGORIES,
            required: true,
          },
          categoryLabel: {
            type: String,
            trim: true,
            default: "",
          },
          quantity: {
            type: Number,
            min: 1,
            required: true,
          },
          unitPrice: {
            type: Number,
            min: 0,
            default: 0,
          },
          lineTotal: {
            type: Number,
            min: 0,
            default: 0,
          },
        },
      ],
      default: [],
    },

    bundleSlotDrafts: {
      type: [
        {
          slotIndex: {
            type: Number,
            min: 1,
            required: true,
          },
          category: {
            type: String,
            enum: ADVERTISEMENT_CATEGORIES,
            required: true,
          },
          name: {
            type: String,
            trim: true,
            maxlength: 120,
            default: "",
          },
          redirectTo: {
            type: String,
            trim: true,
            default: "",
          },
          details: {
            type: advertisementDetailsSchema,
            default: () => ({}),
          },
          creatives: {
            desktop: { type: imageSchema, default: null },
            tablet: { type: imageSchema, default: null },
            mobile: { type: imageSchema, default: null },
          },
          isComplete: {
            type: Boolean,
            default: false,
          },
        },
      ],
      default: [],
    },

    bundleParentAdvertisement: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Advertisement",
      default: null,
      index: true,
    },

    bundleSlotIndex: {
      type: Number,
      min: 0,
      default: 0,
    },

    bundleSlotTotal: {
      type: Number,
      min: 0,
      default: 0,
    },

    bundleSlotLabel: {
      type: String,
      trim: true,
      default: "",
    },

    paidDurationDaysSnapshot: {
      type: Number,
      min: 0,
      default: 0,
    },

    freeAdditionalDaysSnapshot: {
      type: Number,
      min: 0,
      default: 0,
    },

    originalPriceSnapshot: {
      type: Number,
      min: 0,
      default: 0,
    },

    savingsSnapshot: {
      type: Number,
      min: 0,
      default: 0,
    },

    launchOfferApplied: {
      type: Boolean,
      default: false,
    },

    price: {
      type: Number,
      min: 0,
      required: true,
    },

    vatRate: {
      type: Number,
      min: 0,
      default: 0.05,
    },

    taxName: {
      type: String,
      trim: true,
      default: "VAT",
    },

    vatAmount: {
      type: Number,
      min: 0,
      default: 0,
    },

    totalAmount: {
      type: Number,
      min: 0,
      default: 0,
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      minlength: 3,
      maxlength: 3,
      default: "BHD",
    },

    creatives: {
      desktop: {
        type: imageSchema,
        default: null,
      },

      tablet: {
        type: imageSchema,
        default: null,
      },

      mobile: {
        type: imageSchema,
        default: null,
      },
    },

    details: {
      type: advertisementDetailsSchema,
      default: () => ({}),
    },

    status: {
      type: String,
      enum: ["DRAFT", "PENDING", "APPROVED", "REJECTED", "ACTIVE", "INACTIVE", "EXPIRED"],
      default: "PENDING",
    },

    paymentStatus: {
      type: String,
      enum: ["PENDING", "PAID", "FAILED"],
      default: "PAID",
    },

    paymentMethod: {
      type: String,
      enum: ["CARD", "WALLET", "MIXED", "BANK_TRANSFER", "ADMIN", "DEALER_PLAN"],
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

    dealerSubscription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DealerSubscription",
      default: null,
      index: true,
    },

    planBenefitType: {
      type: String,
      enum: ["NONE", "HOMEPAGE_BANNER", "LISTING_BANNER", "SMALL_ADS_SPACE"],
      default: "NONE",
    },

    walletTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WalletTransaction",
      default: null,
    },

    paidAt: {
      type: Date,
      default: Date.now,
    },

    currentStep: {
      type: Number,
      min: 1,
      max: 6,
      default: 1,
    },

    reviewedAt: {
      type: Date,
      default: null,
    },

    reviewedByAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    rejectionReason: {
      type: String,
      trim: true,
      default: null,
    },

    rejectionRemark: {
      type: String,
      trim: true,
      default: null,
    },

    reviewHistory: {
      type: [reviewHistorySchema],
      default: [],
    },

    viewCount: {
      type: Number,
      min: 0,
      default: 0,
    },

    clickCount: {
      type: Number,
      min: 0,
      default: 0,
    },

    callClickCount: {
      type: Number,
      min: 0,
      default: 0,
    },

    whatsappClickCount: {
      type: Number,
      min: 0,
      default: 0,
    },

    redirectClickCount: {
      type: Number,
      min: 0,
      default: 0,
    },

    startsAt: {
      type: Date,
      default: null,
    },

    endsAt: {
      type: Date,
      default: null,
    },

    createdByAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    createdByUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    advertisementSource: {
      type: String,
      enum: Object.values(ADVERTISEMENT_SOURCES),
      default: ADVERTISEMENT_SOURCES.USER_INDIVIDUAL,
    },

    filledByAdmin: {
      isFilled: {
        type: Boolean,
        default: false,
      },

      admin: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Admin",
        default: null,
      },

      filledAt: {
        type: Date,
        default: null,
      },
    },

    isDeleted: {
      type: Boolean,
      default: false,
      select: false,
    },

    translations: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

advertisementSchema.index({ category: 1, status: 1, isDeleted: 1 });
advertisementSchema.index({ bundleParentAdvertisement: 1, bundleSlotIndex: 1 });
advertisementSchema.index({ createdAt: -1 });

const Advertisement = mongoose.model("Advertisement", advertisementSchema);

export default Advertisement;
