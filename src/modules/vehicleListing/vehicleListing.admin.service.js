import mongoose from "mongoose";

import VehicleListing, { LISTING_SOURCES } from "./vehicleListing.model.js";
import ListingReport from "./listingReport.model.js";
import ListingPlanPurchase from "../listingPlanPurchase/listingPlanPurchase.model.js";
import UserSubscription from "../userSubscription/userSubscription.model.js";
import User from "../user/user.model.js";
import Dealer from "../dealer/dealer.model.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import { PaymentIntent } from "../payment/payment.model.js";
import {
  PAYMENT_PROVIDERS,
  PAYMENT_PURPOSES,
  PAYMENT_STATUSES,
} from "../payment/payment.constants.js";
import SubscriptionPlan from "../subscriptionPlan/subscriptionPlan.model.js";
import ApiError from "../../utils/ApiError.js";
import Category from "../catalog/models/category.model.js";
import { creditListingRefundService } from "../wallet/wallet.service.js";
import {
  sendVehicleApprovalEmail,
  sendVehicleRejectionEmail,
} from "../../utils/reviewNotification.email.js";
import {
  notifySafely,
  sendNotificationToUser,
  sendRefundProcessedNotification,
  sendListingReviewNotification,
} from "../notifications/notification.service.js";
import {
  applyLocationCountryMatch,
  getNormalizedAdminCountry,
} from "../../utils/adminCountryFilter.js";
import { assertPlanCountryActiveForUser } from "../subscriptionPlan/subscriptionPlan.countryPricing.js";
import { getDealerSubscriptionCycleEndDate } from "../dealerSubscription/dealerSubscription.utils.js";
import {
  buildStoragePublicUrl,
  getDirectPutUploadUrl,
} from "../../utils/storage.service.js";
import {
  optimizeListingImageBestEffort,
  optimizeListingImagesBestEffort,
} from "./vehicleImageOptimization.service.js";

const COUNTRY_CURRENCY_MAP = {
  Bahrain: "BHD",
  BH: "BHD",
  "+973": "BHD",
  "Saudi Arabia": "SAR",
  SA: "SAR",
  "+966": "SAR",
  "United Arab Emirates": "AED",
  UAE: "AED",
  AE: "AED",
  "+971": "AED",
  Kuwait: "KWD",
  KW: "KWD",
  "+965": "KWD",
  Oman: "OMR",
  OM: "OMR",
  "+968": "OMR",
  Qatar: "QAR",
  QA: "QAR",
  "+974": "QAR",
};

const getCurrencyForListingCountry = (country) =>
  COUNTRY_CURRENCY_MAP[String(country || "").trim()] || "BHD";

const RENTAL_PERIODS = ["daily", "weekly", "monthly"];
const ADMIN_DIRECT_UPLOAD_FOLDER = "vehicle-listings/media/admin-direct";
const ALLOWED_ADMIN_DIRECT_UPLOADS = {
  image: {
    folder: "images",
    types: ["image/jpeg", "image/jpg", "image/png", "image/webp"],
    maxSize: 5 * 1024 * 1024,
    message: "Each image must be 5MB or smaller",
  },
  video: {
    folder: "videos",
    types: ["video/mp4", "video/quicktime", "video/webm"],
    maxSize: 100 * 1024 * 1024,
    message: "Video must be 100MB or smaller",
  },
  brochure: {
    folder: "brochures",
    types: ["application/pdf"],
    maxSize: 20 * 1024 * 1024,
    message: "Brochure must be 20MB or smaller",
  },
};

const normalizePositiveNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

const normalizeRentalPrices = (rentalPrices = {}) =>
  RENTAL_PERIODS.reduce((result, period) => {
    result[period] = normalizePositiveNumber(rentalPrices?.[period]);
    return result;
  }, {});

const getPrimaryRentalPrice = (rentalPrices = {}) =>
  RENTAL_PERIODS.map((period) => normalizePositiveNumber(rentalPrices?.[period])).find(Boolean) ||
  null;

const normalizePricingForListingType = (pricing = {}, listingType, country) => {
  const currency = pricing.currency || getCurrencyForListingCountry(country);

  if (listingType === "RENT") {
    const rentalPrices = normalizeRentalPrices(pricing.rentalPrices);
    const primaryRentalPrice = getPrimaryRentalPrice(rentalPrices);

    if (!primaryRentalPrice) {
      throw ApiError(400, "Please enter at least one rental price");
    }

    return {
      price: primaryRentalPrice,
      rentalPrices,
      currency,
      isNegotiable: Boolean(pricing.isNegotiable),
    };
  }

  const price = normalizePositiveNumber(pricing.price);
  if (!price) {
    throw ApiError(400, "Price is required");
  }

  return {
    price,
    rentalPrices: {},
    currency,
    isNegotiable: Boolean(pricing.isNegotiable),
  };
};

const isBlankValue = (value) =>
  value === undefined || value === null || String(value).trim() === "";

const isElectricFuelValue = (value) =>
  String(value || "").trim().toLowerCase() === "electric";

const OTHER_OPTION_VALUE = "__OTHER__";

const isOtherOptionValue = (value) =>
  String(value || "").trim().toUpperCase() === OTHER_OPTION_VALUE;

const normalizeOtherText = (value) => {
  const text = String(value || "").trim();
  return text || null;
};

const normalizeVehicleInfoOtherFields = (vehicleInfo = {}) => {
  const next = { ...vehicleInfo };
  const brandOther = normalizeOtherText(next.brandOther);
  const modelOther = normalizeOtherText(next.catalogModelOther);

  if (isOtherOptionValue(next.brand) || brandOther) {
    next.brand = null;
    next.brandOther = brandOther;
  } else {
    next.brandOther = null;
  }

  if (isOtherOptionValue(next.catalogModel) || modelOther || next.brandOther) {
    next.catalogModel = null;
    next.catalogModelOther = modelOther;
  } else {
    next.catalogModelOther = null;
  }

  if (isOtherOptionValue(next.variantTrim)) {
    next.variantTrim = null;
  }

  next.variantTrim = normalizeOtherText(next.variantTrim);
  next.variantIsOther = Boolean(next.variantIsOther);

  return next;
};

const formTypeHasEngineCapacityInVehicleInfo = (category) =>
  String(category?.vehicleFormType || "").toUpperCase() === "CAR";

const formTypeHasEngineCapacityInSpecs = (category) =>
  ["MOTORBIKE", "HEAVY_EQUIPMENT", "BUGGY"].includes(
    String(category?.vehicleFormType || "").toUpperCase(),
  );

const formTypeHasNumberOfCylinders = (category) =>
  String(category?.vehicleFormType || "").toUpperCase() === "CAR";

const populateListingRefs = (query) => {
  return query
    .populate("category", "name parentCategory categoryImage vehicleFormType")
    .populate("vehicleInfo.brand", "name brandLogo")
    .populate("vehicleInfo.catalogModel", "name")
    .populate("owner", "fullName email phone countryCode accountType isActive dealerProfile")
    .populate("reviewedBy", "name email")
    .populate("blockedBy", "name email");
};

