/*
| One-time repair: bring back dealer listings that were EXPIRED by the monthly
| cycle reset while the dealer's subscription is still active.
|
| Restores only listings that:
|   - are dealer-business listings, EXPIRED, not deleted
|   - belong to a dealer subscription that is ACTIVE and has not ended
| Each restored listing becomes PUBLISHED + active until the end of the
| subscription's current cycle (later cycles renew it automatically).
| The dealer's listing quota is recalculated to match.
|
| Usage:
|   node src/scripts/restoreExpiredDealerListings.js            (preview, changes nothing)
|   node src/scripts/restoreExpiredDealerListings.js --apply    (restore + write backup file)
|   node src/scripts/restoreExpiredDealerListings.js --undo <backup.json>
|
| Listings whose subscription has ENDED are left expired, unless the client
| asks to restore them too:  --include-ended-days=30  (live for 30 more days;
| their quota is not touched because that subscription is over).
*/
import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

import VehicleListing, { LISTING_SOURCES } from "../modules/vehicleListing/vehicleListing.model.js";
import DealerSubscription from "../modules/dealerSubscription/dealerSubscription.model.js";
import UserSubscription from "../modules/userSubscription/userSubscription.model.js";
import Dealer from "../modules/dealer/dealer.model.js";
import { getDealerSubscriptionCycleEndDate } from "../modules/dealerSubscription/dealerSubscription.utils.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const undoFile = args.includes("--undo") ? args[args.indexOf("--undo") + 1] : null;
const endedArg = args.find((arg) => arg.startsWith("--include-ended-days="));
const includeEndedDays = endedArg ? Number(endedArg.split("=")[1]) : 0;
if (endedArg && !(Number.isInteger(includeEndedDays) && includeEndedDays > 0 && includeEndedDays <= 365)) {
  throw new Error("--include-ended-days must be a whole number of days between 1 and 365");
}

