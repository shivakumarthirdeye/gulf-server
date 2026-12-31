import Dealer from "../../dealer/dealer.model.js";
import DealerSubscription from "../../dealerSubscription/dealerSubscription.model.js";
import {
  buildDealerSubscriptionCycleWindow,
  getDealerSubscriptionCycleEndDate,
  initializeDealerSubscriptionCycle,
} from "../../dealerSubscription/dealerSubscription.utils.js";
import Advertisement from "../../advertisement/advertisement.model.js";
import UserSubscription from "../../userSubscription/userSubscription.model.js";
import VehicleListing, {
  LISTING_SOURCES,
} from "../../vehicleListing/vehicleListing.model.js";
import User from "../../user/user.model.js";
import { sendNotificationToUser } from "../notification.service.js";
import {
  getDayWindowFromNow,
  hasNotificationForEntity,
} from "./notificationJob.utils.js";
import { sendEmail } from "../../../utils/email.service.js";

const RENEWAL_LISTING_STATUSES = ["PUBLISHED", "PENDING_REVIEW", "EXPIRED"];
const RENEWAL_AD_STATUSES = ["PENDING", "APPROVED", "ACTIVE"];

const getCycleMessage = (subscription) => {
  const cycleNumber = Number(subscription.cycleNumber || 1);
  const totalCycles = Number(subscription.totalCycles || 1);

  if (cycleNumber === 1 && totalCycles > 1) {
    return {
      title: "Dealer plan month ends soon",
      body:
        "Your paid dealer plan month is about to end. Listings and dealer-plan ads in this cycle will expire, quota will reset, and your launch offer month will begin.",
    };
  }

  if (cycleNumber < totalCycles) {
    return {
      title: "Launch offer month ends soon",
      body:
        "Your launch offer month is about to end. Listings and dealer-plan ads in this cycle will expire, and your next cycle quota will reset.",
    };
  }

  return {
    title: "Business subscription expires soon",
    body: "Your GulfInCart Business plan expires soon. Renew to continue selected listings and ads.",
  };
};

const sendCycleEmail = async ({ userId, subscription }) => {
  const user = await User.findById(userId).select("email fullName name");
  if (!user?.email) return null;

  const { title, body } = getCycleMessage(subscription);
  const cycleLabel = `Cycle ${subscription.cycleNumber || 1} of ${subscription.totalCycles || 1}`;

  return sendEmail({
    to: user.email,
    subject: title,
    text: `${body}\n\n${cycleLabel} ends on ${new Date(subscription.cycleEndDate || subscription.endDate).toLocaleDateString()}.`,
    html: `
      <p>Hi ${user.fullName || user.name || "Dealer"},</p>
      <p>${body}</p>
      <p><strong>${cycleLabel}</strong> ends on <strong>${new Date(subscription.cycleEndDate || subscription.endDate).toLocaleDateString()}</strong>.</p>
      <p>You can add new listings/ads after quota reset, or renew old expired items into the new cycle.</p>
    `,
  });
};

const flattenAdvertisementIds = (selection = {}) =>
  Object.values(selection || {})
    .flat()
    .map((value) => String(value || ""))
    .filter(Boolean);

