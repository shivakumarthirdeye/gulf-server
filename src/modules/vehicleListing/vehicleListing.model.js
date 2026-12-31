import mongoose from "mongoose";
import { isDeepStrictEqual } from "node:util";

const { Schema, model } = mongoose;

export const LISTING_SOURCES = Object.freeze({
  USER_INDIVIDUAL: "USER_INDIVIDUAL",
  USER_BULK: "USER_BULK",
  DEALER_BUSINESS: "DEALER_BUSINESS",
  ADMIN: "ADMIN",
});

const imageVariantSchema = new Schema(
  {
    width: { type: Number, min: 1, max: 8192, required: true },
    url: { type: String, required: true },
    key: { type: String, required: true },
  },
  { _id: false },
);

const imageSchema = new Schema(
  {
    url: { type: String, default: null },
    key: { type: String, default: null },
    variants: { type: [imageVariantSchema], default: [] },
  },
  { _id: false },
);

const vehicleInfoSchema = new Schema(
  {
    title: { type: String, trim: true, default: null },
    brand: { type: Schema.Types.ObjectId, ref: "Brand", default: null },
    brandOther: { type: String, trim: true, default: null },
    catalogModel: {
      type: Schema.Types.ObjectId,
      ref: "CatalogModel",
      default: null,
    },
    catalogModelOther: { type: String, trim: true, default: null },
    variantTrim: { type: String, trim: true, default: null },
    variantIsOther: { type: Boolean, default: false },
    manufacturingYear: { type: Number, default: null },
    bodyType: { type: String, trim: true, default: null },
    fuelType: { type: String, trim: true, default: null },
    transmission: { type: String, trim: true, default: null },
    engineCapacity: { type: String, trim: true, default: null },
    mileage: { type: Number, default: null },
    exteriorColor: { type: String, trim: true, default: null },
    interiorColor: { type: String, trim: true, default: null },
    vinNumber: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
      set: (value) => typeof value === "string" && value.trim() === "" ? null : value,
    },
    status: {
      type: String,
      enum: ["draft", "pending", "active", "rejected"],
      default: "draft",
    },
    seatUpholstery: { type: String, trim: true, default: null },
    registrationExpiry: { type: Date, default: null },
    registrationCountry: { type: String, trim: true, default: null },
    description: { type: String, trim: true, default: null },
    images360: { type: [imageSchema], default: [] },
    companyName: { type: String, trim: true, default: null },
    sellerName: { type: String, trim: true, default: null },
    hasLoanOption: { type: Boolean, default: false },
    googleMapLink: { type: String, trim: true, default: null },
    mobileNumber: { type: String, trim: true, default: null },
    whatsappNumber: { type: String, trim: true, default: null },
    whatsappAvailable: { type: Boolean, default: false },
    contactEmail: { type: String, trim: true, lowercase: true, default: null },
    mileageMetric: {
      type: String,
      enum: ["KM", "ENGINE_HOURS", "Engine Hours", "", null],
      default: "KM",
    },
    // Special Number — plate-specific fields
    plateNumber: { type: String, trim: true, default: null },
    plateType: { type: String, trim: true, default: null },
    plateCategory: { type: String, trim: true, default: null },
    platePrefix: { type: String, trim: true, default: null },
    numberPattern: { type: String, trim: true, default: null },
    numberOfDigits: { type: String, trim: true, default: null },
  },
  {
    _id: false,
    // Allows category-specific fields (e.g. payloadCapacity for
    // Commercial, bucketCapacity for Heavy Equipment, bikeCategory
    // for Motorcycles) to be saved even though they aren't declared
    // above. Explicitly declared fields still get type casting;
    // anything extra is stored as-is.
    strict: false,
  },
);