const escapeRegex = (value = "") => {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const normalizeEmail = (value = "") => String(value || "").trim().toLowerCase();

const normalizePhone = (value = "") =>
  String(value || "").replace(/[^\d+]/g, "").trim();

const normalizePhoneContactWithCountryCode = (countryCode = "", phone = "") => {
  const normalizedPhone = normalizePhone(phone);
  if (!normalizedPhone) return "";
  if (normalizedPhone.startsWith("+")) return normalizedPhone;
  return `${countryCode || ""} ${normalizedPhone}`.trim();
};

const generateListingPaymentPublicId = () =>
  `PAY-${Date.now()}-${new mongoose.Types.ObjectId().toString().slice(-8)}`.toUpperCase();

const getFileExtension = (fileName = "") => {
  const extension = String(fileName).split(".").pop()?.toLowerCase();
  return extension && extension !== fileName.toLowerCase() ? extension : "bin";
};

const normalizeDirectMediaItem = (item) => {
  if (!item?.key) return null;
  if (!String(item.key).startsWith("vehicle-listings/media/")) {
    throw ApiError(400, "Invalid media upload key");
  }

  return {
    key: item.key,
    url: item.url || buildStoragePublicUrl(item.key),
  };
};

const normalizeDirectMediaList = (items = []) =>
  (Array.isArray(items) ? items : []).map(normalizeDirectMediaItem).filter(Boolean);

export const startAdminListingMediaDirectUploadService = async ({
  mediaType,
  fileName,
  contentType,
  fileSize,
}) => {
  const config = ALLOWED_ADMIN_DIRECT_UPLOADS[mediaType];

  if (!config) {
    throw ApiError(400, "Invalid media upload type");
  }

  if (!config.types.includes(contentType)) {
    throw ApiError(400, "Invalid media file type");
  }

  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw ApiError(400, "Media file size is required");
  }

  if (fileSize > config.maxSize) {
    throw ApiError(400, config.message);
  }

  const key = `${ADMIN_DIRECT_UPLOAD_FOLDER}/${config.folder}/${Date.now()}-${new mongoose.Types.ObjectId().toString()}.${getFileExtension(fileName)}`;
  const uploadUrl = await getDirectPutUploadUrl({ key, contentType });

  return {
    uploadUrl,
    key,
    url: buildStoragePublicUrl(key),
    expiresIn: 900,
  };
};

const mapListingCategoryToSubscriptionCategory = (category = {}) => {
  const formType = String(category.vehicleFormType || "").toUpperCase();

  if (["HEAVY_EQUIPMENT", "CARAVAN"].includes(formType)) return "HEAVY_EQUIPMENT";
  if (formType === "COMMERCIAL") return "COMMERCIAL_VEHICLES";
  return "CARS_BIKES";
};

const CARAVAN_GALLERY_IMAGE_LIMIT = 10;

const enforceAdminGalleryLimits = (category, media = {}, maxPhotos = null) => {
  if (String(category?.vehicleFormType || "").toUpperCase() !== "CARAVAN") return;

  const exteriorLimit = Math.min(maxPhotos ?? CARAVAN_GALLERY_IMAGE_LIMIT, CARAVAN_GALLERY_IMAGE_LIMIT);
  const exteriorCount = media.images?.length || 0;
  const interiorCount = media.secondaryImages?.length || 0;

  if (exteriorCount > exteriorLimit) {
    throw ApiError(400, `Caravan exterior photos cannot exceed ${exteriorLimit}`);
  }

  if (interiorCount > CARAVAN_GALLERY_IMAGE_LIMIT) {
    throw ApiError(400, `Caravan interior photos cannot exceed ${CARAVAN_GALLERY_IMAGE_LIMIT}`);
  }
};

const getPlanPriceSnapshot = (plan) => {
  const tier = plan?.pricingTiers?.[0] || {};
  const basePrice = Number(plan?.basePrice ?? tier.basePrice ?? tier.price ?? 0);
  const vatEnabled = basePrice > 0 && Boolean(plan?.vatEnabled ?? tier.vatEnabled);
  const vatPercentage = vatEnabled ? Number(plan?.vatPercentage ?? tier.vatPercentage ?? 0) : 0;
  const taxName = String(plan?.taxName ?? tier.taxName ?? "VAT").trim() || "VAT";
  const vatAmount = vatEnabled
    ? Number(plan?.vatAmount ?? tier.vatAmount ?? basePrice * (vatPercentage / 100))
    : 0;
  const finalPrice = Number(
    plan?.finalPrice ?? tier.finalPrice ?? tier.price ?? basePrice + vatAmount
  );

  return { basePrice, vatEnabled, vatPercentage, taxName, vatAmount, finalPrice };
};

const buildListingPlanSnapshot = (plan) => {
  const price = getPlanPriceSnapshot(plan);

  return {
    planId: plan._id,
    planNameSnapshot: plan.planName,
    listingDurationSnapshot: plan.listingDuration,
    maxPhotosSnapshot: plan.maxPhotos,
    maxVideosSnapshot: plan.maxVideos,
    priceSnapshot: price.finalPrice,
    currencySnapshot: plan.currency || "BHD",
    basePriceSnapshot: price.basePrice,
    vatEnabledSnapshot: price.vatEnabled,
    vatPercentageSnapshot: price.vatPercentage,
    taxNameSnapshot: price.taxName,
    vatAmountSnapshot: price.vatAmount,
    finalPriceSnapshot: price.finalPrice,
    hasFeaturedListingSnapshot: Boolean(plan.hasFeaturedListing),
    promotionTypeSnapshot: plan.promotionType || "NONE",
  };
};

const buildListingAddOnSnapshot = (plan) => {
  const price = getPlanPriceSnapshot(plan);

  return {
    subscriptionId: null,
    planId: plan._id,
    planNameSnapshot: plan.planName,
    priceSnapshot: price.finalPrice,
    currencySnapshot: plan.currency || "BHD",
    basePriceSnapshot: price.basePrice,
    vatEnabledSnapshot: price.vatEnabled,
    vatPercentageSnapshot: price.vatPercentage,
    taxNameSnapshot: price.taxName,
    vatAmountSnapshot: price.vatAmount,
    finalPriceSnapshot: price.finalPrice,
    promotionTypeSnapshot: plan.promotionType || "NONE",
  };
};

const isHomepageFeaturedAddOn = (addOn = {}) =>
  addOn.promotionTypeSnapshot === "HOMEPAGE_FEATURED" ||
  /homepage|featured/i.test(addOn.planNameSnapshot || "");

const isBumpToTopAddOn = (addOn = {}) =>
  addOn.promotionTypeSnapshot === "BUMP_TO_TOP" ||
  /bump/i.test(addOn.planNameSnapshot || "");

const isSelectableListingAddOnPlan = (plan = {}) =>
  ["BUMP_TO_TOP", "HOMEPAGE_FEATURED"].includes(plan.promotionType) ||
  /bump|homepage/i.test(plan.planName || "");

const emptyListingPromotionDetail = () => ({
  isActive: false,
  source: "",
  planId: null,
  subscriptionId: null,
  activatedAt: null,
  expiresAt: null,
});

