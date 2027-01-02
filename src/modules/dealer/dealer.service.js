// [SERVER] /Users/personal/Desktop/Gulf-server/gulf-server/src/modules/dealer/dealer.service.js
import mongoose from "mongoose";
import Dealer from "./dealer.model.js";
import {
  notifySafely,
  sendBusinessProfileSubmittedNotification,
  sendDealerVerificationNotification,
} from "../notifications/notification.service.js";
import SubscriptionPlan from "../subscriptionPlan/subscriptionPlan.model.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import ApiError from "../../utils/ApiError.js";
import User from "../user/user.model.js"; // add this import at the top
import VehicleListing, {
  LISTING_SOURCES,
  ViewLog,
} from "../vehicleListing/vehicleListing.model.js";
import Lead from "../leads/lead.model.js";
import { deleteFile, replaceFile, uploadFile } from "../../utils/fileStorage.js";
import Advertisement from "../advertisement/advertisement.model.js";
import SavedVehicle from "../savedVehicle/savedVehicle.model.js";
import {
  abortMultipartUpload,
  buildStoragePublicUrl,
  completeMultipartUpload,
  createMultipartUpload,
  getMultipartPartUploadUrl,
} from "../../utils/storage.service.js";
import UserSubscription, {
  USER_SUBSCRIPTION_SOURCES,
} from "../userSubscription/userSubscription.model.js";
import { initiateDealerSubscriptionPaymentService } from "../payment/payment.service.js";
import { PaymentIntent } from "../payment/payment.model.js";
import {
  PAYMENT_PURPOSES,
  PAYMENT_STATUSES,
} from "../payment/payment.constants.js";
import {
  addOfferDays,
  buildDealerSubscriptionDisplayMeta,
  getOfferDays,
  initializeDealerSubscriptionCycle,
} from "../dealerSubscription/dealerSubscription.utils.js";
import {
  assertPlanCountryActiveForUser,
  resolvePlanForCountry,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";

const TRADE_LICENSE_DOCUMENT_NAME = "Trade License Certificate";
const TRADE_LICENSE_DOCUMENT_TYPE = "TRADE_LICENSE_CERTIFICATE";
const DEALER_SHOWROOM_GALLERY_FOLDER = "dealer-showroom-gallery";
const DEALER_TOUR_VIDEO_FOLDER = "dealer-profile/tour-videos";
const DEALER_TOUR_VIDEO_MAX_BYTES = 200 * 1024 * 1024;
export const DEALER_TOUR_VIDEO_PART_SIZE = 8 * 1024 * 1024;
const ALLOWED_TOUR_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const DEALER_LISTING_MAX_PHOTOS = 20;
const DEALER_LISTING_MAX_VIDEOS = 1;
const RENEWAL_LISTING_STATUSES = ["PUBLISHED", "PENDING_REVIEW", "EXPIRED"];
const RENEWAL_AD_STATUSES = ["PENDING", "APPROVED", "ACTIVE", "EXPIRED"];
const RENEWAL_WINDOW_DAYS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const PLAN_AD_BENEFITS = {
  HOME_PAGE_BANNER: {
    planField: "homepageBanner",
    subscriptionField: "homepageBannerSnapshot",
    benefitType: "HOMEPAGE_BANNER",
    label: "Home Page Banner",
  },
  LISTING_BANNER: {
    planField: "listingBanner",
    subscriptionField: "listingBannerSnapshot",
    benefitType: "LISTING_BANNER",
    label: "Listing Banner",
  },
  SMALL_ADVERTISEMENT_SPACE: {
    planField: "smallAdsSpace",
    subscriptionField: "smallAdsSpaceSnapshot",
    benefitType: "SMALL_ADS_SPACE",
    label: "Small Ad Space",
  },
};

const pickListingFileKeys = (listing) => [
  listing.media?.featuredImage?.key,
  ...(listing.media?.images || []).map((item) => item?.key),
  ...(listing.media?.secondaryImages || []).map((item) => item?.key),
  listing.media?.video?.key,
  listing.media?.brochure?.key,
].filter(Boolean);

const pickAdvertisementFileKeys = (advertisement) => [
  advertisement.creatives?.desktop?.key,
  advertisement.creatives?.tablet?.key,
  advertisement.creatives?.mobile?.key,
].filter(Boolean);

const pickDealerFileKeys = (dealer) => [
  dealer?.branding?.logoKey,
  dealer?.branding?.coverBannerKey,
  ...(dealer?.branding?.showroomGallery || []).map((item) => item?.key),
  dealer?.branding?.showroomTourVideo?.key,
  ...(dealer?.documents || []).map((document) => document?.key),
].filter(Boolean);

const deleteStoredFilesSafely = async (keys = []) => {
  await Promise.all(
    [...new Set(keys.filter(Boolean))].map(async (key) => {
      try {
        await deleteFile(key);
      } catch (error) {
        console.error("[deleteDealerProfile file cleanup]", error);
      }
    })
  );
};

export const getMediaExtension = (fileName = "") => {
  const extension = String(fileName).split(".").pop()?.toLowerCase();
  return extension || "mp4";
};

 const buildDealerTourVideoKey = (dealer, fileName) =>
  `${DEALER_TOUR_VIDEO_FOLDER}/${dealer._id}/${Date.now()}-${dealer._id}.${getMediaExtension(
    fileName
  )}`;

export const validateDealerTourVideo = ({ contentType, fileSize }) => {
  if (!ALLOWED_TOUR_VIDEO_TYPES.includes(contentType)) {
    throw new ApiError(400, "Only MP4, MOV or WEBM videos are allowed");
  }

  if (!fileSize || Number(fileSize) > DEALER_TOUR_VIDEO_MAX_BYTES) {
    throw new ApiError(400, "Showroom tour video must be 200MB or smaller");
  }
};

const assertDealerTourVideoKey = (dealer, key) => {
  if (!key || !String(key).startsWith(`${DEALER_TOUR_VIDEO_FOLDER}/${dealer._id}/`)) {
    throw new ApiError(400, "Invalid video upload key");
  }
};

const diffDays = (startDate, endDate) =>
  Math.max(1, Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24)));

const getBusinessPlanActivationWindow = ({
  approvedAt,
  durationDays,
  launchOfferEnabled,
  launchOfferFreeMonths,
  launchOfferFirstPurchaseOnly,
  previousPurchaseCount,
}) => {
  const startDate = new Date(approvedAt);
  const baseDays = Number(durationDays || 30);
  let endDate = new Date(startDate);
  endDate.setDate(endDate.getDate() + baseDays);

  const launchOfferApplied =
    Boolean(launchOfferEnabled) &&
    Number(launchOfferFreeMonths || 0) > 0 &&
    (!launchOfferFirstPurchaseOnly || previousPurchaseCount === 0);

  if (launchOfferApplied) {
    endDate = addOfferDays(endDate, getOfferDays(launchOfferFreeMonths));
  }

  return { startDate, endDate, launchOfferApplied };
};

const activateBusinessSubscriptionForApproval = async (dealer, approvedAt) => {
  if (!dealer.subscription) {
    return null;
  }

  const subscription = await DealerSubscription.findById(dealer.subscription);

  if (!subscription) {
    return null;
  }

  if (subscription.status === "ACTIVE" && subscription.startDate && subscription.endDate) {
    return subscription;
  }

  if (!["PENDING_ACTIVATION", "ACTIVE"].includes(subscription.status)) {
    throw new ApiError(400, "Business subscription cannot be activated");
  }

  const previousPurchaseCount = await DealerSubscription.countDocuments({
    dealer: dealer._id,
    _id: { $ne: subscription._id },
    isAddOn: { $ne: true },
  });

  const activationWindow = getBusinessPlanActivationWindow({
    approvedAt,
    durationDays: subscription.durationDaysSnapshot || dealer.selectedPlan?.durationDays,
    launchOfferEnabled: subscription.launchOfferEnabledSnapshot,
    launchOfferFreeMonths: subscription.launchOfferFreeMonthsSnapshot,
    launchOfferFirstPurchaseOnly: subscription.launchOfferFirstPurchaseOnlySnapshot,
    previousPurchaseCount,
  });

  subscription.startDate = activationWindow.startDate;
  subscription.endDate = activationWindow.endDate;
  subscription.activatedAt = activationWindow.startDate;
  subscription.launchOfferApplied = activationWindow.launchOfferApplied;
  subscription.status = "ACTIVE";
  initializeDealerSubscriptionCycle(subscription);

  await subscription.save();

  if (Array.isArray(dealer.addOnSubscriptions) && dealer.addOnSubscriptions.length) {
    await DealerSubscription.updateMany(
      {
        _id: { $in: dealer.addOnSubscriptions },
        status: "PENDING_ACTIVATION",
      },
      {
        $set: {
          startDate: activationWindow.startDate,
          endDate: activationWindow.endDate,
          activatedAt: activationWindow.startDate,
          status: "ACTIVE",
        },
      },
    );
  }

  if (dealer.business?.businessSubscriptionRef) {
    const businessListingSubscription = await UserSubscription.findById(
      dealer.business.businessSubscriptionRef
    );

    if (businessListingSubscription) {
      businessListingSubscription.activatedAt = activationWindow.startDate;
      businessListingSubscription.expiresAt = activationWindow.endDate;
      businessListingSubscription.validityDaysSnapshot = diffDays(
        activationWindow.startDate,
        activationWindow.endDate
      );
      businessListingSubscription.status = "ACTIVE";
      businessListingSubscription.listingsUsed = 0;
      await businessListingSubscription.save();
    }
  }

  return subscription;
};