const restore = async () => {
  const now = new Date();
  const expired = await VehicleListing.find({
    listingSource: LISTING_SOURCES.DEALER_BUSINESS,
    status: "EXPIRED",
    isDeleted: false,
    dealerSubscriptionUsed: { $ne: null },
  }).select("_id listingId dealer dealerSubscriptionUsed status isActive expiresAt vehicleInfo.title isBlocked").lean();

  const subscriptionIds = [...new Set(expired.map((listing) => String(listing.dealerSubscriptionUsed)))];
  const activeSubscriptions = await DealerSubscription.find({
    _id: { $in: subscriptionIds },
    status: "ACTIVE",
    endDate: { $gt: now },
  });
  const subscriptionById = new Map(activeSubscriptions.map((subscription) => [String(subscription._id), subscription]));

  const plan = [];
  let skippedEndedSubscription = 0;
  const endedPlan = [];
  const endedSubscriptions = includeEndedDays
    ? new Map((await DealerSubscription.find({ _id: { $in: subscriptionIds } }).select("_id subId dealer status endDate").lean())
      .map((subscription) => [String(subscription._id), subscription]))
    : new Map();
  for (const listing of expired) {
    const subscription = subscriptionById.get(String(listing.dealerSubscriptionUsed));
    if (!subscription) {
      if (includeEndedDays) {
        endedPlan.push({ listing, subscription: endedSubscriptions.get(String(listing.dealerSubscriptionUsed)), expiresAt: new Date(now.getTime() + includeEndedDays * 86400000) });
      } else {
        skippedEndedSubscription += 1;
      }
      continue;
    }
    const cycleEnd = getDealerSubscriptionCycleEndDate(subscription) || subscription.endDate;
    // If the current cycle already ended (the rollover job will advance it within minutes),
    // keep the listing live until the subscription end at most, never in the past.
    const expiresAt = cycleEnd > now ? cycleEnd : subscription.endDate;
    plan.push({ listing, subscription, expiresAt });
  }

  // Per subscription: how many listings will be live, versus its listing limit.
  const bySubscription = new Map();
  for (const item of plan) {
    const key = String(item.subscription._id);
    if (!bySubscription.has(key)) bySubscription.set(key, { subscription: item.subscription, restore: [] });
    bySubscription.get(key).restore.push(item);
  }

  const report = [];
  for (const { subscription, restore: items } of bySubscription.values()) {
    const dealer = await Dealer.findById(subscription.dealer).select("business.name business.businessSubscriptionRef");
    const alreadyLive = await VehicleListing.countDocuments({
      dealerSubscriptionUsed: subscription._id,
      listingSource: LISTING_SOURCES.DEALER_BUSINESS,
      status: "PUBLISHED",
      isSold: { $ne: true },
      isDeleted: false,
    });
    const businessSubscription = dealer?.business?.businessSubscriptionRef
      ? await UserSubscription.findOne({ _id: dealer.business.businessSubscriptionRef, dealerSubscription: subscription._id })
        .select("activeListingCountSnapshot listingsUsed status")
      : null;
    report.push({
      dealer: dealer?.business?.name || String(subscription.dealer),
      subscription: subscription.subId || String(subscription._id),
      restore: items.length,
      alreadyLive,
      liveAfter: alreadyLive + items.filter((item) => !item.listing.isBlocked).length,
      limit: businessSubscription?.activeListingCountSnapshot ?? "unlimited",
      businessSubscription,
      items,
    });
  }

  console.log(`Expired dealer listings found: ${expired.length}`);
  console.log(`  to restore (subscription still active): ${plan.length}`);
  console.log(`  left expired (subscription already ended): ${skippedEndedSubscription}`);
  if (includeEndedDays) {
    console.log(`  subscription ended, restoring for ${includeEndedDays} days (until ${new Date(now.getTime() + includeEndedDays * 86400000).toISOString().slice(0, 10)}): ${endedPlan.length}`);
    const byDealer = {};
    for (const { listing, subscription } of endedPlan) {
      const key = String(listing.dealer);
      byDealer[key] ??= { dealer: key, subscription: subscription?.subId || String(listing.dealerSubscriptionUsed), subscriptionEnded: subscription?.endDate?.toISOString().slice(0, 10) || "-", restore: 0 };
      byDealer[key].restore += 1;
    }
    for (const row of Object.values(byDealer)) {
      // eslint-disable-next-line no-await-in-loop
      row.dealer = (await Dealer.findById(row.dealer).select("business.name").lean())?.business?.name || row.dealer;
    }
    console.table(Object.values(byDealer));
  }
  console.table(report.map(({ dealer, subscription, restore: count, alreadyLive, liveAfter, limit }) => ({
    dealer, subscription, restore: count, alreadyLive, liveAfter, limit,
    overLimit: typeof limit === "number" && liveAfter > limit ? "YES" : "",
  })));

  if (!apply) {
    console.log("\nPreview only - nothing was changed. Run with --apply to restore.");
    return;
  }

  const backup = { createdAt: now.toISOString(), listings: [], businessSubscriptions: [] };
  for (const { listing, expiresAt } of endedPlan) {
    backup.listings.push({ _id: String(listing._id), status: listing.status, isActive: listing.isActive, expiresAt: listing.expiresAt });
    await VehicleListing.updateOne(
      { _id: listing._id, status: "EXPIRED" },
      { $set: { status: "PUBLISHED", isActive: true, expiresAt } },
    );
  }
  for (const entry of report) {
    for (const { listing, expiresAt } of entry.items) {
      backup.listings.push({ _id: String(listing._id), status: listing.status, isActive: listing.isActive, expiresAt: listing.expiresAt });
      await VehicleListing.updateOne(
        { _id: listing._id, status: "EXPIRED" },
        { $set: { status: "PUBLISHED", isActive: true, expiresAt } },
      );
    }
    if (entry.businessSubscription) {
      const { businessSubscription } = entry;
      const live = await VehicleListing.countDocuments({
        dealerSubscriptionUsed: entry.items[0].subscription._id,
        listingSource: LISTING_SOURCES.DEALER_BUSINESS,
        status: "PUBLISHED",
        isSold: { $ne: true },
        isDeleted: false,
      });
      const limit = businessSubscription.activeListingCountSnapshot;
      backup.businessSubscriptions.push({ _id: String(businessSubscription._id), listingsUsed: businessSubscription.listingsUsed, status: businessSubscription.status });
      await UserSubscription.updateOne(
        { _id: businessSubscription._id },
        { $set: { listingsUsed: live, status: limit !== null && limit !== undefined && live >= limit ? "EXHAUSTED" : "ACTIVE" } },
      );
    }
  }

  const file = path.resolve(`restore-expired-dealer-listings-backup-${now.toISOString().replace(/[:.]/g, "-")}.json`);
  fs.writeFileSync(file, JSON.stringify(backup, null, 2));
  console.log(`\nRestored ${backup.listings.length} listings. Undo file: ${file}`);
};

const undo = async (file) => {
  const backup = JSON.parse(fs.readFileSync(file, "utf8"));
  for (const listing of backup.listings) {
    await VehicleListing.updateOne({ _id: listing._id }, {
      $set: { status: listing.status, isActive: listing.isActive, expiresAt: listing.expiresAt ? new Date(listing.expiresAt) : null },
    });
  }
  for (const subscription of backup.businessSubscriptions) {
    await UserSubscription.updateOne({ _id: subscription._id }, { $set: { listingsUsed: subscription.listingsUsed, status: subscription.status } });
  }
  console.log(`Undone: ${backup.listings.length} listings, ${backup.businessSubscriptions.length} quotas restored to their previous values.`);
};

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Connected to ${mongoose.connection.host}/${mongoose.connection.name} (${apply ? "APPLY" : undoFile ? "UNDO" : "PREVIEW"})\n`);
  if (undoFile) await undo(undoFile);
  else await restore();
};

run()
  .catch((error) => {
    console.error("[restoreExpiredDealerListings]", error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