const specsSchema = new Schema(
  {
    driveType: { type: String, trim: true, default: null },
    engineType: { type: String, trim: true, default: null },
    horsepower: { type: Number, default: null },
    numberOfCylinders: { type: String, trim: true, default: null },
    doors: { type: String, trim: true, default: null },
    seats: { type: String, trim: true, default: null },
    steeringSide: {
      type: String,
      enum: ["LEFT", "RIGHT", "Left", "Right", "", null],
      default: null,
    },
    vehicleClass: { type: String, trim: true, default: null },
    registrationNumber: { type: String, trim: true, default: null },
    previousOwners: { type: String, trim: true, default: null },
    serviceHistory: { type: String, trim: true, default: null },
    accidentHistory: { type: String, trim: true, default: null },
    warranty: { type: String, trim: true, default: null },
    numberOfKeys: { type: String, trim: true, default: null },
    isGccSpecs: { type: Boolean, default: false },
    isImported: { type: Boolean, default: false },
    originalPaintCondition: { type: String, trim: true, default: null },

    driveConfiguration: { type: String, trim: true, default: null },
    enginePower: { type: String, trim: true, default: null },
    torque: { type: String, trim: true, default: null },
    emissionStandard: { type: String, trim: true, default: null },
    payloadCapacity: { type: String, trim: true, default: null },
    grossVehicleWeight: { type: String, trim: true, default: null },
    fuelTankCapacity: { type: String, trim: true, default: null },
    seatingCapacity: { type: String, trim: true, default: null },
    insuranceValid: { type: Boolean, default: null },
    engineCapacity: { type: String, trim: true, default: null },
    enginePowerHp: { type: String, trim: true, default: null },
    fuelType: { type: String, trim: true, default: null },
    transmission: { type: String, trim: true, default: null },
    sampleEquipment: { type: String, trim: true, default: null },
    bucketCapacity: { type: String, trim: true, default: null },
    liftCapacity: { type: String, trim: true, default: null },
    boomLength: { type: String, trim: true, default: null },
    maxDiggingDepth: { type: String, trim: true, default: null },
    maxReach: { type: String, trim: true, default: null },
    topSpeed: { type: String, trim: true, default: null },
    coolingSystem: { type: String, trim: true, default: null },
    weight: { type: Number, default: null },
    registrationCountry: { type: String, trim: true, default: null },
    numberOfOwners: { type: String, trim: true, default: null },
    torque: { type: String, trim: true, default: null },
    seatHeight: { type: String, trim: true, default: null },
    maxLiftingHeight: { type: String, trim: true, default: null },
    hasWarrantyAvailable: { type: Boolean, default: null },
  },
  {
    _id: false,
    strict: false,
  },
);

const featuresSchema = new Schema(
  {
    features: { type: [String], default: [] },
    comfort: { type: [String], default: [] },
    safety: { type: [String], default: [] },
    exterior: { type: [String], default: [] },
    performance: { type: [String], default: [] },
    interior: { type: [String], default: [] },
    kitchen: { type: [String], default: [] },
    bathroom: { type: [String], default: [] },
    plateBenefits: { type: [String], default: [] },
    registrationFeatures: { type: [String], default: [] },
  },
  { _id: false, strict: false },
);

const mediaSchema = new Schema(
  {
    featuredImage: { type: imageSchema, default: null },
    images: { type: [imageSchema], default: [] },
    secondaryImages: { type: [imageSchema], default: [] },
    video: { type: imageSchema, default: null },
    brochure: { type: imageSchema, default: null },
  },
  { _id: false },
);

const locationSchema = new Schema(
  {
    country: { type: String, trim: true, default: null },
    governorate: { type: String, trim: true, default: null },
    city: { type: String, trim: true, default: null },
    area: { type: String, trim: true, default: null },
    mapsLink: { type: String, trim: true, default: null },
    latitude: { type: Number, min: -90, max: 90, default: null },
    longitude: { type: Number, min: -180, max: 180, default: null },
    showPhoneNumber: { type: Boolean, default: true },
    showWhatsappNumber: { type: Boolean, default: true },
  },
  { _id: false },
);

const pricingSchema = new Schema(
  {
    price: { type: Number, default: null },
    rentalPrices: {
      daily: { type: Number, default: null },
      weekly: { type: Number, default: null },
      monthly: { type: Number, default: null },
    },
    currency: { type: String, trim: true, uppercase: true, default: null },
    isNegotiable: { type: Boolean, default: false },
  },
  { _id: false },
);

