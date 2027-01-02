import mongoose from "mongoose";

const hoursDaySchema = new mongoose.Schema(
  {
    open: {
      type: Boolean,
      default: false,
    },
    open24Hours: {
      type: Boolean,
      default: false,
    },
    opens: {
      type: String,
      default: "",
    },
    closes: {
      type: String,
      default: "",
    },
  },
  {
    _id: false,
  }
);

const mediaAssetSchema = new mongoose.Schema(
  {
    url: { type: String, default: "" },
    key: { type: String, default: "" },
    fileName: { type: String, default: "" },
  },
  { _id: false }
);

// One office per country a dealer operates in (e.g. AutoMax UAE and KSA).
// Customers who pick a country see that country's office on the dealer page.
const dealerOfficeSchema = new mongoose.Schema(
  {
    country: { type: String, trim: true, required: true },
    city: { type: String, trim: true, default: "" },
    address: { type: String, trim: true, default: "" },
    mapsLink: { type: String, trim: true, default: "" },
    phone: { type: String, trim: true, default: "" },
    whatsapp: { type: String, trim: true, default: "" },
    email: { type: String, trim: true, default: "" },
  },
  { _id: true }
);

const dealerSchema = new mongoose.Schema(
  {
    // Logged in User
    user: {
      type: mongoose.Schema.Types.ObjectId,
  ref: "User",
  default: null,
  index: true,
  required: function () {
    return !this.isDeleted;
  },
    },

    profileVisitCount: {
      type: Number,
      default: 0,
      select: false,
    },
    recentProfileVisitors: {
      type: [{ _id: false, key: String, viewedAt: Date }],
      default: undefined,
      select: false,
    },

    // Dealer onboarding status
    status: {
      type: String,
      enum: [
        "DRAFT",
        "PENDING_VERIFICATION",
        "APPROVED",
        "REJECTED",
        "BLOCKED",
        "INCOMPLETE",
         "DELETED"
      ],
      default: "DRAFT",
      index: true,
    },
    appId: {
      type: String,
      unique: true,
      sparse: true,
      index: true,
    },

    deletedUserRef: {
  type: String,   // ObjectId ko String me rakho, taaki populate/lookup na ho
  default: "",
},

    // Current wizard step
    currentStep: {
      type: Number,
      default: 1,
      min: 1,
      max: 9,
    },
    submittedAt: {
      type: Date,
      default: null,
    },

    /*
    |--------------------------------------------------------------------------
    | Step 1 - Business
    |--------------------------------------------------------------------------
    */

    business: {
      name: {
        type: String,
        default: "",
      },
      businessSubscriptionRef: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "UserSubscription",
        default: null,
      },

      category: {
        type: String,
        default: "",
      },

      vehicleCategories: {
        type: [String],
        default: [],
      },

      vehicleBrands: {
        type: [String],
        default: [],
      },

      businessType: {
        type: String,
        default: "",
      },

      description: {
        type: String,
        default: "",
        maxlength: 500,
      },

      establishedYear: {
        type: Number,
        min: 1900,
        max: 9999,
        default: null,
      },

      email: {
        type: String,
        default: "",
      },

      phone: {
        type: String,
        default: "",
      },

      phone2: {
        type: String,
        default: "",
      },

      phone3: {
        type: String,
        default: "",
      },

      whatsapp: {
        type: String,
        default: "",
      },

      website: {
        type: String,
        default: "",
      },

      instagram: {
        type: String,
        default: "",
      },

      twitter: {
        type: String,
        default: "",
      },

      facebook: {
        type: String,
        default: "",
      },

      tradeLicenseUrl: {
        type: String,
        default: "",
      },
    },

    /*
    |--------------------------------------------------------------------------
    | Step 2 - Branding
    |--------------------------------------------------------------------------
    */

    branding: {
      logoUrl: {
        type: String,
        default: "",
      },

      logoKey: {
        type: String,
        default: "",
      },

      coverBannerUrl: {
        type: String,
        default: "",
      },

      coverBannerKey: {
        type: String,
        default: "",
      },
      showroomGallery: {
        type: [mediaAssetSchema],
        default: [],
      },
      showroomTourVideo: {
        type: mediaAssetSchema,
        default: null,
      },
    },

    /*
    |--------------------------------------------------------------------------
    | Documents
    |--------------------------------------------------------------------------
    */

    documents: [
      {
        name: {
          type: String,
          required: true,
        },

        url: {
          type: String,
          required: true,
        },

        key: {
          type: String,
          default: "",
        },

        type: {
          type: String,
          enum: ["TRADE_LICENSE_CERTIFICATE"],
          default: "TRADE_LICENSE_CERTIFICATE",
        },

        status: {
          type: String,
          enum: ["PENDING", "VERIFIED", "REJECTED"],
          default: "PENDING",
        },

        uploadedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],

    /*
    |--------------------------------------------------------------------------
    | Step 3 - Location
    |--------------------------------------------------------------------------
    */

    location: {
      address: {
        type: String,
        default: "",
      },

      country: {
        type: String,
        default: "",
      },

      state: {
        type: String,
        default: "",
      },

      city: {
        type: String,
        default: "",
      },

      mapsLink: {
        type: String,
        default: "",
      },

      lat: {
        type: Number,
        default: null,
      },

      lng: {
        type: Number,
        default: null,
      },
    },

    offices: {
      type: [dealerOfficeSchema],
      default: [],
    },

    /*
    |--------------------------------------------------------------------------
    | Step 4 - Business Hours
    |--------------------------------------------------------------------------
    */

    hours: {
      mon: {
        type: hoursDaySchema,
        default: () => ({}),
      },

      tue: {
        type: hoursDaySchema,
        default: () => ({}),
      },

      wed: {
        type: hoursDaySchema,
        default: () => ({}),
      },

      thu: {
        type: hoursDaySchema,
        default: () => ({}),
      },

      fri: {
        type: hoursDaySchema,
        default: () => ({}),
      },

      sat: {
        type: hoursDaySchema,
        default: () => ({}),
      },

      sun: {
        type: hoursDaySchema,
        default: () => ({}),
      },
    },

    /*
    |--------------------------------------------------------------------------
    | Step 6 - Draft Plan Selection
    |--------------------------------------------------------------------------
    */

    plan: {
      planId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "SubscriptionPlan",
        default: null,
      },

      durationDays: {
        type: Number,
        default: null,
      },
    },

    /*
    |--------------------------------------------------------------------------
    | Step 8 - Draft Payment
    |--------------------------------------------------------------------------
    */

    payment: {
      paymentMethod: {
        type: String,
        default: "",
      },

      status: {
        type: String,
        enum: [
          "PENDING",
          "PAID",
          "FAILED",
        ],
        default: "PENDING",
      },

      paymentIntent: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "PaymentIntent",
        default: null,
      },

      paymentReference: {
        type: String,
        trim: true,
        default: "",
      },
    },

    /*
    |--------------------------------------------------------------------------
    | Final Selected Subscription
    |--------------------------------------------------------------------------
    */

    selectedPlan: {
      plan: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "SubscriptionPlan",
        default: null,
      },

      planNameSnapshot: {
        type: String,
        default: "",
      },

      durationDays: {
        type: Number,
        default: null,
      },

      amount: {
        type: Number,
        default: null,
      },

      themeColor: {
        type: String,
        trim: true,
        default: "",
      },
    },

    selectedAddOns: [
      {
        plan: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "SubscriptionPlan",
          required: true,
        },
        planNameSnapshot: {
          type: String,
          required: true,
          trim: true,
        },
        amount: {
          type: Number,
          min: 0,
          default: 0,
        },
        durationDays: {
          type: Number,
          default: null,
        },
        promotionType: {
          type: String,
          default: "NONE",
        },
      },
    ],

    pendingRenewal: {
      isRenewal: {
        type: Boolean,
        default: false,
      },
      previousSubscription: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "DealerSubscription",
        default: null,
      },
      selectedListingIds: {
        type: [mongoose.Schema.Types.ObjectId],
        ref: "VehicleListing",
        default: [],
      },
      selectedAdvertisementIdsByType: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
      },
    },

    /*
    |--------------------------------------------------------------------------
    | Active Subscription
    |--------------------------------------------------------------------------
    */

    subscription: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DealerSubscription",
      default: null,
    },

    rating: {
      average: {
        type: Number,
        default: 0,
        min: 0,
        max: 5,
      },
      count: {
        type: Number,
        default: 0,
        min: 0,
      },
    },

    /*
    |--------------------------------------------------------------------------
    | Add-on Subscriptions
    |--------------------------------------------------------------------------
    */

    addOnSubscriptions: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "DealerSubscription",
      },
    ],

    /*
    |--------------------------------------------------------------------------
    | Admin Review
    |--------------------------------------------------------------------------
    */

    adminReview: {
      reviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Admin",
        default: null,
      },
      reviewedAt: {
        type: Date,
        default: null,
      },
      reason: {
        type: String,
        default: "",
      },
      note: {
        type: String,
        default: "",
      },
    },

    pendingProfileChanges: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },

    /*
    |--------------------------------------------------------------------------
    | Publish Status
    |--------------------------------------------------------------------------
    */

    isPublished: {
      type: Boolean,
      default: false,
    },

    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },

    deletion: {
      deletedAt: {
        type: Date,
        default: null,
      },
      reason: {
        type: String,
        default: "",
      },
      snapshot: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
      },
      cleanupSummary: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
      },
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

dealerSchema.index(
  { user: 1 },
  {
    name: "unique_active_dealer_user",
    unique: true,
    partialFilterExpression: { isDeleted: false },
  }
);
dealerSchema.index({ user: 1, status: 1 });
dealerSchema.index({ "location.country": 1, status: 1, createdAt: -1 });
dealerSchema.index({ "offices.country": 1, status: 1 });

const Dealer = mongoose.model("Dealer", dealerSchema);

export default Dealer;
