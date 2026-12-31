import crypto from "crypto";
import mongoose from "mongoose";

import Dealer from "../dealer/dealer.model.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import User from "../user/user.model.js";
import UserSubscription from "../userSubscription/userSubscription.model.js";
import Advertisement from "../advertisement/advertisement.model.js";
import Lead from "../leads/lead.model.js";
import Notification from "../notifications/notification.model.js";
import NotificationToken from "../notifications/notificationToken.model.js";
import SavedVehicle from "../savedVehicle/savedVehicle.model.js";
import VehicleListing, { ViewLog } from "../vehicleListing/vehicleListing.model.js";
import {
  Wallet,
  WalletWithdrawalRequest,
} from "../wallet/wallet.model.js";
import ApiError from "../../utils/ApiError.js";
import {
  sendDealerApprovalEmail,
  sendDealerIncompleteEmail,
  sendDealerRejectionEmail,
} from "../../utils/reviewNotification.email.js";
import {
  notifySafely,
  sendDealerVerificationNotification,
} from "../notifications/notification.service.js";
import {
  addOfferDays,
  getDealerSubscriptionCycleEndDate,
  getOfferDays,
  initializeDealerSubscriptionCycle,
} from "../dealerSubscription/dealerSubscription.utils.js";
import { getNormalizedAdminCountry } from "../../utils/adminCountryFilter.js";
import * as userDealerService from "../dealer/dealer.service.js";
import { generateUserId } from "../../utils/user.utils.js";
import {
  MOBILE_NATIONAL_LENGTHS,
} from "../../../constant/user.constants.js";
import {
  sendMessageCentralOtp,
  verifyMessageCentralOtp,
} from "../../utils/sms.service.js";
import { sendUserEmailVerification } from "../../utils/email.service.js";
import AdminDealerPhoneVerification from "./adminDealerPhoneVerification.model.js";
import { grantDealerSubscriptionByAdminService } from "../payment/payment.service.js";
import { abortMultipartUpload, buildStoragePublicUrl, completeMultipartUpload, createMultipartUpload, deleteFile, getMultipartPartUploadUrl } from "../../utils/storage.service.js";

const diffDays = (startDate, endDate) =>
  Math.max(1, Math.ceil((endDate - startDate) / (1000 * 60 * 60 * 24)));

const GCC_COUNTRY_ISOS = ["BH", "SA", "AE", "QA", "KW", "OM"];
const GCC_COUNTRY_CODES = ["+973", "+966", "+971", "+974", "+965", "+968"];
const TRADE_LICENSE_DOCUMENT_NAME = "Trade License Certificate";
const TRADE_LICENSE_DOCUMENT_TYPE = "TRADE_LICENSE_CERTIFICATE";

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

const getAdminCountryUserFilter = async (country = "") => {
  const normalizedCountry = getNormalizedAdminCountry(country);

  if (!normalizedCountry) return {};

  const userIds = await User.distinct("_id", {
    countryIso: normalizedCountry.iso,
    "accountDeletion.isDeleted": { $ne: true },
  });

  return { user: { $in: userIds } };
};

const hashValue = (value) => {
  return crypto
    .createHash("sha256")
    .update(`${value}:${process.env.JWT_REFRESH_SECRET || "gulfincart"}`)
    .digest("hex");
};

const generateToken = () => crypto.randomBytes(32).toString("hex");

const addMinutes = (minutes) => new Date(Date.now() + minutes * 60 * 1000);

const addHours = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000);

const buildEmailVerificationUrl = (token) => {
  const frontendUrl =
    process.env.USER_FRONTEND_URL ||
    process.env.FRONTEND_URL ||
    "http://localhost:3000";

  return `${frontendUrl.replace(/\/$/, "")}/verify-email?token=${token}`;
};

const normalizePhone = (phone, countryIso) => {
  const normalized = String(phone || "").replace(/\D/g, "");
  const expectedLength = MOBILE_NATIONAL_LENGTHS[countryIso];

  if (!expectedLength || normalized.length !== expectedLength) {
    throw ApiError(400, "Phone number length does not match selected country");
  }

  return normalized;
};

