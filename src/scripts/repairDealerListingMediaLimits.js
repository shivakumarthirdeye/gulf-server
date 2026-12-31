import mongoose from "mongoose";

import connectDB from "../config/database.js";
import UserSubscription, {
  USER_SUBSCRIPTION_SOURCES,
} from "../modules/userSubscription/userSubscription.model.js";
import VehicleListing, {
  LISTING_SOURCES,
} from "../modules/vehicleListing/vehicleListing.model.js";

const shouldApply = process.argv.includes("--apply");
const DEALER_LISTING_MAX_PHOTOS = 20;
const DEALER_LISTING_MAX_VIDEOS = 1;

const dealerListingLimitFilter = {
  subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
  category: "BULK_LISTING",
  $or: [
    { maxPhotosSnapshot: { $ne: DEALER_LISTING_MAX_PHOTOS } },
    { maxVideosSnapshot: { $ne: DEALER_LISTING_MAX_VIDEOS } },
  ],
};

const dealerListingSnapshotFilter = {
  listingSource: LISTING_SOURCES.DEALER_BUSINESS,
  isDeleted: false,
  $or: [
    { "planLimitsSnapshot.maxPhotosSnapshot": { $ne: DEALER_LISTING_MAX_PHOTOS } },
    { "planLimitsSnapshot.maxVideosSnapshot": { $ne: DEALER_LISTING_MAX_VIDEOS } },
  ],
};

const limitUpdate = {
  $set: {
    maxPhotosSnapshot: DEALER_LISTING_MAX_PHOTOS,
    maxVideosSnapshot: DEALER_LISTING_MAX_VIDEOS,
  },
};

const listingUpdate = {
  $set: {
    "planLimitsSnapshot.maxPhotosSnapshot": DEALER_LISTING_MAX_PHOTOS,
    "planLimitsSnapshot.maxVideosSnapshot": DEALER_LISTING_MAX_VIDEOS,
  },
};

const logResult = (label, result) => {
  console.log(label, {
    matched: result.matchedCount ?? 0,
    modified: result.modifiedCount ?? 0,
  });
};

const run = async () => {
  await connectDB();

  const [subscriptionCount, listingCount] = await Promise.all([
    UserSubscription.countDocuments(dealerListingLimitFilter),
    VehicleListing.countDocuments(dealerListingSnapshotFilter),
  ]);

  console.log("Dealer listing media limit repair", {
    targetMaxPhotos: DEALER_LISTING_MAX_PHOTOS,
    targetMaxVideos: DEALER_LISTING_MAX_VIDEOS,
    subscriptionCount,
    listingCount,
    mode: shouldApply ? "apply" : "dry-run",
  });

  if (!shouldApply) {
    console.log("Dry run only. Re-run with --apply to write changes.");
    return;
  }

  logResult(
    "Dealer business listing subscriptions",
    await UserSubscription.updateMany(dealerListingLimitFilter, limitUpdate),
  );
  logResult(
    "Dealer business listing snapshots",
    await VehicleListing.updateMany(dealerListingSnapshotFilter, listingUpdate),
  );
};

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
