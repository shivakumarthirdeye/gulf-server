import { getPaymentInvoiceService } from "../payment/invoice.service.js";
import { createInvoiceDownloadUrl } from "../payment/invoicePdf.service.js";
import crypto from "crypto";
import mongoose from "mongoose";

import ApiError from "../../utils/ApiError.js";
import { sendEmail } from "../../utils/email.service.js";
import {
  createCustomerInquiryEmail,
  createListingExpiryEmail,
  createPaymentInvoiceEmail,
} from "../../utils/mailTemplates/transactionalEmails.template.js";
import { getFirebaseMessaging } from "../../config/firebaseAdmin.js";
import Advertisement from "../advertisement/advertisement.model.js";
import Dealer from "../dealer/dealer.model.js";
import Lead from "../leads/lead.model.js";
import User from "../user/user.model.js";
import UserSubscription from "../userSubscription/userSubscription.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import {
  WalletTransaction,
  WalletWithdrawalRequest,
} from "../wallet/wallet.model.js";
import { translateDocuments } from "../translation/translation.service.js";
import Notification from "./notification.model.js";
import NotificationToken from "./notificationToken.model.js";

const FCM_BATCH_SIZE = 500;
const getDealerFrontendUrl = () =>
  (process.env.DEALER_FRONTEND_URL ||
    process.env.DEALER_DASHBOARD_URL ||
    "https://dealer.gulfincart.com").replace(/\/$/, "");

const getUserFrontendUrl = () =>
  (process.env.FRONTEND_URL || process.env.USER_FRONTEND_URL || "https://gulfincart.com")
    .replace(/\/$/, "");