const isTradeLicenseDocument = (document) =>
  document?.type === TRADE_LICENSE_DOCUMENT_TYPE ||
  document?.name === TRADE_LICENSE_DOCUMENT_NAME ||
  document?.name === "Trade Licence Certificate";

const verifyTradeLicenseDocuments = (dealer) => {
  dealer.documents = (dealer.documents || []).map((document) => {
    if (!isTradeLicenseDocument(document)) return document;

    document.status = "VERIFIED";
    return document;
  });
};

const formatDealerDocument = (document, dealerStatus) => ({
  _id: document._id,
  name: document.name,
  url: document.url,
  key: document.key,
  type: document.type || TRADE_LICENSE_DOCUMENT_TYPE,
  status:
    document.status ||
    (dealerStatus === "APPROVED" ? "VERIFIED" : "PENDING"),
  uploadedAt: document.uploadedAt,
});

const buildTradeLicenseDocumentFromBusiness = (dealer) => {
  const tradeLicenseUrl = dealer?.business?.tradeLicenseUrl;

  if (!tradeLicenseUrl) return null;

  return {
    _id: null,
    name: TRADE_LICENSE_DOCUMENT_NAME,
    url: tradeLicenseUrl,
    key: "",
    type: TRADE_LICENSE_DOCUMENT_TYPE,
    status: dealer?.status === "APPROVED" ? "VERIFIED" : "PENDING",
    uploadedAt: dealer?.updatedAt || dealer?.createdAt || null,
  };
};

const collectResubmitValidationErrors = (dealer) => {
  const errors = {};

  if (!dealer.business?.name?.trim()) {
    errors.name = "Business name is required";
  }

  if (!dealer.business?.category?.trim()) {
    errors.category = "Business category is required";
  }

  if (!dealer.business?.description?.trim()) {
    errors.description = "Business description is required";
  }

  if (!dealer.business?.email?.trim()) {
    errors.email = "Business email is required";
  }

  if (!dealer.business?.phone?.trim()) {
    errors.phone = "Business phone is required";
  }

  if (!dealer.branding?.logoUrl?.trim()) {
    errors.logoName = "Company logo is required";
  }

  if (!dealer.branding?.coverBannerUrl?.trim()) {
    errors.coverName = "Cover banner is required";
  }

  if (!dealer.location?.address?.trim()) {
    errors.address = "Business address is required";
  }

  if (!dealer.location?.country?.trim()) {
    errors.country = "Country is required";
  }

  if (!dealer.location?.state?.trim()) {
    errors.state = "State / Governorate is required";
  }

  if (!dealer.location?.city?.trim()) {
    errors.city = "City is required";
  }

  if (!dealer.selectedPlan?.plan) {
    errors.plan = "A paid subscription plan is required";
  }

  if (!dealer.subscription) {
    errors.subscription = "Paid subscription record is required";
  }

  if (dealer.payment?.status !== "PAID") {
    errors.payment = "Payment must be completed before resubmission";
  }

  return errors;
};

const assertDealerCanResubmit = async (dealer) => {
  const status = String(dealer?.status || "").toUpperCase();

  if (!["REJECTED", "INCOMPLETE"].includes(status)) {
    throw new ApiError(
      409,
      "Only rejected or incomplete dealer applications can be resubmitted"
    );
  }

  const errors = collectResubmitValidationErrors(dealer);

  if (dealer.subscription) {
    const subscription = await DealerSubscription.findById(dealer.subscription);

    if (!subscription) {
      errors.subscription = "Paid subscription record is required";
    } else if (
      !["PENDING_ACTIVATION", "ACTIVE"].includes(subscription.status)
    ) {
      errors.subscription = "Subscription is not eligible for resubmission";
    }
  }

  if (Object.keys(errors).length) {
    const error = new ApiError(
      400,
      "Please complete the required dealer details before resubmitting"
    );
    error.errors = errors;
    throw error;
  }
};

const isApprovedDealer = (dealer) =>
  String(dealer?.status || "").toUpperCase() === "APPROVED";

const normalizeOptionalObjectId = (value) => value || null;

const normalizeObjectIdStrings = (values = []) =>
  Array.from(
    new Set(
      (Array.isArray(values) ? values : [])
        .map((value) => String(value || "").trim())
        .filter((value) => mongoose.Types.ObjectId.isValid(value)),
    ),
  );

const normalizeAdvertisementSelection = (selection = {}) =>
  Object.fromEntries(
    Object.keys(PLAN_AD_BENEFITS).map((category) => [
      category,
      normalizeObjectIdStrings(selection?.[category] || []),
    ]),
  );

const isPersistedMediaUrl = (value) => {
  const url = String(value || "").trim();
  return Boolean(url) && !url.startsWith("blob:");
};

const normalizeDraftBrandingPayload = (branding = {}, currentBranding = {}) => {
  const payload = { ...branding };

  if (!isPersistedMediaUrl(payload.coverBannerUrl) && isPersistedMediaUrl(payload.coverUrl)) {
    payload.coverBannerUrl = payload.coverUrl;
  }

  if ("logoUrl" in payload && !isPersistedMediaUrl(payload.logoUrl)) {
    if (isPersistedMediaUrl(currentBranding?.logoUrl)) {
      delete payload.logoUrl;
    } else {
      payload.logoUrl = "";
    }
  }

  if ("coverBannerUrl" in payload && !isPersistedMediaUrl(payload.coverBannerUrl)) {
    if (isPersistedMediaUrl(currentBranding?.coverBannerUrl)) {
      delete payload.coverBannerUrl;
    } else {
      payload.coverBannerUrl = "";
    }
  }

  delete payload.logoName;
  delete payload.logoPreview;
  delete payload.coverName;
  delete payload.coverPreview;
  delete payload.coverUrl;

  return payload;
};

const normalizeSelectedPlanPayload = (selectedPlan) => {
  if (!selectedPlan || typeof selectedPlan !== "object") return selectedPlan;

  return {
    ...selectedPlan,
    plan: normalizeOptionalObjectId(selectedPlan.plan),
  };
};

const normalizeSelectedAddOnsPayload = (selectedAddOns) => {
  if (!Array.isArray(selectedAddOns)) return [];

  return selectedAddOns
    .map((addOn) => {
      if (!addOn || typeof addOn !== "object") return addOn;

      return {
        ...addOn,
        plan: addOn.plan || addOn.addOn || addOn.planId || null,
      };
    })
    .filter((addOn) => (typeof addOn === "object" ? addOn.plan : addOn));
};

const getPlanBusinessFeatures = async (planId) => {
  if (!planId || !mongoose.Types.ObjectId.isValid(String(planId))) {
    return null;
  }

  const plan = await SubscriptionPlan.findById(planId)
    .select("businessFeatures")
    .lean();

  return plan?.businessFeatures || null;
};

const applyPlanBusinessFeatureLimits = (business = {}, businessFeatures = null) => {
  if (!businessFeatures) return business;

  const nextBusiness = { ...business };

  if (!businessFeatures.websiteLink) {
    nextBusiness.website = "";
  }

  if (!businessFeatures.socialMediaLinks) {
    nextBusiness.instagram = "";
    nextBusiness.twitter = "";
    nextBusiness.facebook = "";
  }

  return nextBusiness;
};

const getBusinessFeatureAccess = (plan = {}) => {
  const businessFeatures = plan?.businessFeatures || {};
  const legacyFeatures = plan?.features || {};

  return {
    websiteLink: Boolean(
      businessFeatures.websiteLink ?? legacyFeatures.websiteLink ?? plan?.websiteLink
    ),
    socialMediaLinks: Boolean(
      businessFeatures.socialMediaLinks ??
        legacyFeatures.socialMediaLinks ??
        plan?.socialMediaLinks
    ),
  };
};

const getDealerBusinessFeatureAccess = async (dealer) => {
  if (!dealer?.subscription) {
    return null;
  }

  const subscription = await DealerSubscription.findById(dealer.subscription)
    .select("status plan")
    .populate({ path: "plan", select: "businessFeatures features websiteLink socialMediaLinks" })
    .lean();

  if (!subscription || !["ACTIVE", "PENDING_ACTIVATION"].includes(subscription.status)) {
    return null;
  }

  return getBusinessFeatureAccess(subscription.plan);
};

const hasActiveFeaturedDealerAddOn = (dealer) => {
  const now = new Date();

  return (dealer?.addOnSubscriptions || []).some(
    (subscription) =>
      subscription?.isAddOn &&
      subscription?.promotionTypeSnapshot === "FEATURED_DEALER" &&
      subscription?.status === "ACTIVE" &&
      (!subscription?.endDate || new Date(subscription.endDate) > now)
  );
};


export const getOrCreateDraft = async (userId) => {
  const userObjectId = new mongoose.Types.ObjectId(userId);

  try {
    const dealer = await Dealer.findOneAndUpdate(
      {
        user: userObjectId,
        isDeleted: { $ne: true },
      },
      {
        $setOnInsert: {
          user: userObjectId,
          status: "DRAFT",
        },
      },
      {
        returnDocument: "after",
        upsert: true,
        setDefaultsOnInsert: true,
      }
    );

    return dealer;
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }

    const existingDealer = await Dealer.findOne({
      user: userObjectId,
    }).select("+isDeleted");

    if (existingDealer && existingDealer.isDeleted) {
      throw new ApiError(
        409,
        "A deleted dealer profile already exists for this user. Please restore it or remove the old dealer record before creating a new profile"
      );
    }

    if (existingDealer) {
      return existingDealer;
    }

    throw error;
  }
};
/*
|--------------------------------------------------------------------------
| Save Complete Draft
|--------------------------------------------------------------------------
*/