// Copied from the plan at the moment it's selected in Step 3.
// This is the enforcement anchor — every later step validates
// against THIS snapshot, never a live subscription lookup.
const planLimitsSnapshotSchema = new Schema(
  {
    planId: {
      type: Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      default: null,
    },
    planNameSnapshot: { type: String, default: null },
    listingDurationSnapshot: { type: String, default: null },
    maxPhotosSnapshot: { type: Number, default: null },
    maxVideosSnapshot: { type: Number, default: null },
    priceSnapshot: { type: Number, default: null },
    currencySnapshot: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
    },
    basePriceSnapshot: { type: Number, default: null },
    vatEnabledSnapshot: { type: Boolean, default: false },
    vatPercentageSnapshot: { type: Number, default: 0 },
    taxNameSnapshot: { type: String, trim: true, default: "VAT" },
    vatAmountSnapshot: { type: Number, default: 0 },
    finalPriceSnapshot: { type: Number, default: null },
    hasFeaturedListingSnapshot: { type: Boolean, default: false },
    promotionTypeSnapshot: {
      type: String,
      enum: ["NONE", "FEATURED_LISTING", "BUMP_TO_TOP", "HOMEPAGE_FEATURED"],
      default: "NONE",
    },
  },
  { _id: false },
);

const addOnSchema = new Schema(
  {
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: "UserSubscription",
      default: null,
    },
    planId: {
      type: Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      default: null,
    },
    planNameSnapshot: { type: String, required: true },
    priceSnapshot: { type: Number, required: true },
    currencySnapshot: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
    },
    basePriceSnapshot: { type: Number, default: null },
    vatEnabledSnapshot: { type: Boolean, default: false },
    vatPercentageSnapshot: { type: Number, default: 0 },
    taxNameSnapshot: { type: String, trim: true, default: "VAT" },
    vatAmountSnapshot: { type: Number, default: 0 },
    finalPriceSnapshot: { type: Number, default: null },
    promotionTypeSnapshot: {
      type: String,
      enum: ["NONE", "FEATURED_LISTING", "BUMP_TO_TOP", "HOMEPAGE_FEATURED"],
      default: "NONE",
    },
  },
  { _id: false },
);

const rejectionHistorySchema = new Schema(
  {
    category: {
      type: String,
      enum: [
        "INCORRECT_INFORMATION",
        "DUPLICATE_LISTING",
        "POLICY_VIOLATION",
        "INCOMPLETE_DETAILS",
        "INVALID_IMAGES",
        "SPAM",
        "OTHER",
      ],
      default: null,
    },
    reason: { type: String, trim: true, default: "" },
    rejectedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    rejectedAt: { type: Date, default: Date.now },
    refundedAmount: {
      type: Number,
      min: 0,
      default: 0,
      set: (value) => Number(Number(value || 0).toFixed(3)),
    },
  },
  { _id: false },
);

const promotionDetailSchema = new Schema(
  {
    isActive: { type: Boolean, default: false },
    source: { type: String, enum: ["", "PLAN", "ADD_ON"], default: "" },
    planId: {
      type: Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      default: null,
    },
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: "UserSubscription",
      default: null,
    },
    activatedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  { _id: false },
);

const promotionsSchema = new Schema(
  {
    isFeatured: { type: Boolean, default: false },
    isBumpedToTop: { type: Boolean, default: false },
    featured: { type: promotionDetailSchema, default: () => ({}) },
    bumpToTop: { type: promotionDetailSchema, default: () => ({}) },
  },
  { _id: false },
);

const viewLogSchema = new Schema({
  listingId: {
    type: Schema.Types.ObjectId,
    ref: "VehicleListing",
    required: true,
  },
  dealerId: { type: Schema.Types.ObjectId, ref: "Dealer", default: null },
  userId: { type: Schema.Types.ObjectId, ref: "User", default: null },
  visitorKey: { type: String, trim: true, default: "" },
  counted: { type: Boolean, default: true },
  viewedAt: { type: Date, default: Date.now },
});
viewLogSchema.index({ dealerId: 1, viewedAt: 1 });
viewLogSchema.index({ userId: 1, viewedAt: -1 });
viewLogSchema.index({ listingId: 1, userId: 1, viewedAt: -1 });
viewLogSchema.index({ listingId: 1, visitorKey: 1, viewedAt: -1 });