const resolvePaymentLink = ({ purpose, link }) => {
  if (!link) return "";
  if (/^https?:\/\//i.test(link)) return link;
  const base = purpose === "DEALER_SUBSCRIPTION" ? getDealerFrontendUrl() : getUserFrontendUrl();
  return `${base}${link.startsWith("/") ? link : `/${link}`}`;
};

const removableFailureCodes = new Set([
  "messaging/invalid-registration-token",
  "messaging/registration-token-not-registered",
]);

const notificationCategoryPrefixes = {
  listings: ["LISTING_"],
  leads: ["NEW_LEAD"],
  advertisements: ["ADVERTISEMENT_"],
  business: ["BUSINESS_", "DEALER_"],
  payments: ["PAYMENT_", "REFUND_", "WALLET_", "WITHDRAWAL_"],
  subscription: ["SUBSCRIPTION_", "LISTING_LIMIT_"],
};

const escapeRegex = (value = "") => {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const applyNotificationFilters = ({
  query,
  category,
  type,
  unreadOnly,
  search,
}) => {
  const filters = { ...query };

  if (unreadOnly) {
    filters.readAt = null;
  }

  if (type) {
    filters.type = type;
  } else if (category && category !== "all") {
    const prefixes = notificationCategoryPrefixes[category] || [];

    if (prefixes.length) {
      filters.$or = prefixes.map((prefix) => ({
        type: { $regex: `^${prefix}` },
      }));
    }
  }

  if (search?.trim()) {
    const escapedSearch = escapeRegex(search.trim());
    const searchRegex = {
      $regex: escapedSearch,
      $options: "i",
    };
    const searchFilter = {
      $or: [
        { title: searchRegex },
        { body: searchRegex },
        { type: searchRegex },
        { link: searchRegex },
      ],
    };

    if (filters.$or?.length) {
      filters.$and = [{ $or: filters.$or }, searchFilter];
      delete filters.$or;
    } else {
      Object.assign(filters, searchFilter);
    }
  }

  return filters;
};

const normalizeData = (data = {}) => {
  return Object.entries(data).reduce((normalized, [key, value]) => {
    if (value === undefined || value === null) {
      return normalized;
    }

    normalized[key] = String(value);
    return normalized;
  }, {});
};

const hashIp = (ipAddress = "") => {
  if (!ipAddress) {
    return "";
  }

  const secret =
    process.env.NOTIFICATION_IP_HASH_SECRET ||
    process.env.JWT_ACCESS_SECRET ||
    "gulfincart-notification";

  return crypto.createHmac("sha256", secret).update(ipAddress).digest("hex");
};

export const notifySafely = async (task, context = "notification") => {
  try {
    return await task();
  } catch (error) {
    console.error(`[${context}]`, error);
    return null;
  }
};

const sendEmailSafely = async ({ context, to, template }) => {
  if (!to || !template) {
    return null;
  }

  return notifySafely(
    () =>
      sendEmail({
        to,
        subject: template.subject,
        text: template.text,
        html: template.html,
      }),
    context,
  );
};

export const registerNotificationToken = async ({
  token,
  browserId,
  userId = null,
  permission = "unknown",
  platform = "web",
  userAgent = "",
  ipAddress = "",
}) => {
  if (!token || typeof token !== "string") {
    throw new ApiError(400, "FCM token is required");
  }

  if (!browserId || typeof browserId !== "string") {
    throw new ApiError(400, "Browser id is required");
  }

  const now = new Date();

  const tokenDocument = await NotificationToken.findOneAndUpdate(
    { token },
    {
      $set: {
        browserId,
        user: userId || null,
        platform,
        provider: "firebase",
        permission,
        status: permission === "denied" ? "REVOKED" : "ACTIVE",
        userAgent,
        ipHash: hashIp(ipAddress),
        lastSeenAt: now,
        revokedAt: permission === "denied" ? now : null,
      },
    },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true }
  );

  await NotificationToken.updateMany(
    {
      browserId,
      token: { $ne: token },
      status: "ACTIVE",
    },
    {
      $set: {
        status: "REVOKED",
        revokedAt: now,
      },
    }
  );

  if (userId) {
    await NotificationToken.updateMany(
      { browserId, user: null },
      {
        $set: {
          user: userId,
          lastSeenAt: now,
        },
      }
    );
  }

  return {
    registered: true,
    tokenId: tokenDocument._id,
    linkedToUser: Boolean(tokenDocument.user),
    status: tokenDocument.status,
  };
};

export const revokeNotificationToken = async ({ token, browserId }) => {
  const query = token ? { token } : { browserId };

  if (!query.token && !query.browserId) {
    throw new ApiError(400, "Token or browser id is required");
  }

  const result = await NotificationToken.updateMany(query, {
    $set: {
      status: "REVOKED",
      permission: "denied",
      revokedAt: new Date(),
    },
  });

  return {
    revoked: true,
    modifiedCount: result.modifiedCount,
  };
};

const getActiveTokensForTarget = async ({ userId, browserId }) => {
  const query = {
    status: "ACTIVE",
    permission: "granted",
  };

  if (userId) {
    query.user = userId;
  } else if (browserId) {
    query.browserId = browserId;
  } else {
    throw new ApiError(400, "Notification target is required");
  }

  return NotificationToken.find(query).sort({ lastSeenAt: -1 });
};

const sendFirebasePush = async ({ tokens, notification, data = {}, link = "" }) => {
  const messaging = getFirebaseMessaging();

  if (!messaging) {
    throw new ApiError(500, "Firebase Admin credentials are not configured");
  }

  const tokenValues = tokens.map((item) => item.token);

  if (!tokenValues.length) {
    return {
      successCount: 0,
      failureCount: 0,
      responses: [],
    };
  }

  const aggregateResponse = {
    successCount: 0,
    failureCount: 0,
    responses: [],
  };
  const targetLink =
    link ||
    process.env.USER_FRONTEND_URL ||
    process.env.FRONTEND_URL ||
    "/";
  const messageData = normalizeData({
    ...data,
    title: notification.title,
    body: notification.body,
    link: targetLink,
  });

  for (let start = 0; start < tokenValues.length; start += FCM_BATCH_SIZE) {
    const batchTokens = tokenValues.slice(start, start + FCM_BATCH_SIZE);
    const batchResponse = await messaging.sendEachForMulticast({
      tokens: batchTokens,
      data: messageData,
      webpush: {
        fcmOptions: {
          link: targetLink,
        },
      },
    });

    aggregateResponse.successCount += batchResponse.successCount;
    aggregateResponse.failureCount += batchResponse.failureCount;
    aggregateResponse.responses.push(...batchResponse.responses);
  }

  return aggregateResponse;
};

const dedupeNotificationTokens = (tokens = []) => {
  const seenTargets = new Set();

  return tokens.filter((tokenDocument) => {
    const targetKey = tokenDocument.browserId || tokenDocument.token;

    if (!targetKey || seenTargets.has(targetKey)) {
      return false;
    }

    seenTargets.add(targetKey);
    return true;
  });
};

const createAndSendNotificationToTokens = async ({
  tokens,
  recipientUser = null,
  recipientBrowserId = "",
  type = "GENERAL",
  title,
  body,
  link = "",
  data = {},
}) => {
  if (!title || !body) {
    throw new ApiError(400, "Notification title and body are required");
  }

  tokens = dedupeNotificationTokens(tokens);

  const notification = await Notification.create({
    recipientUser,
    recipientBrowserId,
    type,
    title,
    body,
    link,
    data: normalizeData(data),
    deliveryStatus: tokens.length ? "PENDING" : "SKIPPED",
    deliveries: tokens.map((tokenDocument) => ({
      token: tokenDocument._id,
      status: "PENDING",
    })),
  });

  if (!tokens.length) {
    return {
      notification,
      successCount: 0,
      failureCount: 0,
      skipped: true,
    };
  }

  const response = await sendFirebasePush({
    tokens,
    notification: { title, body },
    data: {
      ...data,
      notificationId: notification._id,
      type,
    },
    link,
  });

  const invalidTokenIds = [];

  notification.deliveries = notification.deliveries.map((delivery, index) => {
    const result = response.responses[index];
    const deliveryData = delivery.toObject?.() || delivery;

    if (result?.success) {
      return {
        ...deliveryData,
        status: "SENT",
        providerMessageId: result.messageId || "",
        sentAt: new Date(),
      };
    }

    const errorCode = result?.error?.code || "unknown";

    if (removableFailureCodes.has(errorCode)) {
      invalidTokenIds.push(tokens[index]._id);
    }

    return {
      ...deliveryData,
      status: "FAILED",
      errorCode,
      errorMessage:
        result?.error?.message || "Unknown Firebase messaging error",
    };
  });

  if (response.successCount && response.failureCount) {
    notification.deliveryStatus = "PARTIAL";
  } else if (response.successCount) {
    notification.deliveryStatus = "SENT";
  } else {
    notification.deliveryStatus = "FAILED";
  }

  await notification.save();

  if (invalidTokenIds.length) {
    await NotificationToken.updateMany(
      { _id: { $in: invalidTokenIds } },
      {
        $set: {
          status: "INVALID",
          revokedAt: new Date(),
        },
      }
    );
  }

  return {
    notification,
    successCount: response.successCount,
    failureCount: response.failureCount,
    skipped: false,
  };
};

export const createAndSendNotification = async ({
  userId = null,
  browserId = "",
  type = "GENERAL",
  title,
  body,
  link = "",
  data = {},
}) => {
  const tokens = await getActiveTokensForTarget({ userId, browserId });

  return createAndSendNotificationToTokens({
    tokens,
    recipientUser: userId || null,
    recipientBrowserId: userId ? "" : browserId,
    type,
    title,
    body,
    link,
    data,
  });
};

export const sendNotificationToUser = async ({ userId, ...payload }) => {
  return createAndSendNotification({ userId, ...payload });
};

export const sendNotificationToUsers = async ({ userIds = [], ...payload }) => {
  const uniqueUserIds = [...new Set(userIds.filter(Boolean).map(String))];

  const results = [];

  for (const userId of uniqueUserIds) {
    results.push(await sendNotificationToUser({ userId, ...payload }));
  }

  return {
    totalTargets: uniqueUserIds.length,
    results,
  };
};

export const sendNotificationToUsersByFilter = async ({
  userFilter = {},
  ...payload
}) => {
  const users = await User.find({
    isActive: true,
    ...userFilter,
  })
    .select("_id")
    .lean();

  return sendNotificationToUsers({
    userIds: users.map((user) => user._id),
    ...payload,
  });
};

export const sendNotificationToUsersByAccountType = async ({
  accountType,
  ...payload
}) => {
  return sendNotificationToUsersByFilter({
    userFilter: { accountType },
    type: payload.type || `USER_${accountType}_BROADCAST`,
    ...payload,
  });
};

export const sendNotificationToDealersByStatus = async ({
  status,
  ...payload
}) => {
  const dealers = await Dealer.find({ status }).select("user").lean();

  return sendNotificationToUsers({
    userIds: dealers.map((dealer) => dealer.user).filter(Boolean),
    type: payload.type || `DEALER_${status}_BROADCAST`,
    ...payload,
  });
};

export const sendNotificationToBrowser = async ({ browserId, ...payload }) => {
  return createAndSendNotification({ browserId, ...payload });
};

export const sendNotificationToAnonymousBrowsers = async (payload) => {
  const tokens = await NotificationToken.find({
    user: null,
    status: "ACTIVE",
    permission: "granted",
  }).sort({ lastSeenAt: -1 });

  return createAndSendNotificationToTokens({
    tokens,
    type: payload.type || "ANONYMOUS_BROADCAST",
    title: payload.title,
    body: payload.body,
    link: payload.link || "",
    data: payload.data || {},
  });
};

export const sendNotificationToLoggedInUserTokens = async (payload) => {
  const tokens = await NotificationToken.find({
    user: { $ne: null },
    status: "ACTIVE",
    permission: "granted",
  }).sort({ lastSeenAt: -1 });

  return createAndSendNotificationToTokens({
    tokens,
    type: payload.type || "LOGGED_IN_USER_BROADCAST",
    title: payload.title,
    body: payload.body,
    link: payload.link || "",
    data: payload.data || {},
  });
};

export const sendNotificationToAllRegisteredTokens = async (payload) => {
  const tokens = await NotificationToken.find({
    status: "ACTIVE",
    permission: "granted",
  }).sort({ lastSeenAt: -1 });

  return createAndSendNotificationToTokens({
    tokens,
    type: payload.type || "BROADCAST",
    title: payload.title,
    body: payload.body,
    link: payload.link || "",
    data: payload.data || {},
  });
};

export const sendNotificationToTokenSegment = async ({
  tokenFilter = {},
  ...payload
}) => {
  const tokens = await NotificationToken.find({
    status: "ACTIVE",
    permission: "granted",
    ...tokenFilter,
  }).sort({ lastSeenAt: -1 });

  return createAndSendNotificationToTokens({
    tokens,
    type: payload.type || "SEGMENT_BROADCAST",
    title: payload.title,
    body: payload.body,
    link: payload.link || "",
    data: payload.data || {},
  });
};

export const sendNotificationToSubscriptionUsersByCategory = async ({
  category,
  status = "ACTIVE",
  ...payload
}) => {
  const subscriptions = await UserSubscription.find({
    category,
    status,
  })
    .distinct("user");

  return sendNotificationToUsers({
    userIds: subscriptions,
    type: payload.type || `SUBSCRIPTION_${category}_${status}`,
    ...payload,
  });
};

export const sendNotificationToListingOwnersByFilter = async ({
  listingFilter = {},
  ...payload
}) => {
  const ownerIds = await VehicleListing.find({
    isDeleted: { $ne: true },
    ...listingFilter,
  }).distinct("owner");

  return sendNotificationToUsers({
    userIds: ownerIds,
    type: payload.type || "LISTING_OWNER_SEGMENT",
    ...payload,
  });
};

export const sendNotificationToListingOwnersByCategory = async ({
  categoryId,
  status = "PUBLISHED",
  ...payload
}) => {
  return sendNotificationToListingOwnersByFilter({
    listingFilter: {
      category: categoryId,
      status,
    },
    type: payload.type || "LISTING_CATEGORY_OWNER_SEGMENT",
    ...payload,
  });
};

const resolveManualRecipientUserId = async (target = "") => {
  const value = target.trim();

  if (!value) {
    return "";
  }

  const query = {
    $or: [
      { userId: value.toUpperCase() },
      { email: value.toLowerCase() },
    ],
  };

  if (mongoose.Types.ObjectId.isValid(value)) {
    query.$or.push({ _id: value });
  }

  const user = await User.findOne(query).select("_id").lean();

  if (!user?._id) {
    throw new ApiError(404, "Target user not found");
  }

  return user._id;
};

export const sendManualAdminNotification = async ({
  audience,
  userId = "",
  browserId = "",
  categoryId = "",
  title,
  body,
  link = "",
  imageUrl = "",
}) => {
  const payload = {
    type: "ADMIN_BROADCAST",
    title,
    body,
    link,
    data: {
      source: "admin",
      imageUrl,
      audience,
      categoryId,
    },
  };

  switch (audience) {
    case "all":
      return sendNotificationToAllRegisteredTokens(payload);

    case "user":
      return sendNotificationToUser({
        userId: await resolveManualRecipientUserId(userId),
        ...payload,
        type: "ADMIN_USER_DIRECT",
      });

    case "browser":
      return sendNotificationToBrowser({
        browserId,
        ...payload,
        type: "ADMIN_BROWSER_DIRECT",
      });

    case "category":
      return sendNotificationToListingOwnersByCategory({
        categoryId,
        ...payload,
        type: "ADMIN_CATEGORY_BROADCAST",
      });

    case "owners":
      return sendNotificationToListingOwnersByFilter({
        ...payload,
        type: "ADMIN_OWNER_BROADCAST",
      });

    case "dealers":
      return sendNotificationToUsersByAccountType({
        accountType: "DEALER",
        ...payload,
        type: "ADMIN_DEALER_BROADCAST",
      });

    case "buyers":
      return sendNotificationToUsersByAccountType({
        accountType: "BUYER",
        ...payload,
        type: "ADMIN_USER_BROADCAST",
      });

    case "anonymous":
      return sendNotificationToAnonymousBrowsers({
        ...payload,
        type: "ADMIN_ANONYMOUS_BROADCAST",
      });

    default:
      throw new ApiError(400, "Invalid notification audience");
  }
};

export const sendNotificationToAdvertisementOwnersByFilter = async ({
  advertisementFilter = {},
  ...payload
}) => {
  const ownerIds = await Advertisement.find({
    isDeleted: { $ne: true },
    ...advertisementFilter,
  }).distinct("createdByUser");

  return sendNotificationToUsers({
    userIds: ownerIds,
    type: payload.type || "ADVERTISEMENT_OWNER_SEGMENT",
    ...payload,
  });
};

export const sendNotificationToAdvertisementOwnersByCategory = async ({
  category,
  status,
  ...payload
}) => {
  return sendNotificationToAdvertisementOwnersByFilter({
    advertisementFilter: {
      category,
      ...(status ? { status } : {}),
    },
    type: payload.type || "ADVERTISEMENT_CATEGORY_OWNER_SEGMENT",
    ...payload,
  });
};

export const sendNotificationToListingOwner = async ({
  listingId,
  title,
  body,
  type = "LISTING_UPDATE",
  link,
  data = {},
}) => {
  const listing = await VehicleListing.findById(listingId).select(
    "owner listingId vehicleInfo.title status"
  );

  if (!listing?.owner) {
    throw new ApiError(404, "Listing owner not found");
  }

  return sendNotificationToUser({
    userId: listing.owner,
    type,
    title: title || "Listing update",
    body: body || `${listing.vehicleInfo?.title || "Your listing"} was updated.`,
    link: link || `/profile/my-listings`,
    data: {
      listingId,
      publicListingId: listing.listingId,
      status: listing.status,
      ...data,
    },
  });
};

export const sendListingSubmittedNotification = async ({ listingId }) => {
  const listing = await VehicleListing.findById(listingId).select(
    "owner listingId vehicleInfo.title status"
  );

  if (!listing?.owner) {
    throw new ApiError(404, "Listing owner not found");
  }

  return sendNotificationToUser({
    userId: listing.owner,
    type: "LISTING_SUBMITTED",
    title: "Listing submitted successfully",
    body: `${
      listing.vehicleInfo?.title || "Your listing"
    } has been submitted for admin review.`,
    link: "/profile/my-listings",
    data: {
      listingId,
      publicListingId: listing.listingId,
      status: listing.status,
    },
  });
};

export const sendListingReviewNotification = async ({
  listingId,
  status,
  reason = "",
}) => {
  const title =
    status === "PUBLISHED" ? "Listing approved" : "Listing needs attention";
  const body =
    status === "PUBLISHED"
      ? "Your listing is now live."
      : reason || "Your listing was not approved. Please review it.";

  return sendNotificationToListingOwner({
    listingId,
    type: `LISTING_${status}`,
    title,
    body,
    data: { reason },
  });
};

export const sendListingExpiryEmailNotification = async ({
  listingId,
  status = "expired",
}) => {
  const listing = await VehicleListing.findById(listingId)
    .select("owner listingId vehicleInfo.title expiresAt")
    .populate("owner", "fullName name email")
    .lean();

  if (!listing?.owner?.email) {
    return null;
  }

  return sendEmailSafely({
    context: `email:listings:${status}`,
    to: listing.owner.email,
    template: createListingExpiryEmail({
      fullName: listing.owner.fullName || listing.owner.name,
      listingTitle: listing.vehicleInfo?.title,
      expiresAt: listing.expiresAt,
      status,
      ctaUrl: `${(
        process.env.FRONTEND_URL || "https://gulfincart.com"
      ).replace(/\/$/, "")}/profile/my-listings`,
    }),
  });
};

export const sendAdvertisementStatusNotification = async ({
  advertisementId,
  status,
  reason = "",
}) => {
  const advertisement = await Advertisement.findById(advertisementId).select(
    "createdByUser name advertisementId status"
  );

  if (!advertisement?.createdByUser) {
    throw new ApiError(404, "Advertisement owner not found");
  }

  const isApproved = ["APPROVED", "ACTIVE"].includes(status);

  return sendNotificationToUser({
    userId: advertisement.createdByUser,
    type: `ADVERTISEMENT_${status}`,
    title: isApproved ? "Advertisement approved" : "Advertisement update",
    body: isApproved
      ? "Your advertisement has been approved."
      : reason || "Your advertisement status has changed.",
    link: `/profile/advertisements/${advertisementId}`,
    data: {
      advertisementId,
      publicAdvertisementId: advertisement.advertisementId,
      status,
      reason,
    },
  });
};

export const sendAdvertisementSubmittedNotification = async ({
  advertisementId,
}) => {
  const advertisement = await Advertisement.findById(advertisementId).select(
    "createdByUser name advertisementId status"
  );

  if (!advertisement?.createdByUser) {
    throw new ApiError(404, "Advertisement owner not found");
  }

  return sendNotificationToUser({
    userId: advertisement.createdByUser,
    type: "ADVERTISEMENT_SUBMITTED",
    title: "Advertisement submitted",
    body: `${
      advertisement.name || "Your advertisement"
    } has been submitted for review.`,
    link: `/profile/advertisements/${advertisementId}`,
    data: {
      advertisementId,
      publicAdvertisementId: advertisement.advertisementId,
      status: advertisement.status,
    },
  });
};

export const sendLeadNotification = async ({ leadId }) => {
  const lead = await Lead.findById(leadId).select(
    "sellerId dealerId buyerId listingId name message inquiryType createdAt"
  );

  if (!lead) {
    throw new ApiError(404, "Lead not found");
  }

  let recipientUserId = lead.sellerId;

  if (!recipientUserId && lead.dealerId) {
    const dealer = await Dealer.findById(lead.dealerId).select("user");
    recipientUserId = dealer?.user;
  }

  if (!recipientUserId) {
    throw new ApiError(404, "Lead recipient not found");
  }

  const result = await sendNotificationToUser({
    userId: recipientUserId,
    type: "NEW_LEAD",
    title: "New enquiry received",
    body: `${lead.name || "A customer"} sent an enquiry.`,
    link: "/profile/leads",
    data: {
      leadId,
      listingId: lead.listingId || "",
      inquiryType: lead.inquiryType,
    },
  });

  const [recipient, listing] = await Promise.all([
    User.findById(recipientUserId).select("fullName name email").lean(),
    lead.listingId
      ? VehicleListing.findById(lead.listingId)
          .select("vehicleInfo.title vehicleInfo.manufacturingYear vehicleInfo.brand vehicleInfo.catalogModel vehicleInfo.variantTrim")
          .populate("vehicleInfo.brand", "name")
          .populate("vehicleInfo.catalogModel", "name")
          .lean()
      : null,
  ]);
  const listingTitle =
    listing?.vehicleInfo?.title ||
    [
      listing?.vehicleInfo?.manufacturingYear,
      listing?.vehicleInfo?.brand?.name,
      listing?.vehicleInfo?.catalogModel?.name,
      listing?.vehicleInfo?.variantTrim,
    ]
      .filter(Boolean)
      .join(" ") ||
    "Listing";

  await sendEmailSafely({
    context: "email:leads:new-inquiry",
    to: recipient?.email,
    template: createCustomerInquiryEmail({
      sellerName: recipient?.fullName || recipient?.name,
      listingTitle,
      customerName: lead.name,
      inquiryTime: lead.createdAt,
      customerMessage: lead.message,
    }),
  });

  return result;
};

export const sendDealerVerificationNotification = async ({
  dealerId,
  status,
  reason = "",
}) => {
  const dealer = await Dealer.findById(dealerId).select("user business.name");

  if (!dealer?.user) {
    throw new ApiError(404, "Dealer user not found");
  }

  return sendNotificationToUser({
    userId: dealer.user,
    type: `DEALER_${status}`,
    title: status === "APPROVED" ? "Dealer profile approved" : "Dealer profile update",
    body:
      status === "APPROVED"
        ? "Your dealer profile has been approved."
        : reason || "Your dealer profile status has changed.",
    link: "/become-a-dealer/setup",
    data: {
      dealerId,
      status,
      reason,
    },
  });
};

export const sendBusinessProfileSubmittedNotification = async ({ dealerId }) => {
  const dealer = await Dealer.findById(dealerId).select("user business.name status");

  if (!dealer?.user) {
    throw new ApiError(404, "Dealer user not found");
  }

  return sendNotificationToUser({
    userId: dealer.user,
    type: "BUSINESS_PROFILE_SUBMITTED",
    title: "Business profile submitted",
    body: "Your dealership profile has been submitted and is under review.",
    link: "/become-a-dealer/setup",
    data: {
      dealerId,
      status: dealer.status,
    },
  });
};

export const sendSubscriptionNotification = async ({
  subscriptionId,
  type = "SUBSCRIPTION_UPDATE",
  title = "Subscription update",
  body = "Your subscription has been updated.",
}) => {
  const subscription = await UserSubscription.findById(subscriptionId).select(
    "user category status planNameSnapshot"
  );

  if (!subscription?.user) {
    throw new ApiError(404, "Subscription user not found");
  }

  return sendNotificationToUser({
    userId: subscription.user,
    type,
    title,
    body,
    link: "/pricing-plans",
    data: {
      subscriptionId,
      category: subscription.category,
      status: subscription.status,
      planName: subscription.planNameSnapshot,
    },
  });
};

export const sendSubscriptionActivatedNotification = async ({
  subscriptionId,
}) => {
  return sendSubscriptionNotification({
    subscriptionId,
    type: "SUBSCRIPTION_ACTIVATED",
    title: "Subscription activated",
    body: "Your GulfInCart subscription is now active.",
  });
};

export const sendListingLimitReachedNotification = async ({
  subscriptionId,
}) => {
  return sendSubscriptionNotification({
    subscriptionId,
    type: "LISTING_LIMIT_REACHED",
    title: "Listing limit reached",
    body: "You have reached your monthly listing limit. Upgrade to continue.",
  });
};

export const sendPaymentStatusNotification = async ({
  userId,
  status,
  purpose = "",
  targetId = "",
  amount = "",
  link = "",
}) => {
  const result = await sendNotificationToUser({
    userId,
    type: `PAYMENT_${status}`,
    title: status === "SUCCESSFUL" ? "Payment successful" : "Payment failed",
    body:
      status === "SUCCESSFUL"
        ? "Your payment was successful."
        : "Your payment failed. Please retry.",
    link,
    data: {
      purpose,
      targetId,
      amount,
      status,
    },
  });

  if (status === "SUCCESSFUL") {
    const user = await User.findById(userId).select("fullName name email").lean();
    const paymentId = String(link).match(/\/invoices\/([^/?#]+)/)?.[1];
    const invoice = paymentId ? await getPaymentInvoiceService({ paymentId, userId }) : null;
    const invoiceUrl = invoice
      ? createInvoiceDownloadUrl({ paymentId: invoice.paymentId, userId })
      : resolvePaymentLink({ purpose, link });

    await sendEmailSafely({
      context: "email:payments:invoice",
      to: user?.email,
      template: createPaymentInvoiceEmail({
        fullName: user?.fullName || user?.name,
        productName: invoice?.meta?.packageName || invoice?.lineItems?.[0]?.description || "GulfInCart purchase",
        vehicleTitle: invoice?.meta?.itemName || "GulfInCart purchase",
        amountPaid: Number(invoice?.total ?? amount ?? 0).toFixed(3),
        currency: invoice?.currency,
        paymentMethod: invoice?.paymentMethod || "-",
        transactionId: invoice?.paymentId || "-",
        paymentDate: invoice?.paidAt,
        invoiceUrl,
      }),
    });
  }

  return result;
};

export const sendWalletTransactionNotification = async ({ transactionId }) => {
  const transaction = await WalletTransaction.findById(transactionId).select(
    "user type direction amount status transactionId"
  );

  if (!transaction?.user) {
    throw new ApiError(404, "Wallet transaction user not found");
  }

  return sendNotificationToUser({
    userId: transaction.user,
    type: `WALLET_${transaction.type}`,
    title: "Wallet update",
    body: `${transaction.direction === "CREDIT" ? "Credit" : "Debit"} of ${
      transaction.amount
    } has been recorded in your wallet.`,
    link: "/profile/wallet/transactions",
    data: {
      transactionId,
      publicTransactionId: transaction.transactionId,
      status: transaction.status,
    },
  });
};

export const sendRefundProcessedNotification = async ({ transactionId }) => {
  const transaction = await WalletTransaction.findById(transactionId).select(
    "user amount status transactionId referenceModel referenceId"
  );

  if (!transaction?.user) {
    throw new ApiError(404, "Refund transaction user not found");
  }

  return sendNotificationToUser({
    userId: transaction.user,
    type: "REFUND_PROCESSED",
    title: "Refund processed",
    body: `A refund of ${transaction.amount} has been processed to your wallet.`,
    link: "/profile/wallet/transactions",
    data: {
      transactionId,
      publicTransactionId: transaction.transactionId,
      referenceModel: transaction.referenceModel,
      referenceId: transaction.referenceId || "",
      status: transaction.status,
    },
  });
};

export const sendWithdrawalStatusNotification = async ({ withdrawalId }) => {
  const withdrawal = await WalletWithdrawalRequest.findById(withdrawalId).select(
    "user status amount completedAmount returnedAmount currency withdrawalId"
  );

  if (!withdrawal?.user) {
    throw new ApiError(404, "Withdrawal user not found");
  }

  return sendNotificationToUser({
    userId: withdrawal.user,
    type: `WITHDRAWAL_${withdrawal.status}`,
    title: "Withdrawal update",
    body: `Your withdrawal request is ${withdrawal.status.toLowerCase()}.`,
    link: "/profile/wallet/transactions",
    data: {
      withdrawalId,
      publicWithdrawalId: withdrawal.withdrawalId,
      status: withdrawal.status,
      amount: withdrawal.amount,
      completedAmount: withdrawal.completedAmount,
      returnedAmount: withdrawal.returnedAmount,
      currency: withdrawal.currency || "BHD",
    },
  });
};

export const listUserNotifications = async ({
  userId,
  page = 1,
  limit = 20,
  category = "all",
  type = "",
  search = "",
  unreadOnly = false,
  language = "en",
}) => {
  const safePage = Math.max(Number(page) || 1, 1);
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const recipientUserId = new mongoose.Types.ObjectId(userId);
  const query = applyNotificationFilters({
    query: { recipientUser: recipientUserId },
    category,
    type,
    unreadOnly,
    search,
  });

  const [result = {}, unreadCount] = await Promise.all([
    Notification.aggregate([
      { $match: query },
      {
        $facet: {
          items: [
            { $sort: { createdAt: -1 } },
            { $skip: (safePage - 1) * safeLimit },
            { $limit: safeLimit },
            {
              $project: {
                recipientUser: 1,
                recipientBrowserId: 1,
                type: 1,
                title: 1,
                body: 1,
                translations: 1,
                link: 1,
                data: 1,
                readAt: 1,
                deliveryStatus: 1,
                createdAt: 1,
              },
            },
          ],
          metadata: [{ $count: "total" }],
        },
      },
    ]),
    Notification.countDocuments({ recipientUser: recipientUserId, readAt: null }),
  ]);
  const pageResult = result[0] || {};
  const items = pageResult.items || [];
  const total = pageResult.metadata?.[0]?.total || 0;

  await translateDocuments({
    documents: items,
    model: Notification,
    language,
    paths: ["title", "body"],
  });

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      pages: Math.ceil(total / safeLimit),
    },
    unreadCount,
  };
};

export const listAdminNotifications = async ({
  page = 1,
  limit = 20,
  category = "all",
  type = "",
  search = "",
  deliveryStatus = "",
}) => {
  const safePage = Math.max(Number(page) || 1, 1);
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  const baseQuery = deliveryStatus ? { deliveryStatus } : {};
  const query = applyNotificationFilters({
    query: baseQuery,
    category,
    type,
    search,
  });

  const [result = {}, unreadCount] = await Promise.all([
    Notification.aggregate([
      { $match: query },
      {
        $facet: {
          items: [
            { $sort: { createdAt: -1 } },
            { $skip: (safePage - 1) * safeLimit },
            { $limit: safeLimit },
            {
              $lookup: {
                from: User.collection.name,
                localField: "recipientUser",
                foreignField: "_id",
                as: "recipientUser",
                pipeline: [
                  {
                    $project: {
                      fullName: 1,
                      email: 1,
                      accountType: 1,
                    },
                  },
                ],
              },
            },
            { $unwind: { path: "$recipientUser", preserveNullAndEmptyArrays: true } },
            {
              $project: {
                recipientUser: 1,
                recipientBrowserId: 1,
                type: 1,
                title: 1,
                body: 1,
                link: 1,
                deliveryStatus: 1,
                deliveries: {
                  $map: {
                    input: { $ifNull: ["$deliveries", []] },
                    as: "delivery",
                    in: { status: "$$delivery.status" },
                  },
                },
                createdAt: 1,
              },
            },
          ],
          metadata: [{ $count: "total" }],
        },
      },
    ]),
    Notification.countDocuments({ readAt: null }),
  ]);
  const pageResult = result[0] || {};
  const items = pageResult.items || [];
  const total = pageResult.metadata?.[0]?.total || 0;

  return {
    items,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      pages: Math.ceil(total / safeLimit),
    },
    unreadCount,
  };
};

export const markNotificationAsRead = async ({ userId, notificationId }) => {
  const notification = await Notification.findOneAndUpdate(
    {
      _id: notificationId,
      recipientUser: userId,
    },
    {
      $set: {
        readAt: new Date(),
      },
    },
    { returnDocument: "after" }
  );

  if (!notification) {
    throw new ApiError(404, "Notification not found");
  }

  return notification;
};

export const markAllNotificationsAsRead = async (userId) => {
  const result = await Notification.updateMany(
    {
      recipientUser: userId,
      readAt: null,
    },
    {
      $set: {
        readAt: new Date(),
      },
    }
  );

  return {
    modifiedCount: result.modifiedCount,
  };
};