export const saveDraft = async (
  userId,
  payload
) => {

  let dealer = await Dealer.findOne({
    user: userId,
    isDeleted: { $ne: true },
  });

  if (!dealer) {
    throw new ApiError(404, "Dealer profile not found");
  }

  const locksPlanAndPayment =
    ["REJECTED", "INCOMPLETE"].includes(
      String(dealer.status || "").toUpperCase()
    ) && dealer.payment?.status === "PAID";

  const selectedPlanId = !locksPlanAndPayment
    ? payload.selectedPlan?.plan || payload.plan?.planId || dealer.selectedPlan?.plan
    : dealer.selectedPlan?.plan;
  const selectedPlanBusinessFeatures = await getPlanBusinessFeatures(selectedPlanId);



  if (payload.business) {
    const businessPayload = applyPlanBusinessFeatureLimits(
      payload.business,
      selectedPlanBusinessFeatures
    );
    delete businessPayload.businessType;

    dealer.business = {
      ...(dealer.business || {}),
      ...businessPayload,
      businessType: "",
    };

  }


  if (payload.branding) {

    dealer.branding = {
      ...(dealer.branding || {}),
      ...normalizeDraftBrandingPayload(payload.branding, dealer.branding)
    };

  }
  if (payload.documents) {

    dealer.documents = payload.documents;

  }




  if (payload.location) {

    dealer.location = {
      ...(dealer.location || {}),
      ...payload.location
    };

  }



  if (payload.hours) {

    dealer.hours =
      payload.hours;

  }



  if (payload.plan && !locksPlanAndPayment) {
    dealer.plan = {
      ...(dealer.plan || {}),
      ...payload.plan,
    };
  }

  if (payload.selectedPlan && !locksPlanAndPayment) {
    dealer.selectedPlan = {
      ...(dealer.selectedPlan || {}),
      ...normalizeSelectedPlanPayload(payload.selectedPlan),
    };
  }

  if (Array.isArray(payload.selectedAddOns) && !locksPlanAndPayment) {
    dealer.selectedAddOns = normalizeSelectedAddOnsPayload(payload.selectedAddOns);
  }

  if (payload.payment && !locksPlanAndPayment) {
    dealer.payment = {
      ...(dealer.payment || {}),
      ...payload.payment,
    };
  }

  if (selectedPlanBusinessFeatures) {
    dealer.business = applyPlanBusinessFeatureLimits(
      dealer.business || {},
      selectedPlanBusinessFeatures
    );
  }



  if (payload.currentStep) {

    dealer.currentStep =
      payload.currentStep;

  }

  await dealer.save();

  return dealer;


};
/*
|--------------------------------------------------------------------------
| Plans
|--------------------------------------------------------------------------
*/

export const getBusinessPagePlans = async (countryIso) => {
  const plans = await SubscriptionPlan.aggregate([
    {
      $match: {
        category: "BUSINESS_PAGE",
        isAddOn: { $ne: true },
        status: "ACTIVE",
      },
    },
    { $sort: { displayOrder: 1, createdAt: 1 } },
    {
      $project: {
        planName: 1,
        category: 1,
        planType: 1,
        pricingGroup: 1,
        applicableCategories: 1,
        description: 1,
        pricingTiers: 1,
        activeListingCount: 1,
        listingLimit: 1,
        listingDuration: 1,
        themeColor: 1,
        maxPhotos: 1,
        maxVideos: 1,
        promotionType: 1,
        minimumActiveVehicles: 1,
        homepageBanner: 1,
        listingBanner: 1,
        smallAdsSpace: 1,
        isAddOn: 1,
        status: 1,
        displayOrder: 1,
        hasVehicleVideo: 1,
        visibility: 1,
        hasFeaturedListing: 1,
        hasAutomaticListingRefresh: 1,
        hasWhatsappPhoneEnquiries: 1,
        requiresAdminApproval: 1,
        features: 1,
        businessFeatures: 1,
        basePrice: 1,
        vatEnabled: 1,
        vatPercentage: 1,
        taxName: 1,
        vatAmount: 1,
        finalPrice: 1,
        isMostPopular: 1,
        launchOfferEnabled: 1,
        launchOfferLabel: 1,
        launchOfferFreeMonths: 1,
        launchOfferFirstPurchaseOnly: 1,
        countryPricing: 1,
      },
    },
  ]);

  return plans.map((plan) => resolvePlanForCountry(plan, countryIso));
};

export const getFeaturedAddOnPlans = async (countryIso) => {
  const plans = await SubscriptionPlan.aggregate([
    {
      $match: {
        category: "BUSINESS_PAGE",
        isAddOn: true,
        promotionType: "FEATURED_DEALER",
        status: "ACTIVE",
      },
    },
    { $sort: { displayOrder: 1, createdAt: 1 } },
    {
      $project: {
        planName: 1,
        category: 1,
        planType: 1,
        pricingGroup: 1,
        applicableCategories: 1,
        description: 1,
        pricingTiers: 1,
        activeListingCount: 1,
        listingLimit: 1,
        listingDuration: 1,
        themeColor: 1,
        maxPhotos: 1,
        maxVideos: 1,
        promotionType: 1,
        minimumActiveVehicles: 1,
        homepageBanner: 1,
        listingBanner: 1,
        smallAdsSpace: 1,
        isAddOn: 1,
        status: 1,
        displayOrder: 1,
        hasVehicleVideo: 1,
        visibility: 1,
        hasFeaturedListing: 1,
        hasAutomaticListingRefresh: 1,
        hasWhatsappPhoneEnquiries: 1,
        requiresAdminApproval: 1,
        features: 1,
        businessFeatures: 1,
        basePrice: 1,
        vatEnabled: 1,
        vatPercentage: 1,
        taxName: 1,
        vatAmount: 1,
        finalPrice: 1,
        isMostPopular: 1,
        launchOfferEnabled: 1,
        launchOfferLabel: 1,
        launchOfferFreeMonths: 1,
        launchOfferFirstPurchaseOnly: 1,
        countryPricing: 1,
      },
    },
  ]);

  return plans.map((plan) => resolvePlanForCountry(plan, countryIso));
};

const getActiveDealerSubscription = async (dealer, session = null) => {
  if (!dealer?.subscription) {
    return null;
  }

  const query = DealerSubscription.findOne({
    _id: dealer.subscription,
    dealer: dealer._id,
    status: "ACTIVE",
    $or: [{ endDate: null }, { endDate: { $gt: new Date() } }],
  });

  return session ? query.session(session) : query;
};

const getRenewableDealerSubscription = async (dealer, session = null) => {
  if (!dealer?.subscription) {
    return null;
  }

  const now = new Date();
  const query = DealerSubscription.findOne({
    _id: dealer.subscription,
    dealer: dealer._id,
    status: { $in: ["ACTIVE", "EXPIRED"] },
    $or: [
      { endDate: null },
      { endDate: { $gt: now } },
      { endDate: { $lte: now } },
      { status: "EXPIRED" },
    ],
  });

  return session ? query.session(session) : query;
};

const assertDealerSubscriptionInRenewalWindow = (subscription) => {
  if (!subscription || !subscription.endDate) {
    return;
  }

  const status = String(subscription.status || "").toUpperCase();
  const endDate = new Date(subscription.endDate);

  if (Number.isNaN(endDate.getTime()) || status === "EXPIRED") {
    return;
  }

  const daysUntilExpiry = Math.ceil((endDate.getTime() - Date.now()) / DAY_MS);

  if (daysUntilExpiry > RENEWAL_WINDOW_DAYS) {
    throw new ApiError(
      400,
      "Renewal is not available yet. You will be able to renew your subscription closer to the expiry date.",
    );
  }
};

const getRenewableListingsQuery = ({ dealer, subscriptionId }) => ({
  dealer: dealer._id,
  owner: dealer.user,
  listingSource: LISTING_SOURCES.DEALER_BUSINESS,
  dealerSubscriptionUsed: subscriptionId,
  status: { $in: RENEWAL_LISTING_STATUSES },
  isDeleted: false,
});

const getRenewableAdvertisementsQuery = ({ userId, subscriptionId }) => ({
  createdByUser: userId,
  dealerSubscription: subscriptionId,
  paymentMethod: "DEALER_PLAN",
  paymentStatus: "PAID",
  status: { $in: RENEWAL_AD_STATUSES },
  isDeleted: false,
});

const getPlanAdLimit = (plan, category) => {
  const config = PLAN_AD_BENEFITS[category];
  return Number(plan?.[config.planField] || 0);
};

const buildRenewalSummary = ({ plan, selectedListingIds, selectedAdvertisementIdsByType }) => {
  const listingLimit = Number(plan.activeListingCount || 0);
  const listingsContinuing = selectedListingIds.length;
  const advertisementsContinuing = Object.fromEntries(
    Object.entries(PLAN_AD_BENEFITS).map(([category, config]) => [
      category,
      {
        label: config.label,
        continuing: selectedAdvertisementIdsByType[category]?.length || 0,
        available: Math.max(
          getPlanAdLimit(plan, category) -
            (selectedAdvertisementIdsByType[category]?.length || 0),
          0,
        ),
        included: getPlanAdLimit(plan, category),
      },
    ]),
  );

  return {
    newPackage: plan.planName,
    listingsContinuing,
    newListingSpacesAvailable: Math.max(listingLimit - listingsContinuing, 0),
    listingAllowance: listingLimit,
    advertisementsContinuing,
  };
};