const vehicleListingSchema = new Schema(
  {
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: function () {
        return !this.createdByAdmin;
      },
      default: null,
    },
    createdByAdmin: {
      type: Boolean,
      default: false,
    },

    createdByAdminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    filledByAdmin: {
      isFilled: { type: Boolean, default: false },
      admin: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Admin",
        default: null,
      },
      filledAt: { type: Date, default: null },
    },

    isBulkListing: {
      type: Boolean,
      default: false,
    },
    // Private, explicitly saved incomplete form inputs. Never used as public
    // listing data or as a replacement for publication validation.
    savedDraftInputs: {
      type: Schema.Types.Mixed,
      default: undefined,
      select: false,
    },

    listingSource: {
      type: String,
      enum: Object.values(LISTING_SOURCES),
      default: LISTING_SOURCES.USER_INDIVIDUAL,
      index: true,
    },

    dealer: {
      type: Schema.Types.ObjectId,
      ref: "Dealer",
      default: null,
      index: true,
    },

    dealerSubscriptionUsed: {
      type: Schema.Types.ObjectId,
      ref: "DealerSubscription",
      default: null,
    },

    listingId: { type: String, unique: true, required: true },

    status: {
      type: String,
      enum: ["DRAFT", "PENDING_REVIEW", "PUBLISHED", "REJECTED", "EXPIRED"],
      default: "DRAFT",
    },
    isActive: {
      type: Boolean,
      default: true,
    },

    isSold: {
      type: Boolean,
      default: false,
    },

    soldAt: {
      type: Date,
      default: null,
    },

    isBlocked: {
      type: Boolean,
      default: false,
    },

    blockedAt: {
      type: Date,
      default: null,
    },

    blockedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    blockReason: {
      type: String,
      trim: true,
      default: null,
    },

    currentStep: { type: Number, default: 1, min: 1, max: 11 },
    draftRequestKey: {
      type: String,
      trim: true,
      default: "",
    },

    // Step 1
    category: { type: Schema.Types.ObjectId, ref: "Category", default: null },

    // Step 2
    listingType: {
      type: String,
      enum: ["SALE", "RENT", "AUCTION"],
      default: null,
    },
    condition: {
      type: String,
      enum: ["NEW", "USED", "CERTIFIED"],
      default: null,
    },

    // Step 3
    subscriptionUsed: {
      type: Schema.Types.ObjectId,
      ref: "UserSubscription",
      default: null,
    },
    listingPlanPurchase: {
      type: Schema.Types.ObjectId,
      ref: "ListingPlanPurchase",
      default: null,
    },
    planLimitsSnapshot: { type: planLimitsSnapshotSchema, default: null },
    addOns: { type: [addOnSchema], default: [] },

    bumpToTop: {
      isActive: { type: Boolean, default: false },
      subscriptionId: {
        type: Schema.Types.ObjectId,
        ref: "UserSubscription",
        default: null,
      },
      activatedAt: { type: Date, default: null },
    },
    promotions: { type: promotionsSchema, default: () => ({}) },

    // Step 4
    vehicleInfo: { type: vehicleInfoSchema, default: () => ({}) },

    // Step 5
    specs: { type: specsSchema, default: () => ({}) },

    // Step 6
    features: { type: featuresSchema, default: () => ({}) },

    // Step 7
    media: { type: mediaSchema, default: () => ({}) },

    // Step 8
    location: { type: locationSchema, default: () => ({}) },

    // Step 9
    pricing: { type: pricingSchema, default: () => ({}) },
    viewCount: {
      type: Number,
      default: 0,
    },

    // Step 10/11
    submittedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    contentModifiedAt: { type: Date },
    expiresAt: { type: Date, default: null },
    rejectionReason: { type: String, default: null },
    rejectionReasonCategory: {
      type: String,
      enum: [
        "INCORRECT_INFORMATION",
        "DUPLICATE_LISTING",
        "POLICY_VIOLATION",
        "INCOMPLETE_DETAILS",
        "INVALID_IMAGES",
        "SPAM",
        "OTHER",
      ],
      default: null,
    },
    rejectionHistory: { type: [rejectionHistorySchema], default: [] },
    resubmissionPaymentRequired: { type: Boolean, default: false },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    reviewedAt: {
      type: Date,
      default: null,
    },

    isDeleted: { type: Boolean, default: false, select: false },

    translations: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  },
);