const buildAdminAddOnPromotionDetail = (addOn, activatedAt) => ({
  isActive: true,
  source: "ADD_ON",
  planId: addOn.planId || null,
  subscriptionId: null,
  activatedAt,
  expiresAt: null,
});

const buildDealerSubscriptionListingSnapshot = (subscription) => ({
  planId: subscription.plan || null,
  planNameSnapshot: subscription.planNameSnapshot,
  listingDurationSnapshot: subscription.listingDurationSnapshot || null,
  maxPhotosSnapshot: subscription.maxPhotosSnapshot ?? null,
  maxVideosSnapshot: subscription.maxVideosSnapshot ?? null,
  priceSnapshot: subscription.pricePaid,
  currencySnapshot: subscription.currency || "BHD",
  finalPriceSnapshot: subscription.pricePaid,
  hasFeaturedListingSnapshot: false,
  promotionTypeSnapshot: subscription.promotionTypeSnapshot || "NONE",
});

const getCountryIsoFromName = (country = "") => {
  const normalized = String(country || "").trim().toLowerCase();
  const entry = Object.entries({
    Bahrain: "BH",
    "Saudi Arabia": "SA",
    "United Arab Emirates": "AE",
    Kuwait: "KW",
    Oman: "OM",
    Qatar: "QA",
  }).find(([name]) => name.toLowerCase() === normalized);
  return entry?.[1] || "";
};

const getListingDurationDays = (listing) => {
  const duration = listing.planLimitsSnapshot?.listingDurationSnapshot;

  if (!duration) {
    return null;
  }

  const durationDays = Number(String(duration).match(/\d+/)?.[0]);

  return Number.isFinite(durationDays) && durationDays > 0
    ? durationDays
    : null;
};

const getDealerBusinessListingExpiry = async (listing) => {
  if (
    listing.listingSource !== LISTING_SOURCES.DEALER_BUSINESS ||
    !listing.dealerSubscriptionUsed
  ) {
    return null;
  }

  const subscription = await DealerSubscription.findById(
    listing.dealerSubscriptionUsed,
  ).select("cycleEndDate endDate startDate cycleNumber durationDaysSnapshot launchOfferApplied launchOfferFreeMonthsSnapshot status");

  if (!subscription || subscription.status !== "ACTIVE") {
    return null;
  }

  return getDealerSubscriptionCycleEndDate(subscription);
};

export const searchListingBehalfDealersService = async ({ query = {} }) => {
  const search = String(query.search || "").trim();
  const countryIso = String(query.country || "").trim().toUpperCase();
  const limit = Math.min(Math.max(Number(query.limit || 8), 1), 20);
  const pipeline = [
    { $match: { status: "APPROVED", isDeleted: { $ne: true } } },
    {
      $lookup: {
        from: User.collection.name,
        localField: "user",
        foreignField: "_id",
        as: "user",
        pipeline: [
          {
            $project: {
              fullName: 1,
              name: 1,
              email: 1,
              phone: 1,
              countryCode: 1,
              countryIso: 1,
              accountType: 1,
              isActive: 1,
            },
          },
        ],
      },
    },
    { $unwind: "$user" },
    { $match: { "user.isActive": { $ne: false } } },
  ];

  if (countryIso && countryIso !== "ALL") {
    pipeline.push({ $match: { "user.countryIso": countryIso } });
  }

  if (search) {
    const searchRegex = { $regex: escapeRegex(search), $options: "i" };
    pipeline.push({
      $match: {
        $or: [
          { "business.name": searchRegex },
          { "business.email": searchRegex },
          { "business.phone": searchRegex },
          { "user.fullName": searchRegex },
          { "user.name": searchRegex },
          { "user.email": searchRegex },
          { "user.phone": searchRegex },
        ],
      },
    });
  }

  pipeline.push(
    { $sort: query.page ? { updatedAt: -1, _id: -1 } : { updatedAt: -1 } },
    ...(query.page ? [{ $skip: (query.page - 1) * limit }] : []),
    { $limit: query.page ? limit + 1 : limit },
    {
      $project: {
        _id: "$user._id",
        userId: "$user._id",
        fullName: "$user.fullName",
        name: "$user.name",
        email: "$user.email",
        phone: "$user.phone",
        countryCode: "$user.countryCode",
        countryIso: "$user.countryIso",
        accountType: "$user.accountType",
        dealerId: "$_id",
        businessName: "$business.name",
        businessPhone: "$business.phone",
        businessEmail: "$business.email",
        businessWhatsapp: "$business.whatsapp",
      },
    },
  );

  return Dealer.aggregate(pipeline);
};

export const getListingBehalfDealerAvailabilityService = async ({ userId }) => {
  const dealer = await Dealer.findOne({
    user: userId,
    status: "APPROVED",
    isDeleted: { $ne: true },
  })
    .select("_id user business subscription")
    .populate("user", "fullName name email phone countryCode countryIso accountType")
    .lean();

  if (!dealer) {
    throw ApiError(404, "Approved dealer profile not found for selected user");
  }

  const subscription = await DealerSubscription.findOne({
    _id: dealer.subscription,
    dealer: dealer._id,
    status: "ACTIVE",
    $or: [{ endDate: null }, { endDate: { $gt: new Date() } }],
  }).lean();

  if (!subscription) {
    return { dealer, subscription: null, listings: { included: 0, used: 0, pending: 0, remaining: 0 } };
  }

  const [userSubscription, pending] = await Promise.all([
    UserSubscription.findOne({
      user: userId,
      dealer: dealer._id,
      dealerSubscription: subscription._id,
      subscriptionSource: "DEALER_BUSINESS",
      status: "ACTIVE",
    }).lean(),
    VehicleListing.countDocuments({
      owner: userId,
      listingSource: LISTING_SOURCES.DEALER_BUSINESS,
      dealerSubscriptionUsed: subscription._id,
      status: "PENDING_REVIEW",
      isDeleted: false,
    }),
  ]);

  const included = Number(userSubscription?.activeListingCountSnapshot || 0);
  const used = Number(userSubscription?.listingsUsed || 0);
  const remaining =
    included > 0 ? Math.max(included - used - pending, 0) : 0;

  return {
    dealer,
    subscription,
    userSubscription,
    listings: { included, used, pending, remaining },
  };
};