export const getRenewalReview = async (userId, planId) => {
  if (!mongoose.Types.ObjectId.isValid(planId)) {
    throw new ApiError(400, "Valid planId is required");
  }

  const dealer = await Dealer.findOne({
    user: userId,
    status: "APPROVED",
    isDeleted: { $ne: true },
  }).populate("subscription");

  if (!dealer) {
    throw new ApiError(404, "Approved dealer profile not found");
  }

  const currentSubscription = await getRenewableDealerSubscription(dealer);

  if (!currentSubscription) {
    throw new ApiError(400, "No dealer subscription is available for renewal");
  }

  assertDealerSubscriptionInRenewalWindow(currentSubscription);

  const plan = await SubscriptionPlan.findById(planId);
  const user = await User.findById(userId).select("countryIso countryCode");

  if (!plan) {
    throw new ApiError(404, "Plan not found");
  }

  const resolvedPlan = assertPlanCountryActiveForUser({ plan, user });

  const [listings, advertisements] = await Promise.all([
    VehicleListing.find(
      getRenewableListingsQuery({
        dealer,
        subscriptionId: currentSubscription._id,
      }),
    )
      .select("_id listingId vehicleInfo.title status media.featuredImage.url expiresAt")
      .sort({ createdAt: -1 })
      .lean(),
    Advertisement.find(
      getRenewableAdvertisementsQuery({
        userId,
        subscriptionId: currentSubscription._id,
      }),
    )
      .select("_id advertisementId name category status startsAt endsAt planBenefitType creatives details")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const advertisementsByType = Object.fromEntries(
    Object.entries(PLAN_AD_BENEFITS).map(([category, config]) => [
      category,
      {
        label: config.label,
        included: getPlanAdLimit(resolvedPlan, category),
        items: advertisements.filter((advertisement) => advertisement.category === category),
      },
    ]),
  );

  return {
    currentPackage: currentSubscription.planNameSnapshot,
    currentSubscription: {
      _id: currentSubscription._id,
      endDate: currentSubscription.endDate,
    },
    newPackage: {
      _id: resolvedPlan._id,
      planName: resolvedPlan.planName,
      activeListingCount: Number(resolvedPlan.activeListingCount || 0),
      homepageBanner: Number(resolvedPlan.homepageBanner || 0),
      listingBanner: Number(resolvedPlan.listingBanner || 0),
      smallAdsSpace: Number(resolvedPlan.smallAdsSpace || 0),
    },
    listings,
    advertisementsByType,
  };
};

const assertRenewalSelection = async ({
  dealer,
  plan,
  renewalMode,
  selectedListingIds,
  selectedAdvertisementIdsByType,
}) => {
  const activeSubscription = await getRenewableDealerSubscription(dealer);
  const isRenewal = Boolean(
    renewalMode &&
      String(dealer.status || "").toUpperCase() === "APPROVED" &&
      activeSubscription,
  );

  const normalizedListingIds = normalizeObjectIdStrings(selectedListingIds);
  const normalizedAdIdsByType = normalizeAdvertisementSelection(
    selectedAdvertisementIdsByType,
  );

  if (!isRenewal) {
    return {
      isRenewal: false,
      previousSubscription: null,
      selectedListingIds: [],
      selectedAdvertisementIdsByType: normalizeAdvertisementSelection({}),
    };
  }

  assertDealerSubscriptionInRenewalWindow(activeSubscription);

  const listingLimit = Number(plan.activeListingCount || 0);

  if (normalizedListingIds.length > listingLimit) {
    throw new ApiError(
      400,
      `Please select up to ${listingLimit} listings to continue with the new package`,
    );
  }

  const validListingCount = normalizedListingIds.length
    ? await VehicleListing.countDocuments({
        ...getRenewableListingsQuery({
          dealer,
          subscriptionId: activeSubscription._id,
        }),
        _id: { $in: normalizedListingIds },
      })
    : 0;

  if (validListingCount !== normalizedListingIds.length) {
    throw new ApiError(400, "One or more selected listings cannot be renewed");
  }

  for (const [category, selectedIds] of Object.entries(normalizedAdIdsByType)) {
    const adLimit = getPlanAdLimit(plan, category);

    if (selectedIds.length > adLimit) {
      throw new ApiError(
        400,
        `Please select up to ${adLimit} ${PLAN_AD_BENEFITS[category].label} advertisements`,
      );
    }

    const validAdCount = selectedIds.length
      ? await Advertisement.countDocuments({
          ...getRenewableAdvertisementsQuery({
            userId: dealer.user,
            subscriptionId: activeSubscription._id,
          }),
          _id: { $in: selectedIds },
          category,
        })
      : 0;

    if (validAdCount !== selectedIds.length) {
      throw new ApiError(400, "One or more selected advertisements cannot be renewed");
    }
  }

  return {
    isRenewal: true,
    previousSubscription: activeSubscription._id,
    selectedListingIds: normalizedListingIds,
    selectedAdvertisementIdsByType: normalizedAdIdsByType,
    summary: buildRenewalSummary({
      plan,
      selectedListingIds: normalizedListingIds,
      selectedAdvertisementIdsByType: normalizedAdIdsByType,
    }),
  };
};

/*
|--------------------------------------------------------------------------
| Submit Plan
|--------------------------------------------------------------------------
*/

export const submitPlan = async (
  dealerId,
  userId,
  planId,
  durationDays,
  addOnPlanIds = [],
  renewalOptions = {},
) => {

  const plan = await SubscriptionPlan.findById(planId);
  const user = await User.findById(userId).select("countryIso countryCode");

  if (!plan) {
    throw new ApiError(404, "Plan not found");
  }

  if (!user) {
    throw new ApiError(404, "User not found");
  }

  const resolvedPlan = assertPlanCountryActiveForUser({ plan, user });

  const tier = resolvedPlan.pricingTiers.find(
    (item) => item.durationDays === durationDays
  );

  if (!tier) {
    throw new ApiError(400, "Invalid duration selected");
  }

  const selectedAmount = Number(tier.finalPrice ?? resolvedPlan.finalPrice ?? tier.price ?? 0);
  const addOnPlans = addOnPlanIds.length
    ? await SubscriptionPlan.find({
        _id: { $in: addOnPlanIds },
        category: "BUSINESS_PAGE",
        isAddOn: true,
        promotionType: "FEATURED_DEALER",
        status: "ACTIVE",
      })
    : [];

  const resolvedAddOnPlans = addOnPlans.map((addOnPlan) =>
    assertPlanCountryActiveForUser({ plan: addOnPlan, user })
  );

  if (resolvedAddOnPlans.length !== addOnPlanIds.length) {
    throw new ApiError(400, "Invalid business add-on selected");
  }

  const dealer = await Dealer.findOne({
    _id: dealerId,
    user: userId,
    isDeleted: { $ne: true },
  });

  if (!dealer) {
    throw new ApiError(404, "Dealer draft not found");
  }

  if (
    ["REJECTED", "INCOMPLETE"].includes(String(dealer.status || "").toUpperCase()) &&
    dealer.payment?.status === "PAID"
  ) {
    throw new ApiError(
      409,
      "Plan cannot be changed after payment. Please resubmit your application."
    );
  }

  const renewalSelection = await assertRenewalSelection({
    dealer,
    plan: resolvedPlan,
    renewalMode: renewalOptions.renewalMode,
    selectedListingIds: renewalOptions.selectedListingIds,
    selectedAdvertisementIdsByType: renewalOptions.selectedAdvertisementIdsByType,
  });

  dealer.selectedPlan = {
    plan: plan._id,
    planNameSnapshot: plan.planName,
    durationDays: tier.durationDays,
    amount: selectedAmount,
    themeColor: plan.themeColor || "",
  };
  dealer.pendingRenewal = renewalSelection;
  dealer.selectedAddOns = resolvedAddOnPlans.map((addOnPlan) => {
    const addOnTier = addOnPlan.pricingTiers?.[0] || {};

    return {
      plan: addOnPlan._id,
      planNameSnapshot: addOnPlan.planName,
      durationDays: addOnTier.durationDays || tier.durationDays,
      amount: Number(addOnTier.finalPrice ?? addOnPlan.finalPrice ?? addOnTier.price ?? 0),
      promotionType: addOnPlan.promotionType,
    };
  });

  dealer.currentStep = 7;

  await dealer.save();

  return {
    dealer,
    pricing: {
      base: Number(tier.basePrice ?? plan.basePrice ?? tier.price ?? 0),
      vatEnabled: Boolean(tier.vatEnabled ?? plan.vatEnabled),
      vatPercentage: Number(tier.vatPercentage ?? plan.vatPercentage ?? 0),
      taxName: String(tier.taxName ?? resolvedPlan.taxName ?? plan.taxName ?? "VAT").trim() || "VAT",
      vatAmount: Number(tier.vatAmount ?? plan.vatAmount ?? 0),
      total: selectedAmount,
      durationDays: tier.durationDays,
    },
    renewal: renewalSelection,
  };

};


/*
|--------------------------------------------------------------------------
| Payment
|--------------------------------------------------------------------------
*/

export const processPayment = async (
  dealerId,
  userId,
  paymentMethod
) => {

  const dealer = await Dealer.findOne({
    _id: dealerId,
    user: userId,
    isDeleted: { $ne: true },
  });


  if (!dealer) {
    throw new ApiError(
      404,
      "Dealer profile not found"
    );
  }



  // Prevent duplicate submission
  if (dealer.status === "PENDING_VERIFICATION") {

    throw new ApiError(
      409,
      "Dealer profile has already been submitted."
    );

  }

  if (
    ["REJECTED", "INCOMPLETE"].includes(String(dealer.status || "").toUpperCase()) &&
    dealer.payment?.status === "PAID"
  ) {
    throw new ApiError(
      409,
      "Payment is already completed. Please resubmit your application."
    );
  }



  if (!dealer.selectedPlan?.plan) {

    throw new ApiError(
      400,
      "No plan selected"
    );

  }


  return initiateDealerSubscriptionPaymentService({
    dealerId,
    userId,
    paymentMethod,
  });


  const startDate = new Date();


  const endDate = new Date(startDate);


  endDate.setDate(
    endDate.getDate() +
    dealer.selectedPlan.durationDays
  );
  const subscription =
    await DealerSubscription.create({

      subId: `SUB-${Date.now()}`,

      dealer: dealer._id,

      plan: dealer.selectedPlan.plan,

      planNameSnapshot:
        dealer.selectedPlan.planNameSnapshot,

      startDate,

      endDate,

      amount:
        dealer.selectedPlan.amount,

      status: "ACTIVE",

    });

  // Auto-provision a matching UserSubscription (category BULK_LISTING)
  // so this same "Business" plan purchase also grants real vehicle
  // listing rights through the existing, already-tested listing
  // engine — without touching or duplicating anything there.
  const planDoc = await SubscriptionPlan.findById(dealer.selectedPlan.plan);

  const existingBulkSubscription = await UserSubscription.findOne({
    user: userId,
    plan: dealer.selectedPlan.plan,
    category: "BULK_LISTING",
    subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
    dealer: dealer._id,
    status: "ACTIVE",
  });

  if (!existingBulkSubscription && planDoc) {
    const newBusinessSubscription = await UserSubscription.create({
      user: userId,
      plan: planDoc._id,
      category: "BULK_LISTING",
      subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
      dealer: dealer._id,
      dealerSubscription: subscription._id,
      isAddOn: false,
      planNameSnapshot: planDoc.planName,
      listingDurationSnapshot: planDoc.listingDuration,
      maxPhotosSnapshot: DEALER_LISTING_MAX_PHOTOS,
      maxVideosSnapshot: DEALER_LISTING_MAX_VIDEOS,
      activeListingCountSnapshot: planDoc.activeListingCount,
      homepageBannerSnapshot: planDoc.homepageBanner,
      listingBannerSnapshot: planDoc.listingBanner,
      smallAdsSpaceSnapshot: planDoc.smallAdsSpace,
      featuresSnapshot: planDoc.features,
      pricePaid: dealer.selectedPlan.amount,
      paymentReference: `DEALER-${subscription.subId}`,
      activatedAt: subscription.cycleStartDate || subscription.startDate,
      expiresAt: subscription.endDate,
      validityDaysSnapshot: diffDays(subscription.startDate, subscription.endDate),
      status: "ACTIVE",
    });
    dealer.business.businessSubscriptionRef = newBusinessSubscription._id;
  } else if (existingBulkSubscription) {
    dealer.business.businessSubscriptionRef = existingBulkSubscription._id;
  }

  /*
  |--------------------------------------------------------------------------
  | Generate Dealer Application ID
  |--------------------------------------------------------------------------
  */

  if (!dealer.appId) {


    const lastDealer =
      await Dealer.findOne({
        appId: {
          $exists: true,
          $ne: null,
        },
      })
        .sort({
          createdAt: -1,
        });



    let nextNumber = 3001;



    if (lastDealer?.appId) {


      const lastNumber =
        Number(
          lastDealer.appId.replace(
            "APP-",
            ""
          )
        );


      if (!Number.isNaN(lastNumber)) {

        nextNumber =
          lastNumber + 1;

      }

    }



    dealer.appId =
      `APP-${nextNumber}`;

  }




  /*
  |--------------------------------------------------------------------------
  | Update Dealer Status
  |--------------------------------------------------------------------------
  */


  dealer.subscription =
    subscription._id;


  dealer.status =
    "PENDING_VERIFICATION";


  dealer.currentStep =
    9;




  dealer.payment = {

    ...(dealer.payment || {}),

    paymentMethod,

    status:
      "PAID",

  };



  await dealer.save();





  /*
  |--------------------------------------------------------------------------
  | Update User Dealer Profile
  |--------------------------------------------------------------------------
  */


  await User.findByIdAndUpdate(
    userId,
    {

      accountType:
        "DEALER",

      dealer:
        dealer._id,

      "dealerProfile.businessName":
        dealer.business?.name || "",

      "dealerProfile.tradeLicenseDocumentUrl": dealer.business?.tradeLicenseUrl || "",

    }
  );

  await notifySafely(
    () => sendBusinessProfileSubmittedNotification({ dealerId: dealer._id }),
    "notification:business:submitted"
  );



  return {

    dealer,

    subscription,

  };

};

export const resubmitApplication = async (userId) => {
  const dealer = await Dealer.findOne({
    user: userId,
    isDeleted: { $ne: true },
  });

  if (!dealer) {
    throw new ApiError(404, "Dealer profile not found");
  }

  await assertDealerCanResubmit(dealer);

  dealer.status = "PENDING_VERIFICATION";
  dealer.currentStep = 9;
  dealer.submittedAt = new Date();
  dealer.isPublished = false;

  await dealer.save();

  await notifySafely(
    () => sendBusinessProfileSubmittedNotification({ dealerId: dealer._id }),
    "notification:business:resubmitted"
  );

  return dealer;
};


/*
|--------------------------------------------------------------------------
| Status
|--------------------------------------------------------------------------
*/

export const getStatus = async (userId) => {
  const dealer = await Dealer.findOne({
    user: userId,
    isDeleted: { $ne: true },
  })
    .sort({
      createdAt: -1,
    })
    .populate({
      path: "subscription",
      populate: {
        path: "plan",
        select: "themeColor",
      },
    })
    .populate("addOnSubscriptions")
    .populate("business.businessSubscriptionRef");

  const dealerPayload = dealer?.toObject ? dealer.toObject() : dealer;

  if (dealerPayload?.subscription) {
    dealerPayload.subscription = {
      ...dealerPayload.subscription,
      ...buildDealerSubscriptionDisplayMeta(dealerPayload.subscription),
    };
  }

  if (dealerPayload) {
    dealerPayload.isFeaturedDealer = hasActiveFeaturedDealerAddOn(dealerPayload);
  }

  return {
    status: dealer?.status || null,
    dealer: dealerPayload || null,
  };
};

/*
|--------------------------------------------------------------------------
| Admin: Verification Queue
|--------------------------------------------------------------------------
*/

export const getStats = async () => {
  const [pending, approved, rejected] = await Promise.all([
    Dealer.countDocuments({
      $or: [
        { status: "PENDING_VERIFICATION" },
        { "pendingProfileChanges.changes": { $exists: true, $ne: null } },
      ],
    }),
    Dealer.countDocuments({ status: "APPROVED" }),
    Dealer.countDocuments({ status: "REJECTED" }),
  ]);
  return { pending, approved, rejected };
};

export const getAllForAdmin = async ({ status, country, sort = "-createdAt" }) => {
  const filter = { status: { $ne: "DRAFT" } };
  if (status === "PENDING_VERIFICATION") {
    filter.$or = [
      { status: "PENDING_VERIFICATION" },
      { "pendingProfileChanges.changes": { $exists: true, $ne: null } },
    ];
  } else if (status) {
    filter.status = status;
  }
  if (country) filter["location.country"] = country;
  return Dealer.find(filter)
    .populate("user", "fullname fullName email phone")
    .populate("subscription")
    .sort(sort);
};

export const getByIdForAdmin = async (id) => {
  const dealer = await Dealer.findById(id)
    .populate("user", "fullName email phone")
    .populate("subscription")
    .populate("addOnSubscriptions");

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  return dealer;
};

export const updateReviewStatus = async (id, status, adminUserId, { reason, note } = {}) => {
  const dealer = await Dealer.findById(id);
  if (!dealer) throw new ApiError(404, "Dealer not found");

  const reviewedAt = new Date();
  const wasApproved = isApprovedDealer(dealer);
  const isProfileChangeReview = Boolean(dealer.pendingProfileChanges);

  if (status === "APPROVED" && !wasApproved && !dealer.pendingProfileChanges) {
    await activateBusinessSubscriptionForApproval(dealer, reviewedAt);
  }

  if (status === "APPROVED" && dealer.pendingProfileChanges?.changes) {
    const changes = dealer.pendingProfileChanges.changes;

    dealer.business = {
      ...(dealer.business || {}),
      ...(changes.businessName !== undefined && { name: changes.businessName }),
      ...(changes.phone !== undefined && { phone: changes.phone }),
      ...(changes.email !== undefined && { email: changes.email }),
    };

    if (changes.ownerName !== undefined) {
      await User.findByIdAndUpdate(dealer.user, { fullName: changes.ownerName });
    }

    dealer.pendingProfileChanges = null;
  }

  if (["REJECTED", "INCOMPLETE"].includes(status) && dealer.pendingProfileChanges) {
    dealer.pendingProfileChanges = null;
  }

  dealer.status =
    isProfileChangeReview && ["REJECTED", "INCOMPLETE"].includes(status)
      ? "APPROVED"
      : status;
  dealer.adminReview = {
    reviewedBy: adminUserId,
    reviewedAt,
    reason: reason ?? dealer.adminReview?.reason ?? "",
    note: note ?? dealer.adminReview?.note ?? "",
  };
  dealer.isPublished = dealer.status === "APPROVED";

  if (status === "APPROVED") {
    verifyTradeLicenseDocuments(dealer);
  }

  await dealer.save();

  if (status === "APPROVED") {
    await User.findByIdAndUpdate(dealer.user, {
      accountType: "DEALER",
      "dealerProfile.dealer": dealer._id,
      "dealerProfile.businessName": dealer.business?.name || "",
      "dealerProfile.tradeLicenseDocumentUrl": dealer.business?.tradeLicenseUrl || "",
    });
  }

  if (["APPROVED", "REJECTED", "INCOMPLETE"].includes(status)) {
    await notifySafely(
      () =>
        sendDealerVerificationNotification({
          dealerId: dealer._id,
          status,
          reason: note || reason || "",
        }),
      "notification:business:review"
    );
  }

  return dealer;
};

/*
|--------------------------------------------------------------------------
| Format helpers
|--------------------------------------------------------------------------
*/

export const formatMonthYear = (date) => {
  if (!date) return "";
  return new Date(date).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  });
};