const activatePendingRenewal = async ({ expiredSubscription, now }) => {
  const renewal = await DealerSubscription.findOne({
    dealer: expiredSubscription.dealer,
    status: "PENDING_ACTIVATION",
    isRenewal: true,
    previousSubscription: expiredSubscription._id,
    startDate: { $ne: null, $lte: now },
  }).sort({ createdAt: 1 });

  if (!renewal) {
    return false;
  }

  const dealer = await Dealer.findOne({
    _id: expiredSubscription.dealer,
    isDeleted: { $ne: true },
  });

  if (!dealer) {
    return false;
  }

  const businessSubscription = await UserSubscription.findOne({
    dealer: dealer._id,
    dealerSubscription: renewal._id,
    category: "BULK_LISTING",
    subscriptionSource: "DEALER_BUSINESS",
    status: "PENDING_ACTIVATION",
  });

  if (!businessSubscription) {
    return false;
  }

  const selectedListingIds = (renewal.renewalSelection?.listingIds || []).map((id) =>
    String(id),
  );
  const selectedAdvertisementIds = flattenAdvertisementIds(
    renewal.renewalSelection?.advertisementIdsByType || {},
  );

  renewal.status = "ACTIVE";
  renewal.activatedAt = renewal.startDate || now;
  initializeDealerSubscriptionCycle(renewal);
  await renewal.save();

  const addOnSubscriptions = await DealerSubscription.find({
    dealer: dealer._id,
    status: "PENDING_ACTIVATION",
    isAddOn: true,
    isRenewal: true,
    previousSubscription: expiredSubscription._id,
    startDate: { $ne: null, $lte: now },
  });

  for (const addOnSubscription of addOnSubscriptions) {
    addOnSubscription.status = "ACTIVE";
    addOnSubscription.activatedAt = addOnSubscription.startDate || now;
    initializeDealerSubscriptionCycle(addOnSubscription);
    await addOnSubscription.save();
  }

  businessSubscription.activatedAt = renewal.startDate || now;
  businessSubscription.expiresAt = renewal.endDate;
  const renewalCycleEndDate = getDealerSubscriptionCycleEndDate(renewal) || renewal.endDate;

  await UserSubscription.updateMany(
    {
      dealer: dealer._id,
      dealerSubscription: expiredSubscription._id,
      category: "BULK_LISTING",
      subscriptionSource: "DEALER_BUSINESS",
      status: { $in: ["ACTIVE", "EXHAUSTED", "PENDING_ACTIVATION"] },
    },
    { $set: { status: "CANCELLED" } },
  );

  const listingBaseFilter = {
    dealer: dealer._id,
    listingSource: LISTING_SOURCES.DEALER_BUSINESS,
    dealerSubscriptionUsed: expiredSubscription._id,
    status: { $in: RENEWAL_LISTING_STATUSES },
    isDeleted: false,
  };

  let continuedListingCount = 0;

  if (selectedListingIds.length) {
    const continuedListings = await VehicleListing.updateMany(
      {
        ...listingBaseFilter,
        _id: { $in: selectedListingIds },
      },
      {
        $set: {
          subscriptionUsed: businessSubscription._id,
          dealerSubscriptionUsed: renewal._id,
          expiresAt: renewalCycleEndDate,
          isActive: true,
        },
      },
    );
    continuedListingCount =
      continuedListings.matchedCount ??
      continuedListings.modifiedCount ??
      selectedListingIds.length;
  }

  businessSubscription.listingsUsed = continuedListingCount;
  businessSubscription.status =
    businessSubscription.activeListingCountSnapshot !== null &&
    businessSubscription.activeListingCountSnapshot !== undefined &&
    continuedListingCount >= businessSubscription.activeListingCountSnapshot
      ? "EXHAUSTED"
      : "ACTIVE";
  await businessSubscription.save();

  await VehicleListing.updateMany(
    {
      ...listingBaseFilter,
      ...(selectedListingIds.length ? { _id: { $nin: selectedListingIds } } : {}),
    },
    {
      $set: {
        status: "EXPIRED",
        isActive: false,
        expiresAt: expiredSubscription.endDate || now,
      },
    },
  );

  const advertisementBaseFilter = {
    createdByUser: dealer.user,
    dealerSubscription: expiredSubscription._id,
    paymentMethod: "DEALER_PLAN",
    paymentStatus: "PAID",
    status: { $in: RENEWAL_AD_STATUSES },
    isDeleted: false,
  };

  if (selectedAdvertisementIds.length) {
    await Advertisement.updateMany(
      {
        ...advertisementBaseFilter,
        _id: { $in: selectedAdvertisementIds },
      },
      {
        $set: {
          dealerSubscription: renewal._id,
          endsAt: renewalCycleEndDate,
        },
      },
    );
  }

  await Advertisement.updateMany(
    {
      ...advertisementBaseFilter,
      ...(selectedAdvertisementIds.length ? { _id: { $nin: selectedAdvertisementIds } } : {}),
    },
    {
      $set: {
        status: "EXPIRED",
        endsAt: expiredSubscription.endDate || now,
      },
    },
  );

  dealer.subscription = renewal._id;
  dealer.addOnSubscriptions = addOnSubscriptions.map((subscription) => subscription._id);
  dealer.business = {
    ...(dealer.business || {}),
    businessSubscriptionRef: businessSubscription._id,
  };
  dealer.pendingRenewal = {
    isRenewal: false,
    previousSubscription: null,
    selectedListingIds: [],
    selectedAdvertisementIdsByType: {},
  };
  await dealer.save();

  return true;
};

