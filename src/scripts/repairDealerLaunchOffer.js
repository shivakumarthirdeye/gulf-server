import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Dealer from "../modules/dealer/dealer.model.js";
import DealerSubscription from "../modules/dealerSubscription/dealerSubscription.model.js";
import {
  addOfferDays,
  getOfferDays,
} from "../modules/dealerSubscription/dealerSubscription.utils.js";
import UserSubscription from "../modules/userSubscription/userSubscription.model.js";

dotenv.config();

const DEFAULT_USER_ID = "6a8c5b593a0e4ad642a9a242";
const APPLY_FLAG = "--apply";
const DRY_RUN_FLAG = "--dry-run";

const args = process.argv.slice(2);
const shouldApply = args.includes(APPLY_FLAG);
const userArg = args.find((arg) => arg.startsWith("--user="));
const userId = userArg ? userArg.split("=")[1] : DEFAULT_USER_ID;

if (args.includes(APPLY_FLAG) && args.includes(DRY_RUN_FLAG)) {
  throw new Error("Use either --apply or --dry-run, not both.");
}

if (!mongoose.Types.ObjectId.isValid(userId)) {
  throw new Error(`Invalid user id: ${userId}`);
}

const diffDays = (startDate, endDate) =>
  Math.max(1, Math.round((endDate - startDate) / (1000 * 60 * 60 * 24)));

const summarizeSubscription = (subscription) => ({
  _id: subscription?._id?.toString(),
  subId: subscription?.subId,
  planNameSnapshot: subscription?.planNameSnapshot,
  status: subscription?.status,
  startDate: subscription?.startDate,
  endDate: subscription?.endDate,
  durationDaysSnapshot: subscription?.durationDaysSnapshot,
  launchOfferApplied: subscription?.launchOfferApplied,
  launchOfferFreeMonthsSnapshot: subscription?.launchOfferFreeMonthsSnapshot,
  isAddOn: subscription?.isAddOn,
  promotionTypeSnapshot: subscription?.promotionTypeSnapshot,
});

const run = async () => {
  await connectDB();

  const dealer = await Dealer.findOne({
    user: new mongoose.Types.ObjectId(userId),
  });

  if (!dealer) {
    throw new Error(`Dealer not found for user ${userId}`);
  }

  if (!dealer.subscription) {
    throw new Error(`Dealer ${dealer._id} has no main subscription`);
  }

  const subscription = await DealerSubscription.findOne({
    _id: dealer.subscription,
    isAddOn: { $ne: true },
  });

  if (!subscription) {
    throw new Error(`Main dealer subscription not found for dealer ${dealer._id}`);
  }

  if (!subscription.startDate || !subscription.endDate) {
    throw new Error(
      `Subscription ${subscription._id} is not activated yet; approve/activate first.`,
    );
  }

  const launchOfferFreeMonths = Number(
    subscription.launchOfferFreeMonthsSnapshot || 0,
  );
  const offerDays = getOfferDays(launchOfferFreeMonths);

  if (subscription.launchOfferApplied) {
    console.log(
      JSON.stringify(
        {
          mode: shouldApply ? "apply" : "dry-run",
          message: "Launch offer is already applied. No change needed.",
          dealerId: dealer._id,
          userId,
          subscription: summarizeSubscription(subscription),
        },
        null,
        2,
      ),
    );
    return;
  }

  if (!offerDays) {
    throw new Error(
      `Subscription ${subscription._id} has no launch offer months snapshot.`,
    );
  }

  const oldEndDate = new Date(subscription.endDate);
  const newEndDate = addOfferDays(oldEndDate, offerDays);
  const validityDays = diffDays(new Date(subscription.startDate), newEndDate);
  const addOnIds = Array.isArray(dealer.addOnSubscriptions)
    ? dealer.addOnSubscriptions
    : [];

  const businessSubscriptionId = dealer.business?.businessSubscriptionRef || null;

  const plannedUpdates = {
    dealerSubscription: {
      filter: { _id: subscription._id },
      set: {
        endDate: newEndDate,
        launchOfferApplied: true,
        launchOfferFreeMonthsSnapshot: launchOfferFreeMonths,
      },
    },
    addOnSubscriptions: addOnIds.length
      ? {
          filter: { _id: { $in: addOnIds } },
          set: { endDate: newEndDate },
        }
      : null,
    businessListingSubscription: businessSubscriptionId
      ? {
          filter: { _id: businessSubscriptionId },
          set: {
            expiresAt: newEndDate,
            validityDaysSnapshot: validityDays,
          },
        }
      : null,
  };

  const result = {
    mode: shouldApply ? "apply" : "dry-run",
    userId,
    dealerId: dealer._id.toString(),
    oldSubscription: summarizeSubscription(subscription),
    repair: {
      offerDays,
      oldEndDate,
      newEndDate,
      validityDays,
      addOnSubscriptionCount: addOnIds.length,
      businessSubscriptionId: businessSubscriptionId?.toString() || null,
    },
    updates: {},
  };

  if (!shouldApply) {
    result.message = "Dry run only. Re-run with --apply to update the database.";
    result.plannedUpdates = plannedUpdates;
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      result.updates.dealerSubscription = await DealerSubscription.updateOne(
        plannedUpdates.dealerSubscription.filter,
        { $set: plannedUpdates.dealerSubscription.set },
        { session },
      );

      if (plannedUpdates.addOnSubscriptions) {
        result.updates.addOnSubscriptions = await DealerSubscription.updateMany(
          plannedUpdates.addOnSubscriptions.filter,
          { $set: plannedUpdates.addOnSubscriptions.set },
          { session },
        );
      }

      if (plannedUpdates.businessListingSubscription) {
        result.updates.businessListingSubscription = await UserSubscription.updateOne(
          plannedUpdates.businessListingSubscription.filter,
          { $set: plannedUpdates.businessListingSubscription.set },
          { session },
        );
      }
    });
  } finally {
    await session.endSession();
  }

  result.message = "Dealer launch offer repaired.";
  console.log(JSON.stringify(result, null, 2));
};

run()
  .catch((error) => {
    console.error("Dealer launch offer repair failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