const formatLocation = (location) => {
  if (!location) return "";
  return [location.city, location.address].filter(Boolean).join(", ");
};

// Dealer schema stores each day individually (mon..sun); WorkingHoursCard
// expects a grouped array: Sun–Thu / Friday / Saturday.
const formatWorkingHours = (hours) => {
  if (!hours) {
    return [
      { key: "sun_thu", closed: true, opens: "", closes: "" },
      { key: "fri", closed: true, opens: "", closes: "" },
      { key: "sat", closed: true, opens: "", closes: "" },
    ];
  }

  const sunThuDays = ["sun", "mon", "tue", "wed", "thu"];
  // Use the first open day in the Sun–Thu range as the representative
  // hours (dealers typically run the same hours across those days).
  const representative =
    sunThuDays.map((d) => hours[d]).find((d) => d?.open) || hours.mon || {};

  return [
    {
      key: "sun_thu",
      closed: !sunThuDays.some((d) => hours[d]?.open),
      opens: representative.opens || "",
      closes: representative.closes || "",
    },
    {
      key: "fri",
      closed: !hours.fri?.open,
      opens: hours.fri?.opens || "",
      closes: hours.fri?.closes || "",
    },
    {
      key: "sat",
      closed: !hours.sat?.open,
      opens: hours.sat?.opens || "",
      closes: hours.sat?.closes || "",
    },
  ];
};