const activateBulkPackageForApprovedListing = async (listing, approvedAt) => {
  if (!listing.isBulkListing || !listing.subscriptionUsed) {
    return null;
  }

  const subscription = await UserSubscription.findById(listing.subscriptionUsed);

  if (!subscription || subscription.status !== "ACTIVE") {
    throw ApiError(400, "Bulk package is no longer active");
  }

  if (subscription.expiresAt && new Date(subscription.expiresAt) <= approvedAt) {
    throw ApiError(400, "Bulk package has expired");
  }

  const maxListings = subscription.activeListingCountSnapshot;

  if (
    maxListings !== null &&
    maxListings !== undefined &&
    subscription.listingsUsed >= maxListings
  ) {
    throw ApiError(403, "Bulk package has no remaining listing slots");
  }

  if (!subscription.activatedAt) {
    const validityDays =
      subscription.validityDaysSnapshot || getListingDurationDays(listing) || 30;

    subscription.activatedAt = approvedAt;
    subscription.expiresAt = new Date(
      approvedAt.getTime() + validityDays * 24 * 60 * 60 * 1000
    );
    subscription.firstApprovedListing = listing._id;
  }

  subscription.listingsUsed += 1;

  if (
    maxListings !== null &&
    maxListings !== undefined &&
    subscription.listingsUsed >= maxListings
  ) {
    subscription.status = "EXHAUSTED";
  }

  await subscription.save();
  if (!listing.listingSource) {
    listing.listingSource = LISTING_SOURCES.USER_BULK;
  }
  return subscription;
};

/*
|--------------------------------------------------------------------------
| Overview / KPI counts
|--------------------------------------------------------------------------
*/
export const getListingOverviewService = async (query = {}) => {
  const baseMatch = applyLocationCountryMatch(
    { isDeleted: false },
    query.country,
  );
  const [
    totalListings,
    activeListings,
    soldVehicles,
    pendingApproval,
    rejectedListings,
  ] = await Promise.all([
    VehicleListing.countDocuments({ ...baseMatch, status: { $ne: "DRAFT" } }),
    VehicleListing.countDocuments({
      ...baseMatch,
      status: "PUBLISHED",
      isActive: true,
      isBlocked: false,
    }),
    VehicleListing.countDocuments({ ...baseMatch, isSold: true }),
    VehicleListing.countDocuments({ ...baseMatch, status: "PENDING_REVIEW" }),
    VehicleListing.countDocuments({ ...baseMatch, status: "REJECTED" }),
  ]);

  return {
    totalListings,
    activeListings,
    soldVehicles,
    pendingApproval,
    rejectedListings,
  };
};

/*
|--------------------------------------------------------------------------
| List all listings (with filters, search, pagination)
|--------------------------------------------------------------------------
*/
export const getTrialDealerListingsService = async (userId, { category, search, sourceId, page, limit = 20 }) => {
  const filter = {
    owner: userId,
    category,
    listingSource: LISTING_SOURCES.DEALER_BUSINESS,
    isDeleted: { $ne: true },
    status: { $ne: "DRAFT" },
  };

  if (sourceId) {
    const listing = await VehicleListing.findOne({ ...filter, _id: sourceId })
      .select({
        listingType: 1, condition: 1, vehicleInfo: 1, specs: 1,
        features: 1, location: 1, pricing: 1,
      })
      .populate("vehicleInfo.brand", "name")
      .populate("vehicleInfo.catalogModel", "name")
      .lean();
    if (!listing) throw ApiError(404, "Dealer listing not found");
    for (const record of [listing.vehicleInfo, listing.specs]) {
      if (!record) continue;
      for (const key of ["vinNumber", "registrationNumber", "registrationExpiry", "plateNumber", "platePrefix",
        "sellerName", "companyName", "mobileNumber", "whatsappNumber", "contactEmail", "description", "images360"]) {
        delete record[key];
      }
    }
    return listing;
  }

  if (search) {
    const term = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ "vehicleInfo.title": term }, { listingId: term }];
  }

  const rows = await VehicleListing.find(filter)
    .select("listingId vehicleInfo.title")
    .sort({ createdAt: -1, _id: -1 })
    .skip(page ? (page - 1) * limit : 0)
    .limit(page ? limit + 1 : limit)
    .lean();
  return page ? { items: rows.slice(0, limit), hasMore: rows.length > limit } : rows;
};

export const getAllListingsService = async (query) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;
  const skip = (page - 1) * limit;

  const filter = { isDeleted: false, status: { $ne: "DRAFT" } };

  if (query.status) {
    if (query.status === "REPORTED") {
      // Reporting isn't built yet — reserved for later.
      filter._id = null;
    } else {
      filter.status = query.status;
    }
  }

  if (query.type === "DEALER") {
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { createdByAdmin: { $ne: true } },
          { "filledByAdmin.isFilled": true },
        ],
      },
    ];
  } else if (query.type === "ADMIN") {
    filter.createdByAdmin = true;
    filter["filledByAdmin.isFilled"] = { $ne: true };
  }

  if (query.category) {
    filter.category = new mongoose.Types.ObjectId(query.category);
  }

  applyLocationCountryMatch(filter, query.country);

  if (query.search) {
    const searchRegex = { $regex: escapeRegex(query.search), $options: "i" };
    filter.$or = [
      { "vehicleInfo.title": searchRegex },
      { "vehicleInfo.vinNumber": searchRegex },
      { listingId: searchRegex },
    ];
  }

  const sortOrder = query.sortOrder === "oldest" ? 1 : -1;

  const [result = {}] = await VehicleListing.aggregate([
    { $match: filter },
    {
      $facet: {
        items: [
          { $sort: { createdAt: sortOrder } },
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: Category.collection.name,
              localField: "category",
              foreignField: "_id",
              as: "category",
              pipeline: [{ $project: { name: 1, parentCategory: 1 } }],
            },
          },
          {
            $lookup: {
              from: User.collection.name,
              localField: "owner",
              foreignField: "_id",
              as: "owner",
              pipeline: [
                {
                  $project: {
                    fullName: 1,
                    email: 1,
                    phone: 1,
                    countryCode: 1,
                    accountType: 1,
                    isActive: 1,
                  },
                },
              ],
            },
          },
          { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
          { $unwind: { path: "$owner", preserveNullAndEmptyArrays: true } },
          {
            $project: {
              listingId: 1,
              status: 1,
              createdByAdmin: 1,
              filledByAdmin: 1,
              listingSource: 1,
              isActive: 1,
              isBlocked: 1,
              submittedAt: 1,
              createdAt: 1,
              category: 1,
              owner: 1,
              location: {
                country: "$location.country",
              },
              vehicleInfo: {
                title: "$vehicleInfo.title",
              },
              media: {
                featuredImage: "$media.featuredImage",
              },
            },
          },
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);
  const items = result.items || [];
  const totalItems = result.metadata?.[0]?.totalItems || 0;

  return {
    items,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  };
};

/*
|--------------------------------------------------------------------------
| Pending approval queue (Dashboard widget)
|--------------------------------------------------------------------------
*/
export const getPendingApprovalListingsService = async ({
  limit = 5,
  country = "",
} = {}) => {
  const filter = applyLocationCountryMatch(
    { isDeleted: false, status: "PENDING_REVIEW" },
    country,
  );

  return populateListingRefs(
    VehicleListing.find(filter)
      .sort({ submittedAt: 1 })
      .limit(limit)
  );
};

/*
|--------------------------------------------------------------------------
| Single listing detail
|--------------------------------------------------------------------------
*/
export const getListingDetailService = async (listingId, country = "") => {
  const filter = applyLocationCountryMatch(
    { _id: listingId, isDeleted: false },
    country
  );
  const listing = await populateListingRefs(
    VehicleListing.findOne(filter)
  );

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  return listing;
};

/*
|--------------------------------------------------------------------------
| Approve listing
|--------------------------------------------------------------------------
*/
export const approveListingService = async (listingId, adminId) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    isDeleted: false,
  });

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  if (listing.status !== "PENDING_REVIEW") {
    throw ApiError(400, "Only listings pending review can be approved");
  }

  if (listing.resubmissionPaymentRequired && Number(listing.planLimitsSnapshot?.priceSnapshot || 0) > 0) {
    const paidPurchase = await ListingPlanPurchase.findOne({
      _id: listing.listingPlanPurchase,
      listing: listing._id,
      user: listing.owner,
      status: "PAID",
    });

    if (!paidPurchase) {
      throw ApiError(
        400,
        "This resubmitted listing requires payment before it can be approved"
      );
    }
  }

  const approvedAt = new Date();

  await activateBulkPackageForApprovedListing(listing, approvedAt);

  listing.status = "PUBLISHED";
  listing.savedDraftInputs = undefined;
  
  listing.publishedAt = approvedAt;
  const dealerCycleExpiry = await getDealerBusinessListingExpiry(listing);
  const durationDays = getListingDurationDays(listing);
  listing.expiresAt = dealerCycleExpiry ||
    (durationDays
      ? new Date(
          listing.publishedAt.getTime() + durationDays * 24 * 60 * 60 * 1000
        )
      : listing.expiresAt);
  listing.reviewedBy = adminId;
  listing.reviewedAt = approvedAt;
  listing.rejectionReason = null;
  listing.rejectionReasonCategory = null;
  listing.resubmissionPaymentRequired = false;

  await listing.save();

  const reviewedListing = await getListingDetailService(listing._id);

  await sendVehicleApprovalEmail({
    user: reviewedListing.owner,
    listing: reviewedListing,
  });

  await notifySafely(
    () =>
      sendListingReviewNotification({
        listingId: reviewedListing._id,
        status: "PUBLISHED",
      }),
    "notification:listings:approved"
  );

  return reviewedListing;
};