export const sendBusinessSubscriptionExpiryRemindersJob = async () => {
  const { start, end } = getDayWindowFromNow(7);
  const subscriptions = await DealerSubscription.find({
    status: "ACTIVE",
    $or: [
      { cycleEndDate: { $gte: start, $lte: end } },
      { cycleEndDate: null, endDate: { $gte: start, $lte: end } },
    ],
  }).select("dealer subId planNameSnapshot endDate cycleStartDate cycleEndDate cycleNumber totalCycles durationDaysSnapshot launchOfferApplied launchOfferFreeMonthsSnapshot");

  let sent = 0;
  let skipped = 0;

  for (const subscription of subscriptions) {
    if (!subscription.cycleEndDate && subscription.startDate && subscription.endDate) {
      initializeDealerSubscriptionCycle(subscription);
      await subscription.save();
    }

    const reminderDate = subscription.cycleEndDate || subscription.endDate;
    if (!reminderDate || reminderDate < start || reminderDate > end) {
      skipped += 1;
      continue;
    }

    const dealer = await Dealer.findById(subscription.dealer).select("user");

    if (!dealer?.user) {
      skipped += 1;
      continue;
    }

    const cycleKey = `${subscription._id}:cycle:${subscription.cycleNumber || 1}`;
    const { title, body } = getCycleMessage(subscription);

    const alreadySent = await hasNotificationForEntity({
      type: "BUSINESS_SUBSCRIPTION_CYCLE_EXPIRING_SOON",
      entityKey: "cycleKey",
      entityId: cycleKey,
    });

    if (alreadySent) {
      skipped += 1;
      continue;
    }

    await sendNotificationToUser({
      userId: dealer.user,
      type: "BUSINESS_SUBSCRIPTION_CYCLE_EXPIRING_SOON",
      title,
      body,
      link: "/become-a-dealer/setup",
      data: {
        dealerSubscriptionId: subscription._id,
        publicSubscriptionId: subscription.subId,
        cycleKey,
        cycleNumber: subscription.cycleNumber || 1,
        totalCycles: subscription.totalCycles || 1,
        endDate: reminderDate,
      },
    });

    try {
      await sendCycleEmail({ userId: dealer.user, subscription });
    } catch (error) {
      console.error("[business-cycle-email]", error);
    }

    sent += 1;
  }

  return { scanned: subscriptions.length, sent, skipped };
};