/*
|--------------------------------------------------------------------------
| Get Profile
|--------------------------------------------------------------------------
| Flattens the nested Dealer schema + User fields into the shape the
| frontend (ProfilePage / BusinessInfoCard / WorkingHoursCard) expects.
| Returns null if the dealer hasn't completed onboarding yet (still DRAFT
| with no business name) — the frontend shows a "Complete your profile"
| form in that case.
*/

export const getProfile = async (userId) => {
  const dealer = await Dealer.findOne({
    user: userId,
    isDeleted: { $ne: true },
  })
    .populate("user", "fullName email phone")
    .populate({
      path: "subscription",
      populate: {
        path: "plan",
      },
    })
    .populate("addOnSubscriptions");
  if (!dealer) {
    throw new ApiError(404, "Dealer profile not found");
  }

  const [listingsCount, leadsCount, listingCountries] = await Promise.all([
    VehicleListing.countDocuments({
      owner: userId,
      isDeleted: false,
      status: { $ne: "DRAFT" },
    }),
    Lead.countDocuments({
      $or: [{ sellerId: userId }, { dealerId: dealer._id }],
    }),
    VehicleListing.distinct("location.country", {
      owner: userId,
      isDeleted: false,
      "location.country": { $nin: [null, ""] },
    }),
  ]);
  // Country offices are only offered to dealers selling in several countries
  // (e.g. AutoMax UAE + KSA) or who already added offices; others see no change.
  const officesEnabled = (dealer.offices || []).length > 0 || listingCountries.length > 1;

  const documents = (dealer.documents || []).map((document) =>
    formatDealerDocument(document, dealer.status)
  );
  const tradeLicenseDocument =
    documents.find(isTradeLicenseDocument) ||
    buildTradeLicenseDocumentFromBusiness(dealer);

  if (
    tradeLicenseDocument &&
    !documents.some(isTradeLicenseDocument)
  ) {
    documents.push(tradeLicenseDocument);
  }

  const planFeatures = dealer.subscription?.plan
    ? getBusinessFeatureAccess(dealer.subscription.plan)
    : {
        websiteLink: true,
        socialMediaLinks: true,
      };

  return {
    _id: dealer._id,
    status: dealer.status,
    businessName: dealer.business?.name || "",

    ownerName:
      dealer.user?.fullName || "",

    phone:
      dealer.business?.phone ||
      dealer.user?.phone ||
      "",

    email:
      dealer.business?.email ||
      dealer.user?.email ||
      "",

    category:
      dealer.business?.category || "",

    vehicleCategories:
      dealer.business?.vehicleCategories || [],

    vehicleBrands:
      dealer.business?.vehicleBrands || [],

    description:
      dealer.business?.description || "",

    establishedYear:
      dealer.business?.establishedYear || null,

    whatsapp:
      dealer.business?.whatsapp || "",

    instagram:
      dealer.business?.instagram || "",

    twitter:
      dealer.business?.twitter || "",

    facebook:
      dealer.business?.facebook || "",

    location: [
      dealer.location?.address,
      dealer.location?.city,
      dealer.location?.country,
    ]
      .filter(Boolean)
      .join(", "),

    website:
      dealer.business?.website || "",

    address:
      dealer.location?.address || "",

    country:
      dealer.location?.country || "",

    state:
      dealer.location?.state || "",

    city:
      dealer.location?.city || "",

    mapsLink:
      dealer.location?.mapsLink || "",

    lat:
      dealer.location?.lat ?? null,

    lng:
      dealer.location?.lng ?? null,

    officesEnabled,

    offices: (dealer.offices || []).map((office) => ({
      _id: office._id,
      country: office.country || "",
      city: office.city || "",
      address: office.address || "",
      mapsLink: office.mapsLink || "",
      phone: office.phone || "",
      whatsapp: office.whatsapp || "",
      email: office.email || "",
    })),

    tier:
      dealer.subscription?.planNameSnapshot ||
      dealer.selectedPlan?.planNameSnapshot ||
      "",

    themeColor:
      dealer.subscription?.plan?.themeColor ||
      dealer.selectedPlan?.themeColor ||
      "",

    subscription: dealer.subscription
      ? {
          _id: dealer.subscription._id,
          planNameSnapshot: dealer.subscription.planNameSnapshot,
          startDate: dealer.subscription.startDate,
          endDate: dealer.subscription.endDate,
          status: dealer.subscription.status,
          themeColor: dealer.subscription.plan?.themeColor || "",
          businessFeatures: planFeatures,
          maxPhotos:
            dealer.subscription.maxPhotosSnapshot ??
            dealer.subscription.plan?.maxPhotos ??
            null,
          maxVideos:
            dealer.subscription.maxVideosSnapshot ??
            dealer.subscription.plan?.maxVideos ??
            null,
          ...buildDealerSubscriptionDisplayMeta(dealer.subscription),
        }
      : null,

    planFeatures,

    memberSince: new Date(
      dealer.createdAt
    ).toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
    }),

    listingsCount,

    leadsCount,

    isVerified:
      dealer.status === "APPROVED",

    isFeaturedDealer: hasActiveFeaturedDealerAddOn(dealer),

    logoUrl:
      dealer.branding?.logoUrl || "",

    coverBannerUrl:
      dealer.branding?.coverBannerUrl || "",

    showroomGallery:
      dealer.branding?.showroomGallery || [],

    showroomTourVideo:
      dealer.branding?.showroomTourVideo || null,

    documents,

    tradeLicenseDocument,

    workingHours:
      dealer.hours,

    locks: {
      businessName: isApprovedDealer(dealer),
      phone: isApprovedDealer(dealer),
      tradeLicenseCertificate: isApprovedDealer(dealer),
    },
  };
};

/*
|--------------------------------------------------------------------------
| Update Profile
|--------------------------------------------------------------------------
| Accepts the flat shape the frontend's "Complete Your Profile" form
| submits and writes it back into the nested Dealer schema + User.fullName.
*/