const criticalReportConditions = [
  { reason: /fraud|scam|harass|abuse|misrepresentation|fake/i },
  { message: /fraud|scam|harass|abuse|threat|unsafe|fake/i },
];

const populateReportRefs = (query) =>
  query
    .populate("reporter", "fullName email phone countryCode accountType dealerProfile")
    .populate({
      path: "listing",
      select:
        "listingId vehicleInfo owner createdByAdmin status isBlocked isActive createdAt",
      populate: {
        path: "owner",
        select: "fullName email phone countryCode accountType dealerProfile",
      },
    });

const serializeReport = (report) => {
  const plainReport = report.toObject ? report.toObject() : report;
  const listing = plainReport.listing?._id ? plainReport.listing : null;
  const owner = listing?.owner || null;
  const isCritical = criticalReportConditions.some((condition) => {
    const [field, regex] = Object.entries(condition)[0];
    return regex.test(plainReport[field] || "");
  });

  return {
    ...plainReport,
    isCritical,
    listingSummary: listing
      ? {
          id: listing._id,
          listingId: listing.listingId,
          title: listing.vehicleInfo?.title || "Untitled listing",
          companyName:
            listing.vehicleInfo?.companyName ||
            owner?.dealerProfile?.businessName ||
            owner?.fullName ||
            "Platform",
          ownerName: owner?.fullName || "",
          status: listing.status,
          isBlocked: listing.isBlocked,
          isActive: listing.isActive,
        }
      : null,
  };
};

const getCountryReportListingFilter = async (country) => {
  const normalizedCountry = getNormalizedAdminCountry(country);

  if (!normalizedCountry) {
    return {};
  }

  const listingIds = await VehicleListing.find({
    "location.country": { $in: normalizedCountry.aliases },
  }).distinct("_id");

  return { listing: { $in: listingIds } };
};

export const getReportOverviewService = async (query = {}) => {
  const countryReportFilter = await getCountryReportListingFilter(query.country);
  const [totalComplaints, pending, resolved, dismissed, critical] = await Promise.all([
    ListingReport.countDocuments(countryReportFilter),
    ListingReport.countDocuments({ ...countryReportFilter, status: "OPEN" }),
    ListingReport.countDocuments({ ...countryReportFilter, status: "REVIEWED" }),
    ListingReport.countDocuments({ ...countryReportFilter, status: "DISMISSED" }),
    ListingReport.countDocuments({
      ...countryReportFilter,
      $or: criticalReportConditions,
    }),
  ]);

  return {
    totalComplaints,
    pending,
    resolved,
    dismissed,
    critical,
  };
};

export const getListingReportsService = async (query) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;
  const skip = (page - 1) * limit;
  const filter = await getCountryReportListingFilter(query.country);

  if (query.filter === "PENDING") {
    filter.status = "OPEN";
  } else if (query.filter === "RESOLVED") {
    filter.status = "REVIEWED";
  } else if (query.filter === "CRITICAL") {
    filter.$or = criticalReportConditions;
  }

  if (query.search) {
    const searchRegex = { $regex: escapeRegex(query.search), $options: "i" };
    const searchConditions = [
      { reason: searchRegex },
      { message: searchRegex },
      { contactEmail: searchRegex },
    ];

    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: searchConditions }];
      delete filter.$or;
    } else {
      filter.$or = searchConditions;
    }
  }

  const [result = {}] = await ListingReport.aggregate([
    { $match: filter },
    {
      $facet: {
        items: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: User.collection.name,
              localField: "reporter",
              foreignField: "_id",
              as: "reporter",
              pipeline: [
                {
                  $project: {
                    fullName: 1,
                    email: 1,
                    phone: 1,
                    countryCode: 1,
                    accountType: 1,
                  },
                },
              ],
            },
          },
          {
            $lookup: {
              from: VehicleListing.collection.name,
              localField: "listing",
              foreignField: "_id",
              as: "listing",
              pipeline: [
                {
                  $project: {
                    listingId: 1,
                    vehicleInfo: {
                      title: "$vehicleInfo.title",
                      companyName: "$vehicleInfo.companyName",
                    },
                    owner: 1,
                    createdByAdmin: 1,
                    status: 1,
                    isBlocked: 1,
                    isActive: 1,
                    createdAt: 1,
                  },
                },
              ],
            },
          },
          { $unwind: { path: "$reporter", preserveNullAndEmptyArrays: true } },
          { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
          {
            $lookup: {
              from: User.collection.name,
              localField: "listing.owner",
              foreignField: "_id",
              as: "listingOwner",
              pipeline: [
                {
                  $project: {
                    fullName: 1,
                    email: 1,
                    phone: 1,
                    countryCode: 1,
                    accountType: 1,
                    dealerProfile: {
                      businessName: "$dealerProfile.businessName",
                    },
                  },
                },
              ],
            },
          },
          { $unwind: { path: "$listingOwner", preserveNullAndEmptyArrays: true } },
          {
            $set: {
              "listing.owner": "$listingOwner",
            },
          },
          {
            $project: {
              reporter: 1,
              listing: 1,
              reason: 1,
              message: 1,
              contactEmail: 1,
              status: 1,
              createdAt: 1,
              updatedAt: 1,
            },
          },
        ],
        metadata: [{ $count: "totalItems" }],
      },
    },
  ]);
  const items = result.items || [];
  const totalItems = result.metadata?.[0]?.totalItems || 0;

  return {
    items: items.map(serializeReport),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  };
};