const listingContentPaths = [
  "category", "listingType", "condition", "vehicleInfo", "specs", "features",
  "media", "location", "pricing",
];

const snapshotListingContent = (listing) => {
  const content = Object.fromEntries(listingContentPaths.map((path) => {
    const value = listing.get(path);
    return [path, value?.toObject ? value.toObject({ depopulate: true }) : value];
  }));
  if (listing.populated("category")) content.category = listing.populated("category");
  if (content.vehicleInfo) {
    const { mobileNumber, whatsappNumber, contactEmail, whatsappAvailable, status, ...vehicleInfo } = content.vehicleInfo;
    vehicleInfo.images360 = vehicleInfo.images360?.map(({ url, key }) => ({ url, key }));
    content.vehicleInfo = vehicleInfo;
  }
  if (content.media) {
    const stripImageVariants = (image) => {
      if (!image) return image;
      const { variants, ...sourceImage } = image;
      return sourceImage;
    };
    content.media = {
      ...content.media,
      featuredImage: stripImageVariants(content.media.featuredImage),
      images: content.media.images?.map(stripImageVariants),
      secondaryImages: content.media.secondaryImages?.map(stripImageVariants),
    };
  }
  if (content.location) {
    const { showPhoneNumber, showWhatsappNumber, ...location } = content.location;
    content.location = location;
  }
  return content;
};

vehicleListingSchema.post("init", function (listing) {
  listing.$locals.savedListingContent = snapshotListingContent(listing);
});

vehicleListingSchema.pre("save", function () {
  const vinNumber = this.vehicleInfo?.vinNumber;
  if (typeof vinNumber === "string" && vinNumber.trim() === "") {
    this.vehicleInfo.vinNumber = null;
  }

  if (!this.isNew && !this.isModified(listingContentPaths)) return;

  // Wizard saves can replace a whole section even when its persisted values match.
  if (!isDeepStrictEqual(snapshotListingContent(this), this.$locals.savedListingContent)) {
    this.contentModifiedAt = new Date();
  }
});

vehicleListingSchema.post("save", function (listing) {
  listing.$locals.savedListingContent = snapshotListingContent(listing);
});

vehicleListingSchema.index({ owner: 1, status: 1 });
vehicleListingSchema.index({ owner: 1, listingSource: 1, status: 1 });
vehicleListingSchema.index(
  { draftRequestKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      draftRequestKey: { $gt: "" },
      isDeleted: false,
    },
  },
);
vehicleListingSchema.index({
  "location.country": 1,
  status: 1,
  isDeleted: 1,
  createdAt: -1,
});
vehicleListingSchema.index({
  status: 1,
  isActive: 1,
  isBlocked: 1,
  isDeleted: 1,
  category: 1,
  publishedAt: -1,
});
vehicleListingSchema.index({ "vehicleInfo.brand": 1, category: 1, status: 1 });
vehicleListingSchema.index({ "pricing.price": 1, status: 1 });
vehicleListingSchema.index({ "vehicleInfo.manufacturingYear": 1, status: 1 });
vehicleListingSchema.index({ "vehicleInfo.mileage": 1, status: 1 });
vehicleListingSchema.index(
  { "vehicleInfo.vinNumber": 1 },
  {
    unique: true,
    partialFilterExpression: {
      "vehicleInfo.vinNumber": { $type: "string" },
      status: { $ne: "DRAFT" },
    },
  },
);

export const ViewLog = model("ViewLog", viewLogSchema);

const VehicleListing = model("VehicleListing", vehicleListingSchema);

export default VehicleListing;