export const updateProfile = async (userId, payload) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer profile not found");
  }

  const requestedWebsite = payload.website !== undefined && String(payload.website || "").trim();
  const requestedSocialMedia = ["instagram", "twitter", "facebook"].some(
    (field) => payload[field] !== undefined && String(payload[field] || "").trim()
  );

  if (requestedWebsite || requestedSocialMedia) {
    const businessFeatureAccess = await getDealerBusinessFeatureAccess(dealer);

    if (requestedWebsite && businessFeatureAccess?.websiteLink === false) {
      throw new ApiError(
        403,
        "Your business package does not include a website link"
      );
    }

    if (requestedSocialMedia && businessFeatureAccess?.socialMediaLinks === false) {
      throw new ApiError(
        403,
        "Your business package does not include social media links"
      );
    }
  }

  if (isApprovedDealer(dealer) || dealer.pendingProfileChanges?.changes) {
    const user = payload.ownerName !== undefined
      ? await User.findById(userId).select("fullName").lean()
      : null;
    const changesBusinessName =
      payload.businessName !== undefined &&
      payload.businessName !== dealer.business?.name;
    const changesPhone =
      payload.phone !== undefined &&
      payload.phone !== dealer.business?.phone;
    const changesEmail =
      payload.email !== undefined &&
      payload.email !== dealer.business?.email;
    const changesOwnerName =
      payload.ownerName !== undefined &&
      payload.ownerName !== user?.fullName;
    const pendingChanges = {};

    if (changesBusinessName) pendingChanges.businessName = payload.businessName;
    if (changesPhone) pendingChanges.phone = payload.phone;
    if (changesEmail) pendingChanges.email = payload.email;
    if (changesOwnerName) pendingChanges.ownerName = payload.ownerName;

    if (Object.keys(pendingChanges).length) {
      dealer.pendingProfileChanges = {
        changes: {
          ...(dealer.pendingProfileChanges?.changes || {}),
          ...pendingChanges,
        },
        requestedAt: dealer.pendingProfileChanges?.requestedAt || new Date(),
      };
      dealer.adminReview = {
        ...(dealer.adminReview || {}),
        reason: "PROFILE_CHANGE_REQUEST",
        note: "Sensitive dealer profile changes submitted for approval",
      };

      delete payload.businessName;
      delete payload.phone;
      delete payload.email;
      delete payload.ownerName;
    }

  }

  dealer.business = {
    ...(dealer.business || {}),
    ...(!isApprovedDealer(dealer) &&
      payload.businessName !== undefined && { name: payload.businessName }),
    ...(!isApprovedDealer(dealer) &&
      payload.phone !== undefined && { phone: payload.phone }),
    ...(payload.category !== undefined && { category: payload.category }),
    ...(payload.vehicleCategories !== undefined && { vehicleCategories: payload.vehicleCategories }),
    ...(payload.vehicleBrands !== undefined && { vehicleBrands: payload.vehicleBrands }),
    ...(payload.description !== undefined && { description: payload.description }),
    ...(payload.establishedYear !== undefined && { establishedYear: payload.establishedYear }),
    ...(payload.email !== undefined && { email: payload.email }),
    ...(payload.whatsapp !== undefined && { whatsapp: payload.whatsapp }),
    ...(payload.website !== undefined && { website: payload.website }),
    ...(payload.instagram !== undefined && { instagram: payload.instagram }),
    ...(payload.twitter !== undefined && { twitter: payload.twitter }),
    ...(payload.facebook !== undefined && { facebook: payload.facebook }),
  };

  if (
    payload.location !== undefined ||
    payload.address !== undefined ||
    payload.country !== undefined ||
    payload.state !== undefined ||
    payload.city !== undefined ||
    payload.mapsLink !== undefined ||
    payload.lat !== undefined ||
    payload.lng !== undefined
  ) {
    dealer.location = {
      ...(dealer.location || {}),
      ...(payload.address !== undefined && { address: payload.address }),
      ...(payload.location !== undefined && { address: payload.location }),
      ...(payload.country !== undefined && { country: payload.country }),
      ...(payload.state !== undefined && { state: payload.state }),
      ...(payload.city !== undefined && { city: payload.city }),
      ...(payload.mapsLink !== undefined && { mapsLink: payload.mapsLink }),
      ...(payload.lat !== undefined && { lat: payload.lat }),
      ...(payload.lng !== undefined && { lng: payload.lng }),
    };
  }

  if (payload.hours !== undefined) {
    dealer.hours = payload.hours;
  }

  if (payload.offices !== undefined) {
    dealer.offices = payload.offices;
  }

  await dealer.save();

  if (payload.ownerName !== undefined) {
    await User.findByIdAndUpdate(userId, {
      fullName: payload.ownerName,
      "dealerProfile.businessName": dealer.business?.name || "",
    });
  }

  return getProfile(userId);
};
/*
|--------------------------------------------------------------------------
| Get Active Dealer Subscription
|--------------------------------------------------------------------------
*/

/*
|--------------------------------------------------------------------------
| Get Active Dealer Subscription
|--------------------------------------------------------------------------
*/

/*
|--------------------------------------------------------------------------
| Get Active Dealer Subscription
|--------------------------------------------------------------------------
*/

/*
|--------------------------------------------------------------------------
| Get Active Dealer Subscription
|--------------------------------------------------------------------------
*/

export const getSubscription = async (userId) => {
  const dealer = await Dealer.findOne({
    user: userId,
    isDeleted: { $ne: true },
  }).populate({
    path: "subscription",
    populate: {
      path: "plan",
    },
  });

  if (!dealer) {
    throw new ApiError(404, "Dealer profile not found");
  }

  if (!dealer.subscription) {
    return null;
  }

  const subscription = dealer.subscription;

  const startDate = subscription.startDate ? new Date(subscription.startDate) : null;
  const endDate = subscription.endDate ? new Date(subscription.endDate) : null;
  const displayMeta = buildDealerSubscriptionDisplayMeta(subscription);

  if (!startDate || !endDate) {
    return {
      _id: subscription._id,
      plan: subscription.plan,
      planId: subscription.plan?._id,
      name: subscription.planNameSnapshot || subscription.plan?.planName,
      planNameSnapshot: subscription.planNameSnapshot,
      amount: subscription.amount,
      startDate,
      endDate,
      expiresOn: "Starts after approval",
      ...displayMeta,
      status: subscription.status,
      launchOfferApplied: subscription.launchOfferApplied,
      launchOfferLabel: subscription.launchOfferLabelSnapshot || "Launch Offer",
      launchOfferFreeMonths: subscription.launchOfferFreeMonthsSnapshot || 0,
      homepageBanner:
        subscription.homepageBannerSnapshot ?? subscription.plan?.homepageBanner ?? null,
      listingBanner:
        subscription.listingBannerSnapshot ?? subscription.plan?.listingBanner ?? null,
      smallAdsSpace:
        subscription.smallAdsSpaceSnapshot ?? subscription.plan?.smallAdsSpace ?? null,
      features: subscription.plan?.features || [],
      pricingTiers: subscription.plan?.pricingTiers || [],
    };
  }

  return {
    _id: subscription._id,

    plan: subscription.plan,

    planId: subscription.plan?._id,

    name:
      subscription.planNameSnapshot ||
      subscription.plan?.planName,

    planNameSnapshot:
      subscription.planNameSnapshot,

    amount: subscription.amount,

    startDate,

    endDate,

    expiresOn: endDate.toLocaleDateString(),

    ...displayMeta,

    status: subscription.status,

    launchOfferApplied: subscription.launchOfferApplied,
    launchOfferLabel: subscription.launchOfferLabelSnapshot || "Launch Offer",

    launchOfferFreeMonths:
      subscription.launchOfferApplied ? subscription.launchOfferFreeMonthsSnapshot || 0 : 0,

    homepageBanner:
      subscription.homepageBannerSnapshot ?? subscription.plan?.homepageBanner ?? null,

    listingBanner:
      subscription.listingBannerSnapshot ?? subscription.plan?.listingBanner ?? null,


    smallAdsSpace:
      subscription.smallAdsSpaceSnapshot ?? subscription.plan?.smallAdsSpace ?? null,

    features: subscription.plan?.features || [],

    pricingTiers:
      subscription.plan?.pricingTiers || [],
  };
};

export const getBillingHistory = async (userId) => {
  const dealer = await Dealer.findOne({
    user: userId,
    isDeleted: { $ne: true },
  }).select("_id business.name user");

  if (!dealer) {
    throw new ApiError(404, "Dealer profile not found");
  }

  const subscriptions = await DealerSubscription.find({
    dealer: dealer._id,
    isAddOn: { $ne: true },
  })
    .sort({ createdAt: -1 })
    .populate("plan")
    .lean();

  const paymentIds = subscriptions
    .map((subscription) => subscription.paymentIntent)
    .filter(Boolean);

  const payments = paymentIds.length
    ? await PaymentIntent.find({
        _id: { $in: paymentIds },
        user: userId,
        purpose: PAYMENT_PURPOSES.DEALER_SUBSCRIPTION,
      })
        .select("publicId status amount walletAmount onlineAmount currency provider paidAt createdAt metadata")
        .lean()
    : [];

  const paymentsById = new Map(
    payments.map((payment) => [String(payment._id), payment]),
  );

  return subscriptions.map((subscription) => {
    const payment = paymentsById.get(String(subscription.paymentIntent || ""));
    const paidAt = payment?.paidAt || subscription.activatedAt || subscription.createdAt;

    return {
      _id: subscription._id,
      invoiceNumber: `INV-${String(payment?.publicId || subscription.paymentReference || subscription.subId).slice(-8).toUpperCase()}`,
      subscriptionId: subscription.subId,
      planName: subscription.planNameSnapshot,
      businessName: dealer.business?.name || "Dealer account",
      status: subscription.status,
      isRenewal: Boolean(subscription.isRenewal),
      previousSubscription: subscription.previousSubscription || null,
      startDate: subscription.startDate,
      endDate: subscription.endDate,
      amount: payment?.amount ?? subscription.amount,
      walletAmount: payment?.walletAmount ?? subscription.walletAmountUsed ?? 0,
      onlineAmount: payment?.onlineAmount ?? subscription.onlineAmountPaid ?? subscription.amount,
      currency: payment?.currency || subscription.currency || "BHD",
      paymentStatus: payment?.status || PAYMENT_STATUSES.CAPTURED,
      paymentId: payment?.publicId || subscription.paymentReference || "",
      paymentMethod: subscription.paymentMethod,
      paidAt,
      createdAt: subscription.createdAt,
      metadata: payment?.metadata || {},
      invoiceUrl: payment?.publicId
        ? `/invoices/${payment.publicId}`
        : `/subscription/billing?invoice=${subscription._id}`,
    };
  });
};