const assertAdminPhoneVerificationToken = async ({
  countryIso,
  countryCode,
  phone,
  token,
  session = null,
}) => {
  if (!token) {
    throw ApiError(400, "Please verify mobile number with OTP before creating dealer");
  }

  const normalizedPhone = normalizePhone(phone, countryIso);
  const query = AdminDealerPhoneVerification.findOne({
    countryIso,
    countryCode,
    phone: normalizedPhone,
    verifiedTokenHash: hashValue(token),
    verifiedAt: { $ne: null },
    expiresAt: { $gt: new Date() },
  }).select("+verifiedTokenHash");

  if (session) query.session(session);

  const verification = await query;

  if (!verification) {
    throw ApiError(400, "Mobile verification has expired. Please verify again");
  }

  return verification;
};

export const uploadAdminDealerAsset = async ({
  assetType,
  uploadedFile,
  originalName,
}) => {
  const allowedTypes = {
    logo: "Company Logo",
    cover: "Cover Banner",
    tradeLicense: "Trade License Certificate",
    showroomGallery: "Showroom Image",
    showroomTourVideo: "Showroom Tour Video",
  };

  if (!allowedTypes[assetType]) {
    throw ApiError(400, "Invalid dealer asset type");
  }

  if (!uploadedFile?.url) {
    throw ApiError(400, "File is required");
  }

  return {
    type: assetType,
    name: allowedTypes[assetType],
    originalName,
    url: uploadedFile.url,
    key: uploadedFile.key || "",
  };
};

export const deleteAdminDealerAsset = async ({ key }) => {
  const assetKey = String(key || "").trim();

  if (!assetKey) {
    throw ApiError(400, "Asset key is required");
  }

  if (!assetKey.startsWith("dealer-admin-assets/")) {
    throw ApiError(400, "Invalid dealer asset key");
  }

  await deleteFile(assetKey);

  return { key: assetKey };
};

export const sendAdminDealerPhoneOtp = async ({
  countryIso,
  countryCode,
  phone,
  adminUserId,
}) => {
  const normalizedCountryIso = String(countryIso || "").trim().toUpperCase();
  const normalizedCountryCode = String(countryCode || "").trim();

  if (!GCC_COUNTRY_ISOS.includes(normalizedCountryIso)) {
    throw ApiError(400, "Unsupported country selected");
  }

  if (!GCC_COUNTRY_CODES.includes(normalizedCountryCode)) {
    throw ApiError(400, "Unsupported country code selected");
  }

  if (normalizedCountryCode !== GCC_COUNTRY_CODES[GCC_COUNTRY_ISOS.indexOf(normalizedCountryIso)]) {
    throw ApiError(400, "Country code does not match selected country");
  }

  const normalizedPhone = normalizePhone(phone, normalizedCountryIso);
  const { verificationId } = await sendMessageCentralOtp({
    countryCode: normalizedCountryCode,
    phone: normalizedPhone,
  });
  await AdminDealerPhoneVerification.create({
    countryIso: normalizedCountryIso,
    countryCode: normalizedCountryCode,
    phone: normalizedPhone,
    provider: "messagecentral",
    requestedBy: adminUserId,
    expiresAt: addMinutes(5),
    verificationId,
  });

  return { expiresInSeconds: 5 * 60 };
};

