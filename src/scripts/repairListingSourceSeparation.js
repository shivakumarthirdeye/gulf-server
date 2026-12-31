import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Dealer from "../modules/dealer/dealer.model.js";
import UserSubscription, {
  USER_SUBSCRIPTION_SOURCES,
} from "../modules/userSubscription/userSubscription.model.js";
import VehicleListing, {
  LISTING_SOURCES,
} from "../modules/vehicleListing/vehicleListing.model.js";

const shouldApply = process.argv.includes("--apply");

const logResult = (label, result) => {
  console.log(label, {
    matched: result.matchedCount ?? 0,
    modified: result.modifiedCount ?? 0,
  });
};

const run = async () => {
  await connectDB();

  const dealers = await Dealer.find({
    user: { $ne: null },
    "business.businessSubscriptionRef": { $ne: null },
  }).select("_id user subscription business.businessSubscriptionRef");

  console.log(`Found ${dealers.length} dealer business subscription references`);

  if (!shouldApply) {
    console.log("Dry run only. Re-run with --apply to write changes.");
  }

  for (const dealer of dealers) {
    const businessSubscriptionRef = dealer.business.businessSubscriptionRef;

    const subscriptionFilter = {
      _id: businessSubscriptionRef,
      user: dealer.user,
      category: "BULK_LISTING",
    };
    const subscriptionUpdate = {
      $set: {
        subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
        dealer: dealer._id,
        dealerSubscription: dealer.subscription || null,
      },
    };

    const listingFilter = {
      owner: dealer.user,
      subscriptionUsed: businessSubscriptionRef,
      isBulkListing: true,
      isDeleted: false,
    };
    const listingUpdate = {
      $set: {
        listingSource: LISTING_SOURCES.DEALER_BUSINESS,
        dealer: dealer._id,
        dealerSubscriptionUsed: dealer.subscription || null,
      },
    };

    if (shouldApply) {
      logResult(
        `Dealer ${dealer._id} subscription`,
        await UserSubscription.updateMany(subscriptionFilter, subscriptionUpdate)
      );
      logResult(
        `Dealer ${dealer._id} listings`,
        await VehicleListing.updateMany(listingFilter, listingUpdate)
      );
    } else {
      const [subscriptionCount, listingCount] = await Promise.all([
        UserSubscription.countDocuments(subscriptionFilter),
        VehicleListing.countDocuments(listingFilter),
      ]);
      console.log(`Dealer ${dealer._id}`, { subscriptionCount, listingCount });
    }
  }

  const fallbackUpdates = [
    {
      label: "Admin listings",
      filter: { createdByAdmin: true },
      update: { $set: { listingSource: LISTING_SOURCES.ADMIN } },
      model: VehicleListing,
    },
    {
      label: "User bulk listings",
      filter: {
        createdByAdmin: { $ne: true },
        isBulkListing: true,
        listingSource: { $ne: LISTING_SOURCES.DEALER_BUSINESS },
      },
      update: { $set: { listingSource: LISTING_SOURCES.USER_BULK } },
      model: VehicleListing,
    },
    {
      label: "User individual listings",
      filter: {
        createdByAdmin: { $ne: true },
        isBulkListing: { $ne: true },
        listingSource: { $nin: [LISTING_SOURCES.DEALER_BUSINESS, LISTING_SOURCES.ADMIN] },
      },
      update: { $set: { listingSource: LISTING_SOURCES.USER_INDIVIDUAL } },
      model: VehicleListing,
    },
    {
      label: "Normal user subscriptions",
      filter: { subscriptionSource: { $exists: false } },
      update: { $set: { subscriptionSource: USER_SUBSCRIPTION_SOURCES.USER_PURCHASE } },
      model: UserSubscription,
    },
  ];

  for (const item of fallbackUpdates) {
    if (shouldApply) {
      logResult(item.label, await item.model.updateMany(item.filter, item.update));
    } else {
      console.log(item.label, {
        matched: await item.model.countDocuments(item.filter),
      });
    }
  }
};

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