export const updateLogo = async (userId, file) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  const uploaded = await replaceFile({
    file,
    folder: "dealer-logo",
    oldKey: dealer.branding?.logoKey,
  });

  dealer.branding.logoUrl = uploaded.url;
  dealer.branding.logoKey = uploaded.key;

  await dealer.save();

  return getProfile(userId);
};

export const updateCoverBanner = async (userId, file) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  const uploaded = await replaceFile({
    file,
    folder: "dealer-cover",
    oldKey: dealer.branding?.coverBannerKey,
  });

  dealer.branding.coverBannerUrl = uploaded.url;
  dealer.branding.coverBannerKey = uploaded.key;

  await dealer.save();

  return getProfile(userId);
};

const getDealerMediaLimits = async (dealer) => {
  const getSelectedPlanLimits = async () => {
    if (!dealer?.selectedPlan?.plan) {
      return { maxPhotos: null, maxVideos: null };
    }

    const selectedPlan = await SubscriptionPlan.findById(dealer.selectedPlan.plan)
      .select("maxPhotos maxVideos")
      .lean();

    return {
      maxPhotos: selectedPlan?.maxPhotos ?? null,
      maxVideos: selectedPlan?.maxVideos ?? null,
    };
  };

  if (!dealer?.subscription) {
    return getSelectedPlanLimits();
  }

  const subscription = await DealerSubscription.findById(dealer.subscription)
    .select("maxPhotosSnapshot maxVideosSnapshot status")
    .lean();

  if (!subscription || subscription.status !== "ACTIVE") {
    return getSelectedPlanLimits();
  }

  return {
    maxPhotos: subscription.maxPhotosSnapshot,
    maxVideos: subscription.maxVideosSnapshot,
  };
};

export const uploadShowroomGallery = async (userId, files = []) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  if (!files.length) {
    throw new ApiError(400, "At least one showroom image is required");
  }

  const { maxPhotos } = await getDealerMediaLimits(dealer);
  const currentImageCount = dealer.branding?.showroomGallery?.length || 0;

  if (
    maxPhotos !== null &&
    maxPhotos !== undefined &&
    currentImageCount + files.length > maxPhotos
  ) {
    throw new ApiError(
      400,
      `Your business package allows a maximum of ${maxPhotos} showroom images`
    );
  }

  const uploadedImages = await Promise.all(
    files.map(async (file) => {
      const uploaded = await uploadFile({
        file,
        folder: `${DEALER_SHOWROOM_GALLERY_FOLDER}/${dealer._id}`,
      });

      return {
        url: uploaded.url,
        key: uploaded.key,
        fileName: file.originalname,
      };
    })
  );

  dealer.branding = dealer.branding || {};
  dealer.branding.showroomGallery = [
    ...(dealer.branding.showroomGallery || []),
    ...uploadedImages,
  ];

  await dealer.save();

  return getProfile(userId);
};

export const removeShowroomGalleryImage = async (
  userId,
  { imageKey = "", imageUrl = "" } = {}
) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  const gallery = dealer.branding?.showroomGallery || [];
  const image = gallery.find(
    (item) =>
      (imageKey && item?.key === imageKey) ||
      (imageUrl && item?.url === imageUrl)
  );

  if (!image) {
    throw new ApiError(404, "Showroom image not found");
  }

  dealer.branding.showroomGallery = gallery.filter(
    (item) =>
      !(
        (imageKey && item?.key === imageKey) ||
        (imageUrl && item?.url === imageUrl)
      )
  );

  await dealer.save();

  if (image.key) {
    try {
      await deleteFile(image.key);
    } catch (error) {
      console.error("[removeShowroomGalleryImage cleanup]", error);
    }
  }

  return getProfile(userId);
};

export const startTourVideoMultipartUpload = async (
  userId,
  { fileName, contentType, fileSize }
) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  const { maxVideos } = await getDealerMediaLimits(dealer);

  if (maxVideos !== null && maxVideos !== undefined && maxVideos <= 0) {
    throw new ApiError(400, "Your business package does not include showroom videos");
  }

  validateDealerTourVideo({ contentType, fileSize });

  const upload = await createMultipartUpload({
    key: buildDealerTourVideoKey(dealer, fileName),
    contentType,
  });

  return {
    ...upload,
    partSize: DEALER_TOUR_VIDEO_PART_SIZE,
    expiresIn: 900,
  };
};

export const deleteMyDealerProfile = async ({ userId, reason = "" }) => {
  const session = await mongoose.startSession();
  let fileKeysToDelete = [];

  try {
    session.startTransaction();

    const dealer = await Dealer.findOne({
      user: userId,
      isDeleted: { $ne: true },
    }).session(session);

    if (!dealer) {
      throw new ApiError(404, "Dealer profile not found");
    }

    const userObjectId = new mongoose.Types.ObjectId(userId);
    const dealerId = dealer._id;
    const listingFilter = {
      dealer: dealerId,
      listingSource: LISTING_SOURCES.DEALER_BUSINESS,
    };
    const advertisementFilter = { createdByUser: userObjectId };

    const [listings, advertisements] = await Promise.all([
      VehicleListing.find(listingFilter).select("+isDeleted").session(session).lean(),
      Advertisement.find(advertisementFilter).select("+isDeleted").session(session).lean(),
    ]);

    const listingIds = listings.map((listing) => listing._id);
    const deletedAt = new Date();

    fileKeysToDelete = [
      ...listings.flatMap(pickListingFileKeys),
      ...advertisements.flatMap(pickAdvertisementFileKeys),
      ...pickDealerFileKeys(dealer),
    ];

    const [
      listingCleanup,
      advertisementCleanup,
      savedVehicleCleanup,
      leadCleanup,
      viewLogCleanup,
      dealerSubscriptionCleanup,
      dealerCleanup,
    ] = await Promise.all([
      VehicleListing.deleteMany(listingFilter).session(session),
      Advertisement.deleteMany(advertisementFilter).session(session),
      SavedVehicle.deleteMany({
        ...(listingIds.length ? { listing: { $in: listingIds } } : { _id: null }),
      }).session(session),
      Lead.deleteMany({
        $or: [
          { dealerId },
          ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
        ],
      }).session(session),
      ViewLog.deleteMany({
        $or: [
          { dealerId },
          ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
        ],
      }).session(session),
      DealerSubscription.deleteMany({ dealer: dealerId }).session(session),
      Dealer.deleteOne({ _id: dealerId }).session(session),
    ]);

    const cleanupSummary = {
      listingsDeleted: listingCleanup.deletedCount || 0,
      advertisementsDeleted: advertisementCleanup.deletedCount || 0,
      savedVehiclesDeleted: savedVehicleCleanup.deletedCount || 0,
      leadsDeleted: leadCleanup.deletedCount || 0,
      viewLogsDeleted: viewLogCleanup.deletedCount || 0,
      dealerSubscriptionsDeleted: dealerSubscriptionCleanup.deletedCount || 0,
      dealerProfilesDeleted: dealerCleanup.deletedCount || 0,
      completedAt: deletedAt,
    };

    const remainingPersonalListings = await VehicleListing.countDocuments({
      owner: userObjectId,
      listingSource: { $ne: LISTING_SOURCES.DEALER_BUSINESS },
      isDeleted: false,
      status: { $ne: "DRAFT" },
    }).session(session);

    await User.findByIdAndUpdate(
      userObjectId,
      {
        accountType: remainingPersonalListings > 0 ? "INDIVIDUAL_SELLER" : "BUYER",
        dealerProfile: {
          dealer: null,
          businessName: "",
          tradeLicenseDocumentUrl: "",
        },
      },
      { session },
    );

    await session.commitTransaction();
    await deleteStoredFilesSafely(fileKeysToDelete);

    return {
      deleted: true,
      deletedAt,
      reason,
      cleanupSummary,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const getTourVideoMultipartPartUrl = async (
  userId,
  { key, uploadId, partNumber }
) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  assertDealerTourVideoKey(dealer, key);

  const uploadUrl = await getMultipartPartUploadUrl({
    key,
    uploadId,
    partNumber,
    expiresIn: 900,
  });

  return {
    uploadUrl,
    expiresIn: 900,
  };
};

export const completeTourVideoMultipartUpload = async (
  userId,
  { key, uploadId, parts, fileName, contentType, fileSize }
) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  assertDealerTourVideoKey(dealer, key);
  validateDealerTourVideo({ contentType, fileSize });

  if (!Array.isArray(parts) || !parts.length) {
    throw new ApiError(400, "Uploaded video parts are required");
  }

  const uploadedVideo = await completeMultipartUpload({
    key,
    uploadId,
    parts: parts.map((part) => ({
      eTag: part.eTag || part.ETag,
      partNumber: part.partNumber || part.PartNumber,
    })),
  });

  if (dealer.branding?.showroomTourVideo?.key && dealer.branding.showroomTourVideo.key !== key) {
    await deleteFile(dealer.branding.showroomTourVideo.key).catch((error) => {
      console.error("[completeTourVideoMultipartUpload: old video cleanup]", error);
    });
  }

  dealer.branding = dealer.branding || {};
  dealer.branding.showroomTourVideo = {
    url: uploadedVideo.url || buildStoragePublicUrl(uploadedVideo.key),
    key: uploadedVideo.key,
    fileName,
  };

  await dealer.save();

  return getProfile(userId);
};

export const abortTourVideoMultipartUpload = async (userId, { key, uploadId }) => {
  const dealer = await Dealer.findOne({ user: userId, isDeleted: { $ne: true } });

  if (!dealer) {
    throw new ApiError(404, "Dealer not found");
  }

  assertDealerTourVideoKey(dealer, key);

  await abortMultipartUpload({
    key,
    uploadId,
  });

  return { key };
};