export const verifyAdminDealerPhoneOtp = async ({
  countryIso,
  countryCode,
  phone,
  otp,
  adminUserId,
}) => {
  const normalizedCountryIso = String(countryIso || "").trim().toUpperCase();
  const normalizedCountryCode = String(countryCode || "").trim();
  const normalizedPhone = normalizePhone(phone, normalizedCountryIso);
  const verification = await AdminDealerPhoneVerification.findOne({
    countryIso: normalizedCountryIso,
    countryCode: normalizedCountryCode,
    phone: normalizedPhone,
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .select("+verificationId +verifiedTokenHash");

  if (verification?.provider !== "messagecentral" || !verification.verificationId) {
    throw ApiError(400, "Please request a new OTP");
  }

  await verifyMessageCentralOtp({
    countryCode: normalizedCountryCode,
    verificationId: verification.verificationId,
    otp,
  });

  const verifiedToken = generateToken();
  verification.verifiedTokenHash = hashValue(verifiedToken);
  verification.verifiedAt = new Date();
  verification.verifiedBy = adminUserId;
  verification.verificationId = null;
  verification.expiresAt = addMinutes(30);
  await verification.save();

  return {
    phoneVerificationToken: verifiedToken,
    verifiedAt: verification.verifiedAt,
  };
};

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
    throw ApiError(400, "Business subscription cannot be activated");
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


/*
|--------------------------------------------------------------------------
| Dashboard Stats
|--------------------------------------------------------------------------
*/

export const getStats = async (query = {}) => {
  const baseFilter = await getAdminCountryUserFilter(query.country);

  const [
    total,
    pending,
    approved,
    rejected
  ] = await Promise.all([

    Dealer.countDocuments(baseFilter),

    Dealer.countDocuments({
      ...baseFilter,
      $or: [
        { status:"PENDING_VERIFICATION" },
        { "pendingProfileChanges.changes": { $exists: true, $ne: null } },
      ],
    }),

    Dealer.countDocuments({
      ...baseFilter,
      status:"APPROVED"
    }),

    Dealer.countDocuments({
      ...baseFilter,
      status:"REJECTED"
    })

  ]);


  return {
    total,
    pending,
    approved,
    rejected
  };

};

const DAY_MS = 24 * 60 * 60 * 1000;

export const getSubscriptionReminders = async ({ country } = {}, now = new Date()) => {
  const windowEnd = new Date(now.getTime() + 3 * DAY_MS);
  const upcoming = { $gt: now, $lte: windowEnd };
  const subscriptions = await DealerSubscription.find({
    status: "ACTIVE",
    isAddOn: { $ne: true },
    endDate: { $gt: now },
    $or: [
      { endDate: upcoming },
      { cycleEndDate: upcoming },
      // Legacy plans can have a calculable cycle end without a stored date.
      { cycleEndDate: null, startDate: { $ne: null, $lte: windowEnd } },
    ],
  })
    .select("dealer planNameSnapshot startDate endDate cycleEndDate cycleNumber")
    .lean();

  const deadlines = new Map();
  for (const subscription of subscriptions) {
    const cycleEnd = getDealerSubscriptionCycleEndDate(subscription);
    const isCycleEnd = cycleEnd > now && cycleEnd < subscription.endDate;
    const dueAt = isCycleEnd ? cycleEnd : subscription.endDate;
    if (dueAt > windowEnd) continue;

    deadlines.set(String(subscription._id), {
      ownerId: String(subscription.dealer),
      planName: subscription.planNameSnapshot,
      kind: isCycleEnd ? "CYCLE_END" : "PLAN_EXPIRY",
      dueAt,
      daysLeft: Math.ceil((dueAt - now) / DAY_MS),
    });
  }
  if (!deadlines.size) return [];

  const ownerIds = new Set([...deadlines.values()].map(({ ownerId }) => ownerId));
  const dealers = await Dealer.find({
    ...(await getAdminCountryUserFilter(country)),
    _id: { $in: [...ownerIds] },
    isDeleted: { $ne: true },
    status: { $ne: "DELETED" },
    subscription: { $in: [...deadlines.keys()] },
  })
    .select("appId business.name business.email user subscription")
    .populate({
      path: "user",
      select: "fullName email",
      match: { "accountDeletion.isDeleted": { $ne: true } },
    })
    .lean();

  const reminders = [];
  for (const dealer of dealers) {
    const { ownerId, ...deadline } = deadlines.get(String(dealer.subscription));
    if (ownerId !== String(dealer._id) || !dealer.user) continue;

    reminders.push({
      dealerId: dealer._id,
      dealerCode: dealer.appId || String(dealer._id),
      dealerName: dealer.business?.name,
      personName: dealer.user.fullName,
      email: dealer.user.email || dealer.business?.email,
      ...deadline,
    });
  }

  return reminders.sort((a, b) => a.dueAt - b.dueAt || a.dealerCode.localeCompare(b.dealerCode));
};



/*
|--------------------------------------------------------------------------
| Update Review Status
|--------------------------------------------------------------------------
*/

export const updateReviewStatus = async (
  id,
  status,
  adminUserId,
  {
    reason,
    note
  } = {}
) => {


  const dealer =
    await Dealer.findById(id);


  if(!dealer){
    throw ApiError(
      404,
      "Dealer not found"
    );
  }



  const reviewedAt = new Date();
  const isProfileChangeReview = Boolean(dealer.pendingProfileChanges);

  if (status === "APPROVED" && !dealer.pendingProfileChanges) {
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

    reason:
      reason ??
      dealer.adminReview?.reason ??
      "",

    note:
      note ??
      dealer.adminReview?.note ??
      ""

  };


  dealer.isPublished =
    dealer.status === "APPROVED";

  if (status === "APPROVED") {
    verifyTradeLicenseDocuments(dealer);
  }


  await dealer.save();



  // Link user account after approval
  if(status === "APPROVED"){

    await User.findByIdAndUpdate(
      dealer.user,
      {
        accountType:"DEALER",

        "dealerProfile.dealer": dealer._id,

        "dealerProfile.businessName":
          dealer.business?.name || "",

"dealerProfile.tradeLicenseCertificateUrl":
  dealer.business?.tradeLicenseUrl || ""
      }
    );

  } 

  const user = await User.findById(dealer.user).select(
    "fullName name email"
  );

  if(status === "APPROVED" && !isProfileChangeReview){
    await sendDealerApprovalEmail({
      user,
      dealer
    });
  }

  if(status === "REJECTED" && !isProfileChangeReview){
    await sendDealerRejectionEmail({
      user,
      dealer,
      reason,
      note
    });
  }

  if(status === "INCOMPLETE" && !isProfileChangeReview){
    await sendDealerIncompleteEmail({
      user,
      dealer,
      reason,
      note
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
      "notification:dealer-verification:review"
    );
  }



  return dealer;

};

export const deleteDealerAccountByAdmin = async (
  id,
  adminUserId,
  {
    reason = "",
    note = "",
    forceDelete = false,
  } = {}
) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const dealer = await Dealer.findById(id).session(session);

    if (!dealer) {
      throw ApiError(404, "Dealer not found");
    }

    const user = await User.findById(dealer.user)
      .select(
        "+password +emailVerificationTokenHash +emailVerificationExpiresAt +phoneOtpHash +phoneOtpVerificationId +phoneOtpProvider +phoneOtpExpiresAt +passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetTokenHash +passwordResetTokenExpiresAt userId fullName email countryCode countryIso phone profileImage accountType dealerProfile nationality preferredLanguage locationCity currentCountryIso currentCountryCode currentCity isEmailVerified isPhoneVerified lastLoginAt createdAt accountDeletion"
      )
      .session(session);

    if (!user) {
      throw ApiError(404, "Dealer user account not found");
    }

    if (user.accountDeletion?.isDeleted) {
      await Dealer.deleteOne({ _id: dealer._id }).session(session);
      await session.commitTransaction();
      return {
        deleted: true,
        alreadyDeleted: true,
        deletedAt: user.accountDeletion.deletedAt,
      };
    }

    const userObjectId = user._id;
    const [wallet, pendingWithdrawalCount] = await Promise.all([
      Wallet.findOne({ user: userObjectId }).session(session).lean(),
      WalletWithdrawalRequest.countDocuments({
        user: userObjectId,
        status: { $in: ["PENDING", "APPROVED"] },
      }).session(session),
    ]);
    const walletBalance = Number(wallet?.balance || 0);
    const walletHoldBalance = Number(wallet?.holdBalance || 0);
    const walletTotal = Number((walletBalance + walletHoldBalance).toFixed(3));

    if (walletTotal > 0 && !forceDelete) {
      throw ApiError(
        409,
        `This user has ${wallet?.currency || "BHD"} ${walletTotal.toFixed(3)} in the wallet. Ask the user to withdraw the amount before deleting, or continue anyway.`,
        {
          code: "WALLET_BALANCE_WARNING",
          preview: {
            wallet: {
              currency: wallet?.currency || "BHD",
              balance: walletBalance,
              holdBalance: walletHoldBalance,
              pendingWithdrawalCount,
            },
          },
        },
      );
    }

    const dealerId = dealer._id;
    const listingFilter = { owner: userObjectId };
    const advertisementFilter = { createdByUser: userObjectId };
    const [listings, advertisements] = await Promise.all([
      VehicleListing.find(listingFilter).select("+isDeleted").session(session).lean(),
      Advertisement.find(advertisementFilter).select("+isDeleted").session(session).lean(),
    ]);
    const listingIds = listings.map((listing) => listing._id);
    const deletedAt = new Date();

    const snapshot = {
      generatedAt: deletedAt,
      deletedByAdmin: adminUserId,
      user: {
        id: String(user._id),
        userId: user.userId,
        fullName: user.fullName,
        email: user.email,
        countryCode: user.countryCode,
        countryIso: user.countryIso,
        phone: user.phone,
        accountType: user.accountType,
        profileImage: user.profileImage,
        dealerProfile: user.dealerProfile,
        nationality: user.nationality,
        preferredLanguage: user.preferredLanguage,
        locationCity: user.locationCity,
        currentCountryIso: user.currentCountryIso,
        currentCountryCode: user.currentCountryCode,
        currentCity: user.currentCity,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
      },
      dealer: {
        id: String(dealer._id),
        status: dealer.status,
        isPublished: dealer.isPublished,
        business: dealer.business,
        branding: dealer.branding,
        documents: dealer.documents,
        location: dealer.location,
        selectedPlan: dealer.selectedPlan,
        subscription: dealer.subscription,
        addOnSubscriptions: dealer.addOnSubscriptions,
        createdAt: dealer.createdAt,
        updatedAt: dealer.updatedAt,
      },
    };

    const [
      listingCleanup,
      advertisementCleanup,
      savedVehicleCleanup,
      leadCleanup,
      viewLogCleanup,
      notificationCleanup,
      tokenCleanup,
      userSubscriptionCleanup,
      dealerSubscriptionCleanup,
      dealerCleanup,
    ] = await Promise.all([
      VehicleListing.deleteMany(listingFilter).session(session),
      Advertisement.deleteMany(advertisementFilter).session(session),
      SavedVehicle.deleteMany({
        $or: [
          { user: userObjectId },
          ...(listingIds.length ? [{ listing: { $in: listingIds } }] : []),
        ],
      }).session(session),
      Lead.deleteMany({
        $or: [
          { buyerId: userObjectId },
          { sellerId: userObjectId },
          { dealerId },
          ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
        ],
      }).session(session),
      ViewLog.deleteMany({
        $or: [
          { userId: userObjectId },
          { dealerId },
          ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
        ],
      }).session(session),
      Notification.deleteMany({ recipientUser: userObjectId }).session(session),
      NotificationToken.deleteMany({ user: userObjectId }).session(session),
      UserSubscription.updateMany(
        { user: userObjectId, status: { $in: ["ACTIVE", "EXHAUSTED"] } },
        { $set: { status: "CANCELLED" } }
      ).session(session),
      DealerSubscription.deleteMany({ dealer: dealerId }).session(session),
      Dealer.deleteOne({ _id: dealerId }).session(session),
    ]);

    const cleanupSummary = {
      listingsDeleted: listingCleanup.deletedCount || 0,
      advertisementsDeleted: advertisementCleanup.deletedCount || 0,
      savedVehiclesDeleted: savedVehicleCleanup.deletedCount || 0,
      leadsDeleted: leadCleanup.deletedCount || 0,
      viewLogsDeleted: viewLogCleanup.deletedCount || 0,
      notificationsDeleted: notificationCleanup.deletedCount || 0,
      notificationTokensDeleted: tokenCleanup.deletedCount || 0,
      userSubscriptionsCancelled: userSubscriptionCleanup.modifiedCount || 0,
      dealerSubscriptionsDeleted: dealerSubscriptionCleanup.deletedCount || 0,
      dealerProfilesDeleted: dealerCleanup.deletedCount || 0,
      completedAt: deletedAt,
    };
    const deletionReason = [reason, note].filter(Boolean).join(" - ").slice(0, 500);

    user.accountDeletion = {
      isDeleted: true,
      requestedAt: deletedAt,
      confirmedAt: deletedAt,
      deletedAt,
      reason: deletionReason,
      originalEmail: user.email,
      originalPhone: user.phone,
      originalCountryCode: user.countryCode,
      originalCountryIso: user.countryIso,
      snapshot,
      cleanupSummary,
    };
    user.isActive = false;
    user.blockedAt = deletedAt;
    user.blockedBy = adminUserId;
    user.blockReason = "Dealer account deleted by admin";
    user.fullName = "Deleted User";
    user.email = `deleted+${String(user._id)}@gulfincart.deleted`;
    user.phone = `deleted-${String(user._id)}`;
    user.profileImage = { url: "", key: "" };
    user.dealerProfile = {
      dealer: null,
      businessName: "",
      tradeLicenseDocumentUrl: "",
    };
    user.isEmailVerified = false;
    user.isPhoneVerified = false;
    user.emailVerificationTokenHash = null;
    user.emailVerificationExpiresAt = null;
    user.phoneOtpHash = null;
    user.phoneOtpVerificationId = null;
    user.phoneOtpProvider = null;
    user.phoneOtpExpiresAt = null;
    user.passwordResetOtpHash = null;
    user.passwordResetOtpVerificationId = null;
    user.passwordResetOtpExpiresAt = null;
    user.passwordResetTokenHash = null;
    user.passwordResetTokenExpiresAt = null;

    await user.save({ session });
    await session.commitTransaction();

    return {
      deleted: true,
      deletedAt,
      cleanupSummary,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const createVerifiedDealerByAdmin = async ({ payload, adminUserId }) => {
  const session = await mongoose.startSession();
  let emailVerificationToSend = null;
  let user;

  try {
    session.startTransaction();

    const mode = payload.mode;

    if (mode === "EXISTING_USER") {
      user = await User.findById(payload.userId)
        .select("+password")
        .session(session);

      if (!user) {
        throw ApiError(404, "User not found");
      }

      if (user.accountDeletion?.isDeleted) {
        throw ApiError(400, "Deleted user cannot be converted to dealer");
      }

      if (!GCC_COUNTRY_ISOS.includes(user.countryIso)) {
        throw ApiError(400, "Only GCC country users can be converted to dealer");
      }
    } else {
      const freshUser = payload.user;
      const countryIso = String(freshUser.countryIso || "").toUpperCase();
      const countryCode = String(freshUser.countryCode || "").trim();

      if (!GCC_COUNTRY_ISOS.includes(countryIso)) {
        throw ApiError(400, "Unsupported country selected");
      }

      if (!GCC_COUNTRY_CODES.includes(countryCode)) {
        throw ApiError(400, "Unsupported country code selected");
      }

      const normalizedEmail = freshUser.email.toLowerCase().trim();
      const normalizedPhone = normalizePhone(freshUser.phone, countryIso);

      const existingUser = await User.findOne({
        $or: [
          { email: normalizedEmail },
          { countryIso, countryCode, phone: normalizedPhone },
        ],
      }).session(session);

      if (existingUser?.email === normalizedEmail) {
        throw ApiError(409, "User already exists with this email");
      }

      if (existingUser) {
        throw ApiError(409, "User already exists with this phone number");
      }

      user = await User.create(
        [
          {
            userId: await generateUserId(),
            fullName: freshUser.fullName.trim(),
            email: normalizedEmail,
            countryIso,
            countryCode,
            phone: normalizedPhone,
            accountType: "BUYER",
            password: crypto.randomBytes(18).toString("base64url"),
            passwordSetupRequired: true,
            isEmailVerified: false,
            isPhoneVerified: true,
          },
        ],
        { session }
      ).then(([createdUser]) => createdUser);

      await assertAdminPhoneVerificationToken({
        countryIso,
        countryCode,
        phone: normalizedPhone,
        token: payload.phoneVerification?.token,
        session,
      });
    }

    if (!user.isActive) {
      throw ApiError(400, "Inactive user cannot be converted to dealer");
    }

    const existingDealer = await Dealer.findOne({ user: user._id }).session(session);

    if (existingDealer && existingDealer.status !== "DRAFT") {
      throw ApiError(409, "This user already has a dealer profile");
    }

    if (!user.isPhoneVerified) {
      await assertAdminPhoneVerificationToken({
        countryIso: user.countryIso,
        countryCode: user.countryCode,
        phone: user.phone,
        token: payload.phoneVerification?.token,
        session,
      });

      user.isPhoneVerified = true;
      await user.save({ session });
    }

    if (!user.isEmailVerified) {
      const emailVerificationToken = generateToken();
      user.emailVerificationTokenHash = hashValue(emailVerificationToken);
      user.emailVerificationExpiresAt = addHours(24);
      await user.save({ session });

      emailVerificationToSend = {
        to: user.email,
        fullName: user.fullName,
        verificationUrl: buildEmailVerificationUrl(emailVerificationToken),
        extraMessage:
          "Your Gulf In Cart account has been created. Please set your password to access your account and manage your dealer page.",
      };
    }

    await session.commitTransaction();

    const draft = await userDealerService.getOrCreateDraft(user._id);
    const tradeLicenseDocument = payload.dealer.documents?.find(
      (document) =>
        document?.type === "TRADE_LICENSE_CERTIFICATE" ||
        document?.name === "Trade License Certificate" ||
        document?.name === "Trade Licence Certificate"
    );

    const selectedAddOnsForPlanSubmit = payload.dealer.selectedAddOns || [];

    const tourVideo = payload.dealer?.branding?.showroomTourVideo;
if (tourVideo?.key) {
  assertAdminTourVideoKey(adminUserId, tourVideo.key);
}

    await userDealerService.saveDraft(user._id, {
      ...payload.dealer,
      selectedAddOns: [],
      currentStep: 7,
      documents: payload.dealer.business.tradeLicenseUrl ? [
        {
          name: "Trade License Certificate",
          url: payload.dealer.business.tradeLicenseUrl,
          key: tradeLicenseDocument?.key || "",
          type: "TRADE_LICENSE_CERTIFICATE",
          status: "PENDING",
        },
      ] : [],
      payment: {
        paymentMethod: "admin_grant",
      },
    });

    const planId = payload.dealer.selectedPlan.plan;
    const durationDays = Number(payload.dealer.selectedPlan.durationDays);
    const addOnPlanIds = selectedAddOnsForPlanSubmit
      .map((addOn) => addOn.plan)
      .filter(Boolean)
      .map(String);

    await userDealerService.submitPlan(
      draft._id,
      user._id,
      planId,
      durationDays,
      addOnPlanIds,
    );

    const granted = await grantDealerSubscriptionByAdminService({
      dealerId: draft._id,
      userId: user._id,
      adminUserId,
      note: payload.payment?.note || "",
    });

    const dealer = await updateReviewStatus(
      granted.dealer?._id || draft._id,
      "APPROVED",
      adminUserId,
      {
        reason: "ADMIN_CREATED_VERIFIED_DEALER",
        note: payload.payment?.note || "",
      },
    );

    if (emailVerificationToSend) {
      await sendUserEmailVerification(emailVerificationToSend);
    }

    return getByIdForAdmin(dealer._id);
  } catch (error) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }
    throw error;
  } finally {
    session.endSession();
  }
};



/*
|--------------------------------------------------------------------------
| Get All Dealers
|--------------------------------------------------------------------------
*/

export const getAllForAdmin = async ({
  status,
  country,
  sort="-createdAt"
})=>{


  const filter = {
    ...(await getAdminCountryUserFilter(country)),
    status:{
      $ne:"DRAFT"
    }
  };


  if(status === "PENDING_VERIFICATION"){
    filter.$or = [
      { status:"PENDING_VERIFICATION" },
      { "pendingProfileChanges.changes": { $exists: true, $ne: null } },
    ];
  } else if(status){
    filter.status=status;
  }

  return Dealer.find(filter)
    .populate(
      "user",
      "fullName email phone"
    )
    .populate(
      "adminReview.reviewedBy",
      "name email"
    )
    .sort(sort);

};


/*
|--------------------------------------------------------------------------
| Get Dealer By ID
|--------------------------------------------------------------------------
*/

export const getByIdForAdmin = async(id, country = "")=>{


  const dealer =
    await Dealer.findOne({
      _id: id,
      ...(await getAdminCountryUserFilter(country)),
    })

    .populate(
      "user",
      "fullName email phone"
    )

    .populate(
      "adminReview.reviewedBy",
      "name email"
    )

    .populate("subscription")

    .populate("addOnSubscriptions");



  if(!dealer){

    throw ApiError(
      404,
      "Dealer not found"
    );

  }


  return dealer;

};


const ADMIN_TOUR_VIDEO_FOLDER = "dealer-profile/tour-videos/admin-uploads";


const buildAdminTourVideoKey = (adminId, fileName) =>
  `${ADMIN_TOUR_VIDEO_FOLDER}/${adminId}/${Date.now()}-${crypto.randomUUID()}.${userDealerService.getMediaExtension(fileName)}`;

export const assertAdminTourVideoKey = (adminId, key) => {
  if (!key || !String(key).startsWith(`${ADMIN_TOUR_VIDEO_FOLDER}/${adminId}/`)) {
    throw ApiError(400, "Invalid video upload key");
  }
};

export const startAdminTourVideoUpload = async (adminId, { fileName, contentType, fileSize }) => {
  userDealerService.validateDealerTourVideo({ contentType, fileSize });
  const upload = await createMultipartUpload({
    key: buildAdminTourVideoKey(adminId, fileName),
    contentType,
  });
  return { ...upload, partSize: userDealerService.DEALER_TOUR_VIDEO_PART_SIZE, expiresIn: 900 };
};

export const getAdminTourVideoPartUrl = async (adminId, { key, uploadId, partNumber }) => {
  assertAdminTourVideoKey(adminId, key);
  const uploadUrl = await getMultipartPartUploadUrl({ key, uploadId, partNumber, expiresIn: 900 });
  return { uploadUrl, expiresIn: 900 };
};

export const completeAdminTourVideoUpload = async (
  adminId,
  { key, uploadId, parts, fileName, contentType, fileSize }
) => {
  assertAdminTourVideoKey(adminId, key);
  userDealerService.validateDealerTourVideo({ contentType, fileSize });

  if (!Array.isArray(parts) || !parts.length) {
    throw ApiError(400, "Uploaded video parts are required");
  }

  const uploaded = await completeMultipartUpload({
    key,
    uploadId,
    parts: parts.map((p) => ({
      eTag: p.eTag || p.ETag,
      partNumber: p.partNumber || p.PartNumber,
    })),
  });

  return {
    url: uploaded.url || buildStoragePublicUrl(uploaded.key),
    key: uploaded.key,
    fileName,
  };
};

export const abortAdminTourVideoUpload = async (adminId, { key, uploadId }) => {
  assertAdminTourVideoKey(adminId, key);
  await abortMultipartUpload({ key, uploadId });
  return { key };
};