export const rolloverBusinessSubscriptionCyclesJob = async () => {
  const now = new Date();
  const subscriptions = await DealerSubscription.find({
    status: "ACTIVE",
    endDate: { $gt: now },
    $or: [
      { cycleEndDate: { $ne: null, $lte: now } },
      { cycleEndDate: null, startDate: { $ne: null } },
    ],
  }).select("dealer subId planNameSnapshot startDate endDate cycleStartDate cycleEndDate cycleNumber totalCycles durationDaysSnapshot launchOfferApplied launchOfferFreeMonthsSnapshot");

  let rolledOver = 0;
  let skipped = 0;

  for (const subscription of subscriptions) {
    if (!subscription.cycleEndDate && subscription.startDate && subscription.endDate) {
      initializeDealerSubscriptionCycle(subscription);
      await subscription.save();
    }

    if (!subscription.cycleEndDate || subscription.cycleEndDate > now) {
      skipped += 1;
      continue;
    }

    const totalCycles = Number(subscription.totalCycles || 1);
    const cycleNumber = Number(subscription.cycleNumber || 1);

    if (cycleNumber >= totalCycles) {
      skipped += 1;
      continue;
    }

    const dealer = await Dealer.findOne({
      _id: subscription.dealer,
      isDeleted: { $ne: true },
    }).select("_id user business.businessSubscriptionRef");

    if (!dealer?.business?.businessSubscriptionRef) {
      skipped += 1;
      continue;
    }

    const nextCycleNumber = cycleNumber + 1;
    const { cycleStartDate, cycleEndDate } = buildDealerSubscriptionCycleWindow({
      startDate: subscription.startDate,
      endDate: subscription.endDate,
      cycleNumber: nextCycleNumber,
    });

    // Auto-renewal: published dealer listings stay live for the new cycle (until the
    // subscription itself ends) instead of expiring every 30 days. Their isActive /
    // sold state is left as the dealer set it. Pending listings are untouched.
    const listingScope = {
      dealer: dealer._id,
      listingSource: LISTING_SOURCES.DEALER_BUSINESS,
      dealerSubscriptionUsed: subscription._id,
      isDeleted: false,
    };
    await VehicleListing.updateMany(
      { ...listingScope, status: "PUBLISHED" },
      { $set: { expiresAt: cycleEndDate } },
    );
    // Renewed listings keep using their slots in the new cycle (same rule as plan renewal).
    const continuedListingCount = await VehicleListing.countDocuments({
      ...listingScope,
      status: "PUBLISHED",
      isSold: { $ne: true },
    });

    await Advertisement.updateMany(
      {
        createdByUser: dealer.user,
        dealerSubscription: subscription._id,
        paymentMethod: "DEALER_PLAN",
        paymentStatus: "PAID",
        status: { $in: ["PENDING", "APPROVED", "ACTIVE"] },
        isDeleted: false,
      },
      {
        $set: {
          status: "EXPIRED",
          endsAt: subscription.cycleEndDate || now,
        },
      },
    );

    const businessSubscription = await UserSubscription.findOne({
      _id: dealer.business.businessSubscriptionRef,
      dealer: dealer._id,
      dealerSubscription: subscription._id,
      subscriptionSource: "DEALER_BUSINESS",
    }).select("activeListingCountSnapshot");
    const listingLimit = businessSubscription?.activeListingCountSnapshot;
    const quotaFull = listingLimit !== null && listingLimit !== undefined && continuedListingCount >= listingLimit;

    await UserSubscription.updateOne(
      {
        _id: dealer.business.businessSubscriptionRef,
        dealer: dealer._id,
        dealerSubscription: subscription._id,
        subscriptionSource: "DEALER_BUSINESS",
      },
      {
        $set: {
          listingsUsed: continuedListingCount,
          status: quotaFull ? "EXHAUSTED" : "ACTIVE",
          activatedAt: subscription.cycleEndDate || now,
        },
      },
    );

    subscription.cycleNumber = nextCycleNumber;
    subscription.totalCycles = totalCycles;
    subscription.cycleStartDate = cycleStartDate;
    subscription.cycleEndDate = cycleEndDate;
    subscription.lastCycleProcessedAt = now;
    await subscription.save();

    await sendNotificationToUser({
      userId: dealer.user,
      type: "BUSINESS_SUBSCRIPTION_CYCLE_RESET",
      title: "Dealer cycle renewed",
      body: "Your vehicle listings have been renewed automatically for the new monthly cycle, and your ads quota has reset.",
      link: "/subscription",
      data: {
        dealerSubscriptionId: subscription._id,
        publicSubscriptionId: subscription.subId,
        cycleNumber: subscription.cycleNumber,
        totalCycles: subscription.totalCycles,
        cycleEndDate: subscription.cycleEndDate,
      },
    });

    rolledOver += 1;
  }

  return { scanned: subscriptions.length, rolledOver, skipped };
};

export const expireBusinessSubscriptionsJob = async () => {
  const now = new Date();
  const subscriptions = await DealerSubscription.find({
    status: "ACTIVE",
    endDate: { $ne: null, $lte: now },
  }).select("dealer subId planNameSnapshot endDate");

  let expired = 0;
  let renewalsActivated = 0;

  for (const subscription of subscriptions) {
    subscription.status = "EXPIRED";
    await subscription.save();
    if (await activatePendingRenewal({ expiredSubscription: subscription, now })) {
      renewalsActivated += 1;
    }
    expired += 1;
  }

  return { scanned: subscriptions.length, expired, renewalsActivated };
};
