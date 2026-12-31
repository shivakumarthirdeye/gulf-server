import VehicleListing from "../../vehicleListing/vehicleListing.model.js";
import {
  sendListingExpiryEmailNotification,
  sendNotificationToUser,
} from "../notification.service.js";
import {
  getDayWindowFromNow,
  hasNotificationForEntity,
} from "./notificationJob.utils.js";

export const sendListingExpiryRemindersJob = async () => {
  const { start, end } = getDayWindowFromNow(3);
  const listings = await VehicleListing.find({
    owner: { $ne: null },
    status: "PUBLISHED",
    isDeleted: { $ne: true },
    expiresAt: { $gte: start, $lte: end },
  }).select("owner listingId vehicleInfo.title expiresAt");

  let sent = 0;
  let skipped = 0;

  for (const listing of listings) {
    const alreadySent = await hasNotificationForEntity({
      type: "LISTING_EXPIRING_SOON",
      entityKey: "listingId",
      entityId: listing._id,
    });

    if (alreadySent) {
      skipped += 1;
      continue;
    }

    await sendNotificationToUser({
      userId: listing.owner,
      type: "LISTING_EXPIRING_SOON",
      title: "Listing expiring in 3 days",
      body: `${
        listing.vehicleInfo?.title || "Your listing"
      } expires soon. Renew it to keep it visible.`,
      link: "/profile/my-listings",
      data: {
        listingId: listing._id,
        publicListingId: listing.listingId,
        expiresAt: listing.expiresAt,
      },
    });

    await sendListingExpiryEmailNotification({
      listingId: listing._id,
      status: "expiring-soon",
    });

    sent += 1;
  }

  return { scanned: listings.length, sent, skipped };
};

export const expireListingsJob = async () => {
  const now = new Date();
  const listings = await VehicleListing.find({
    owner: { $ne: null },
    status: "PUBLISHED",
    isDeleted: { $ne: true },
    expiresAt: { $ne: null, $lte: now },
  }).select("owner listingId vehicleInfo.title expiresAt");

  let expired = 0;
  let notified = 0;

  for (const listing of listings) {
    listing.status = "EXPIRED";
    await listing.save();
    expired += 1;

    const alreadySent = await hasNotificationForEntity({
      type: "LISTING_EXPIRED",
      entityKey: "listingId",
      entityId: listing._id,
    });

    if (alreadySent) {
      continue;
    }

    await sendNotificationToUser({
      userId: listing.owner,
      type: "LISTING_EXPIRED",
      title: "Listing expired",
      body: `${
        listing.vehicleInfo?.title || "Your listing"
      } has expired and is no longer visible to buyers.`,
      link: "/profile/my-listings",
      data: {
        listingId: listing._id,
        publicListingId: listing.listingId,
        expiresAt: listing.expiresAt,
      },
    });

    await sendListingExpiryEmailNotification({
      listingId: listing._id,
      status: "expired",
    });

    notified += 1;
  }

  return { scanned: listings.length, expired, notified };
};