export const updateListingReportStatusService = async (reportId, status) => {
  const report = await ListingReport.findById(reportId);

  if (!report) {
    throw ApiError(404, "Report not found");
  }

  report.status = status;
  await report.save();

  const updatedReport = await populateReportRefs(ListingReport.findById(report._id));
  return serializeReport(updatedReport);
};

/*
|--------------------------------------------------------------------------
| Reject listing — returns consumed quota and refunds paid one-time
| listing purchases to the user's wallet.
|--------------------------------------------------------------------------
*/
export const rejectListingService = async (
  listingId,
  adminId,
  { rejectionReasonCategory, rejectionReason }
) => {
  const session = await mongoose.startSession();
  let transactionCommitted = false;
  let walletRefund = null;

  try {
    session.startTransaction();

    const listing = await VehicleListing.findOne({
      _id: listingId,
      isDeleted: false,
    }).session(session);

    if (!listing) {
      throw ApiError(404, "Listing not found");
    }

    if (listing.status !== "PENDING_REVIEW") {
      throw ApiError(400, "Only listings pending review can be rejected");
    }

    let refundAmount = 0;

    if (listing.listingPlanPurchase) {
      const purchase = await ListingPlanPurchase.findOne({
        _id: listing.listingPlanPurchase,
        listing: listing._id,
        user: listing.owner,
        status: { $in: ["PAID", "REFUNDED"] },
      })
        .populate("paymentIntent", "currency providerChargeId onlineAmount walletAmount metadata publicId")
        .session(session);

      const paidAmount =
        Number(purchase?.onlineAmountPaid || 0) +
        Number(purchase?.walletAmountUsed || 0) ||
        Number(purchase?.finalPrice || 0);

      if (purchase?.status === "PAID" && paidAmount > 0) {
        walletRefund = await creditListingRefundService({
          listing,
          purchase,
          adminId,
          session,
        });

        purchase.status = "REFUNDED";
        await purchase.save({ session });
        refundAmount = walletRefund.transaction.amount;
      } else if (purchase?.status === "REFUNDED") {
        refundAmount = purchase.finalPrice || 0;
      }
    }

    if (listing.subscriptionUsed && !listing.isBulkListing) {
      const subscription = await UserSubscription.findById(
        listing.subscriptionUsed
      ).session(session);

      if (subscription && subscription.listingsUsed > 0) {
        subscription.listingsUsed -= 1;

        if (subscription.status === "EXHAUSTED") {
          subscription.status = "ACTIVE";
        }

        await subscription.save({ session });
      }
    }

    for (const addOn of listing.addOns) {
      const addOnSubscription = await UserSubscription.findById(
        addOn.subscriptionId
      ).session(session);

      if (addOnSubscription) {
        if (addOnSubscription.listingsUsed > 0) {
          addOnSubscription.listingsUsed -= 1;
        }

        if (addOnSubscription.status === "EXHAUSTED") {
          addOnSubscription.status = "ACTIVE";
        }

        await addOnSubscription.save({ session });
      }
    }

    listing.resubmissionPaymentRequired = refundAmount > 0;

    listing.status = "REJECTED";
    listing.rejectionReasonCategory = rejectionReasonCategory;
    listing.rejectionReason = rejectionReason;
    listing.reviewedBy = adminId;
    listing.reviewedAt = new Date();
    listing.rejectionHistory.push({
      category: rejectionReasonCategory,
      reason: rejectionReason,
      rejectedBy: adminId,
      rejectedAt: listing.reviewedAt,
      refundedAmount: refundAmount,
    });
    listing.promotions = {
      isFeatured: false,
      isBumpedToTop: false,
      featured: {
        isActive: false,
        source: "",
        planId: null,
        subscriptionId: null,
        activatedAt: null,
        expiresAt: null,
      },
      bumpToTop: {
        isActive: false,
        source: "",
        planId: null,
        subscriptionId: null,
        activatedAt: null,
        expiresAt: null,
      },
    };
    listing.bumpToTop = { isActive: false, subscriptionId: null, activatedAt: null };

    await listing.save({ session });

    await session.commitTransaction();
    transactionCommitted = true;

    const reviewedListing = await getListingDetailService(listing._id);

    await sendVehicleRejectionEmail({
      user: reviewedListing.owner,
      listing: reviewedListing,
      reason: rejectionReasonCategory,
      note: rejectionReason,
    });

    await notifySafely(
      () =>
        sendListingReviewNotification({
          listingId: reviewedListing._id,
          status: "REJECTED",
          reason: rejectionReason,
        }),
      "notification:listings:rejected"
    );

    if (walletRefund) {
      await notifySafely(
        () =>
          sendRefundProcessedNotification({
            transactionId: walletRefund.transaction._id,
          }),
        "notification:wallet:listing-refund"
      );
    }

    return reviewedListing;
  } catch (error) {
    if (!transactionCommitted) {
      await session.abortTransaction();
    }
    throw error;
  } finally {
    session.endSession();
  }
};

/*
|--------------------------------------------------------------------------
| Block / Unblock listing (admin moderation, independent of the
| owner's own isActive toggle)
|--------------------------------------------------------------------------
*/
export const toggleListingBlockService = async (
  listingId,
  adminId,
  { blockReason } = {}
) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    isDeleted: false,
  });

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  const isCurrentlyBlocked = listing.isBlocked;

  listing.isBlocked = !isCurrentlyBlocked;

  if (!isCurrentlyBlocked) {
    listing.blockedAt = new Date();
    listing.blockedBy = adminId;
    listing.blockReason = blockReason || "Blocked by admin";
  } else {
    listing.blockedAt = null;
    listing.blockedBy = null;
    listing.blockReason = null;
  }

  await listing.save();

  return getListingDetailService(listing._id);
};



// ... (keep existing imports and functions)

/*
|--------------------------------------------------------------------------
| Admin creates a listing directly — no plan purchase required,
| auto-published immediately (no PENDING_REVIEW step), tied to
| the admin account rather than a regular user's quota.
|--------------------------------------------------------------------------
*/
/*
|--------------------------------------------------------------------------
| Admin creates a listing directly
|--------------------------------------------------------------------------
*/
export const createListingByAdminService = async (adminId, payload) => {
  const behalfUserId = payload.behalfUserId || null;
  const behalfUserType = payload.behalfUserType || null;
  const isFilledByAdmin = Boolean(behalfUserId);
  const category = await Category.findOne({
    _id: payload.category,
    isDeleted: false,
    status: "ACTIVE",
  });

  if (!category) {
    throw ApiError(404, "Selected category is not available");
  }

  const behalfUser = behalfUserId
    ? await User.findOne({
        _id: behalfUserId,
        isActive: { $ne: false },
        "accountDeletion.isDeleted": { $ne: true },
      }).select("fullName name email phone countryCode countryIso accountType")
    : null;

  if (behalfUserId && !behalfUser) {
    throw ApiError(404, "Selected user account is not available");
  }

  if (payload.vehicleInfo?.vinNumber) {
    const duplicateVin = await VehicleListing.findOne({
      "vehicleInfo.vinNumber": payload.vehicleInfo.vinNumber,
      status: { $ne: "DRAFT" },
    });

    if (duplicateVin) {
      throw ApiError(
        409,
        "This VIN number is already listed on another vehicle"
      );
    }
  }

  const listingId = `VL-${new Date().getFullYear()}-${Math.floor(
    10000 + Math.random() * 90000
  )}`;
  const location = payload.location || {};
  if (behalfUser?.countryIso) {
    const locationCountryIso = getCountryIsoFromName(location.country);
    if (locationCountryIso && locationCountryIso !== behalfUser.countryIso) {
      throw ApiError(400, "Listing country must match selected user's country");
    }
  }

  const pricing = normalizePricingForListingType(
    payload.pricing,
    payload.listingType,
    location.country
  );
  const mediaPayload = payload.media || {};
  const media = {
    featuredImage: await optimizeListingImageBestEffort(normalizeDirectMediaItem(mediaPayload.featuredImage)),
    images: await optimizeListingImagesBestEffort(normalizeDirectMediaList(mediaPayload.images)),
    secondaryImages: await optimizeListingImagesBestEffort(normalizeDirectMediaList(mediaPayload.secondaryImages)),
    video: normalizeDirectMediaItem(mediaPayload.video),
    brochure: normalizeDirectMediaItem(mediaPayload.brochure),
  };
  if (String(category?.vehicleFormType || "").toUpperCase() === "SPECIAL_NUMBER") {
    delete media.brochure;
  }
  const vehicleInfo = normalizeVehicleInfoOtherFields({
    ...(payload.vehicleInfo || {}),
  });

  delete vehicleInfo.availability;
  if (vehicleInfo.mileageMetric === "") {
    vehicleInfo.mileageMetric = "KM";
  }
  if (vehicleInfo.whatsappAvailable) {
    vehicleInfo.whatsappNumber = vehicleInfo.mobileNumber;
  }

  const specs = {
    ...(payload.specs || {}),
  };
  if (specs.insuranceValid === undefined && specs.insuranceIncluded !== undefined) {
    specs.insuranceValid = specs.insuranceIncluded;
  }
  delete specs.insuranceIncluded;

  const isMotorbikeCategory = (() => {
    const formType = String(category?.vehicleFormType || "").toUpperCase();
    const name = String(category?.name || "").toLowerCase();
    return (
      formType === "MOTORBIKE" ||
      name.includes("motorcycle") ||
      name.includes("motercycle")
    );
  })();
  const fuelType = specs.fuelType || vehicleInfo.fuelType;

  if (isElectricFuelValue(fuelType)) {
    if (formTypeHasEngineCapacityInVehicleInfo(category)) {
      vehicleInfo.engineCapacity = null;
    }
    specs.engineCapacity = null;
    specs.numberOfCylinders = null;
  } else if (fuelType) {
    if (
      (isMotorbikeCategory || formTypeHasEngineCapacityInSpecs(category)) &&
      isBlankValue(specs.engineCapacity)
    ) {
      throw ApiError(400, "Engine Capacity (cc) is required");
    }

    if (
      formTypeHasEngineCapacityInVehicleInfo(category) &&
      isBlankValue(vehicleInfo.engineCapacity)
    ) {
      throw ApiError(400, "Engine Capacity (cc) is required");
    }

    if (formTypeHasNumberOfCylinders(category) && isBlankValue(specs.numberOfCylinders)) {
      throw ApiError(400, "Number of Cylinders is required");
    }
  }

  let owner = null;
  let listingSource = LISTING_SOURCES.ADMIN;
  let dealer = null;
  let dealerSubscriptionUsed = null;
  let subscriptionUsed = null;
  let listingPlanPurchase = null;
  let planLimitsSnapshot = payload.planLimitsSnapshot || null;
  let purchasePlan = null;
  let planPrice = null;
  let dealerUserSubscription = null;
  let selectedAddOnPlan = null;
  let selectedAddOn = null;

  if (isFilledByAdmin) {
    owner = behalfUser._id;

    if (behalfUserType === "DEALER") {
      const availability = await getListingBehalfDealerAvailabilityService({
        userId: behalfUser._id,
      });

      if (!availability.subscription || !availability.userSubscription) {
        throw ApiError(400, "Selected dealer has no active listing plan");
      }

      if (availability.listings.remaining <= 0) {
        throw ApiError(403, "Selected dealer has no remaining listing slots");
      }

      dealer = availability.dealer._id;
      dealerSubscriptionUsed = availability.subscription._id;
      dealerUserSubscription = await UserSubscription.findById(
        availability.userSubscription._id,
      );
      subscriptionUsed = dealerUserSubscription._id;
      listingSource = LISTING_SOURCES.DEALER_BUSINESS;
      planLimitsSnapshot = buildDealerSubscriptionListingSnapshot(
        availability.userSubscription,
      );

      const dealerBusiness = availability.dealer?.business || {};
      const dealerName =
        dealerBusiness.name ||
        behalfUser.fullName ||
        behalfUser.name ||
        behalfUser.email ||
        "";
      const dealerPhone =
        dealerBusiness.phone ||
        behalfUser.phone ||
        "";
      const dealerWhatsapp =
        dealerBusiness.whatsapp ||
        dealerBusiness.phone ||
        behalfUser.phone ||
        "";

      vehicleInfo.sellerName = dealerName;
      vehicleInfo.companyName = dealerName;
      vehicleInfo.mobileNumber = normalizePhoneContactWithCountryCode(
        behalfUser.countryCode,
        dealerPhone,
      );
      vehicleInfo.whatsappNumber = normalizePhoneContactWithCountryCode(
        behalfUser.countryCode,
        dealerWhatsapp,
      );
      vehicleInfo.contactEmail = dealerBusiness.email || behalfUser.email || "";
    } else {
      purchasePlan = await SubscriptionPlan.findOne({
        _id: payload.planId || payload.planLimitsSnapshot?.planId,
        category: mapListingCategoryToSubscriptionCategory(category),
        status: "ACTIVE",
        isAddOn: { $ne: true },
      });

      if (!purchasePlan) {
        throw ApiError(400, "Please select an active listing plan");
      }

      purchasePlan = assertPlanCountryActiveForUser({
        plan: purchasePlan,
        user: behalfUser,
        allowNonBahrainFreeIndividual: true,
      });
      planPrice = getPlanPriceSnapshot(purchasePlan);
      planLimitsSnapshot = buildListingPlanSnapshot(purchasePlan);
      listingSource = LISTING_SOURCES.USER_INDIVIDUAL;
    }
  }

  if (!dealerUserSubscription && payload.addOnPlanId) {
    selectedAddOnPlan = await SubscriptionPlan.findOne({
      _id: payload.addOnPlanId,
      category: mapListingCategoryToSubscriptionCategory(category),
      status: "ACTIVE",
      isAddOn: true,
    });

    if (!selectedAddOnPlan) {
      throw ApiError(400, "Please select an active listing add-on");
    }

    if (!isSelectableListingAddOnPlan(selectedAddOnPlan)) {
      throw ApiError(400, "Only Bump to Top or Homepage Featured add-on can be selected");
    }

    if (behalfUser) {
      selectedAddOnPlan = assertPlanCountryActiveForUser({
        plan: selectedAddOnPlan,
        user: behalfUser,
      });
    }

    selectedAddOn = buildListingAddOnSnapshot(selectedAddOnPlan);
  }

  const now = new Date();
  const featuredAddOn = selectedAddOn && isHomepageFeaturedAddOn(selectedAddOn) ? selectedAddOn : null;
  const bumpAddOn = selectedAddOn && isBumpToTopAddOn(selectedAddOn) ? selectedAddOn : null;
  const addOns = selectedAddOn ? [selectedAddOn] : [];
  enforceAdminGalleryLimits(category, media, planLimitsSnapshot?.maxPhotosSnapshot);

  const listing = await VehicleListing.create({
    listingId,

    status: "PUBLISHED",
    currentStep: 11,

    category: payload.category,
    listingType: payload.listingType,
    condition: payload.condition,

    vehicleInfo,
    specs,
    features: payload.features || {},
    media,
    location,
    pricing,

    planLimitsSnapshot,

    createdByAdmin: true,
    createdByAdminId: adminId,
    filledByAdmin: isFilledByAdmin
      ? { isFilled: true, admin: adminId, filledAt: new Date() }
      : undefined,
    listingSource,

    owner,
    dealer,
    dealerSubscriptionUsed,
    subscriptionUsed,
    listingPlanPurchase,
    addOns,
    promotions: {
      isFeatured: Boolean(featuredAddOn),
      isBumpedToTop: Boolean(bumpAddOn),
      featured: featuredAddOn
        ? buildAdminAddOnPromotionDetail(featuredAddOn, now)
        : emptyListingPromotionDetail(),
      bumpToTop: bumpAddOn
        ? buildAdminAddOnPromotionDetail(bumpAddOn, now)
        : emptyListingPromotionDetail(),
    },
    bumpToTop: bumpAddOn
      ? { isActive: true, subscriptionId: null, activatedAt: now }
      : undefined,

    reviewedBy: adminId,
    reviewedAt: now,
    publishedAt: now,

    isActive: true,
    isBlocked: false,
  });

  if (purchasePlan) {
    const addOnAmount = addOns.reduce(
      (sum, addOn) => sum + Number(addOn.finalPriceSnapshot ?? addOn.priceSnapshot ?? 0),
      0,
    );
    const paymentAmount = Number((planPrice.finalPrice + addOnAmount).toFixed(3));
    const [paymentIntent] = await PaymentIntent.create([
      {
        publicId: generateListingPaymentPublicId(),
        provider: PAYMENT_PROVIDERS.ADMIN,
        purpose: PAYMENT_PURPOSES.LISTING_PLAN_PURCHASE,
        user: behalfUser._id,
        targetModel: "VehicleListing",
        targetId: listing._id,
        currency: purchasePlan.currency || "BHD",
        amount: paymentAmount,
        walletAmount: 0,
        onlineAmount: paymentAmount,
        status: PAYMENT_STATUSES.CAPTURED,
        providerChargeId: `ADMIN-LISTING-${listing._id}`,
        providerStatus: "CAPTURED",
        idempotencyKey: `admin-listing-${listing._id}`,
        paidAt: new Date(),
        metadata: {
          adminUserId: String(adminId),
          reason: "Listing created by admin on behalf of user",
          addOnPlanIds: addOns.map((addOn) => String(addOn.planId)).filter(Boolean),
          addOnAmount,
        },
      },
    ]);

    const [purchase] = await ListingPlanPurchase.create([
      {
        user: behalfUser._id,
        listing: listing._id,
        plan: purchasePlan._id,
        category: purchasePlan.category,
        planNameSnapshot: purchasePlan.planName,
        listingDurationSnapshot: purchasePlan.listingDuration,
        maxPhotosSnapshot: purchasePlan.maxPhotos,
        maxVideosSnapshot: purchasePlan.maxVideos,
        visibilitySnapshot: purchasePlan.visibility,
        hasFeaturedListingSnapshot: Boolean(purchasePlan.hasFeaturedListing),
        hasAutomaticListingRefreshSnapshot: Boolean(
          purchasePlan.hasAutomaticListingRefresh,
        ),
        hasWhatsappPhoneEnquiriesSnapshot:
          purchasePlan.hasWhatsappPhoneEnquiries !== false,
        requiresAdminApprovalSnapshot: purchasePlan.requiresAdminApproval !== false,
        basePrice: planPrice.basePrice,
        vatEnabled: planPrice.vatEnabled,
        vatPercentage: planPrice.vatPercentage,
        taxName: planPrice.taxName,
        vatAmount: planPrice.vatAmount,
        finalPrice: planPrice.finalPrice,
        currency: purchasePlan.currency || "BHD",
        isFreePlan: planPrice.finalPrice <= 0,
        userCountryIsoSnapshot: behalfUser.countryIso || "",
        userCountryCodeSnapshot: behalfUser.countryCode || "",
        userPhoneSnapshot: normalizePhone(behalfUser.phone),
        userEmailSnapshot: normalizeEmail(behalfUser.email),
        paymentMethod: "CARD",
        walletAmountUsed: 0,
        onlineAmountPaid: planPrice.finalPrice,
        paymentIntent: paymentIntent._id,
        paymentReference: paymentIntent.publicId,
        status: "PAID",
      },
    ]);

    paymentIntent.targetModel = "ListingPlanPurchase";
    paymentIntent.targetId = purchase._id;
    await paymentIntent.save();

    listing.listingPlanPurchase = purchase._id;
    await listing.save();
  } else if (dealerUserSubscription) {
    dealerUserSubscription.listingsUsed += 1;
    if (
      dealerUserSubscription.activeListingCountSnapshot !== null &&
      dealerUserSubscription.activeListingCountSnapshot !== undefined &&
      dealerUserSubscription.listingsUsed >=
        dealerUserSubscription.activeListingCountSnapshot
    ) {
      dealerUserSubscription.status = "EXHAUSTED";
    }
    await dealerUserSubscription.save();
  }

  if (isFilledByAdmin && behalfUser?._id) {
    await notifySafely(
      () =>
        sendNotificationToUser({
          userId: behalfUser._id,
          type: "LISTING_CREATED_BY_ADMIN",
          title: "Listing created for you",
          body: `${
            listing.vehicleInfo?.title || "Your listing"
          } has been created by GulfInCart admin.`,
          link: "/profile/my-listings",
          data: {
            listingId: listing._id,
            publicListingId: listing.listingId,
            status: listing.status,
            createdByAdmin: true,
          },
        }),
      "notification:listings:created-by-admin",
    );
  }

  return getListingDetailService(listing._id);
};
