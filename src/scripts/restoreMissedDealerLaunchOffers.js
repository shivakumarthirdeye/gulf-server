import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import dotenv from "dotenv";
import mongoose from "mongoose";
import {
  addOfferDays,
  buildDealerSubscriptionCycleWindow,
  getDealerSubscriptionTotalCycles,
  getOfferDays,
} from "../modules/dealerSubscription/dealerSubscription.utils.js";

// The production container uses UTC for subscription cycle boundaries.
process.env.TZ = "UTC";

const { MongoClient, ObjectId, BSON } = mongoose.mongo;
const databaseName = "gulfincart_prod";
const repairName = "missed-premium-page-launch-offer-2026-11";
const bonusMonths = 2;
const premiumPlanId = new ObjectId("6a853e89db38d6df92dae232");
const featuredPlanId = new ObjectId("6a96a7d7f3c1093ca9e31fcb");
const targets = [
  { appId: "APP-3008", dealer: "6ae1a40daa80a15f3dde7bba", main: "6ae1a7e877ce4799f37c7511" },
  { appId: "APP-3009", dealer: "6ae1fd33aa80a15f3dde9639", main: "6ae200d177ce4799f37c7972" },
  { appId: "APP-3014", dealer: "6ae855cb7a0f679ae22d5856", main: "6ae88d3c823a2ccb609e382e" },
];

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const equalsId = (value, expected) => Boolean(value?.equals?.(expected));
const sameDate = (a, b) => a instanceof Date && b instanceof Date && +a === +b;
const previousValues = (document, changes) =>
  Object.fromEntries(Object.keys(changes).filter((key) => Object.hasOwn(document, key))
    .map((key) => [key, document[key]]));
const sameValues = (a, b) => BSON.EJSON.stringify(a) === BSON.EJSON.stringify(b);
const fingerprint = (value) => createHash("sha256").update(BSON.EJSON.stringify(value)).digest("hex");

async function planDealer(db, session, target, now) {
  const dealerId = new ObjectId(target.dealer);
  const dealer = await db.collection("dealers").findOne({ _id: dealerId }, {
    session,
    projection: {
      appId: 1, status: 1, isDeleted: 1, isPublished: 1, user: 1,
      "business.name": 1, "business.businessSubscriptionRef": 1, "location.country": 1,
      "adminReview.reviewedAt": 1, subscription: 1, addOnSubscriptions: 1, pendingRenewal: 1,
    },
  });
  const check = (condition, message) => assert(condition, `${target.appId}: ${message}`);
  check(dealer?.appId === target.appId && dealer.status === "APPROVED" &&
    dealer.isDeleted === false && dealer.isPublished && dealer.location?.country === "Bahrain" &&
    dealer.user && equalsId(dealer.subscription, target.main) && !dealer.pendingRenewal?.isRenewal,
  "dealer identity, approval, or renewal state has changed");

  const subs = await db.collection("dealersubscriptions").find({ dealer: dealerId }, { session }).toArray();
  const main = subs.find((sub) => equalsId(sub._id, target.main));
  const addOn = subs.find((sub) => sub.isAddOn === true);
  if (main?.launchOfferRestoration?.name === repairName) {
    const expectedEnd = addOfferDays(main.startDate, 30 + getOfferDays(bonusMonths));
    check(main.launchOfferApplied === true && main.launchOfferEnabledSnapshot === true &&
      main.launchOfferFreeMonthsSnapshot === bonusMonths && sameDate(main.endDate, expectedEnd),
    "repair audit exists but the main entitlement differs");
    return { appId: target.appId, name: dealer.business.name, alreadyRestored: true, endDate: main.endDate };
  }
  check(main && addOn && subs.length === 2 && !main.isAddOn &&
    dealer.addOnSubscriptions?.length === 1 && equalsId(dealer.addOnSubscriptions[0], addOn._id) &&
    !main.isRenewal && !addOn.isRenewal && !main.previousSubscription && !addOn.previousSubscription,
  "unexpected main, add-on, or renewal history");
  check(equalsId(main.plan, premiumPlanId) && equalsId(addOn.plan, featuredPlanId) &&
    [main, addOn].every((sub) => sub.amount === 0 && sub.currency === "BHD" &&
      sub.durationDaysSnapshot === 30 && ["ACTIVE", "EXPIRED"].includes(sub.status) &&
      sub.launchOfferApplied === false && sub.launchOfferEnabledSnapshot === false &&
      sub.launchOfferFreeMonthsSnapshot === 0 && sub.totalCycles === 1 && sub.cycleNumber === 1 &&
      !sub.lastCycleProcessedAt && !sub.launchOfferRestoration),
  "subscriptions do not match the verified 30-day purchases");

  const firstCycle = buildDealerSubscriptionCycleWindow({
    startDate: main.startDate, endDate: main.endDate,
  });
  const baseEnd = firstCycle.cycleEndDate;
  check(sameDate(main.startDate, dealer.adminReview?.reviewedAt) &&
    sameDate(baseEnd, addOfferDays(main.startDate, 30)) && now >= main.startDate &&
    [main, addOn].every((sub) => sameDate(sub.startDate, main.startDate) &&
      sameDate(sub.activatedAt, main.startDate) && sameDate(sub.endDate, baseEnd) &&
      sameDate(sub.cycleStartDate, main.startDate) && sameDate(sub.cycleEndDate, baseEnd) &&
      (now >= baseEnd || sub.status === "ACTIVE")),
  "unexpected activation or cycle dates");

  const payments = await db.collection("paymentintents").find({
    purpose: "DEALER_SUBSCRIPTION",
    $or: [{ user: dealer.user }, { "metadata.dealerId": target.dealer }],
  }, { session, projection: { user: 1, status: 1, amount: 1, currency: 1, "metadata.renewal": 1 } }).toArray();
  check(payments.length === 1 && equalsId(payments[0]._id, main.paymentIntent) &&
    equalsId(payments[0]._id, addOn.paymentIntent) && equalsId(payments[0].user, dealer.user) &&
    payments[0].status === "CAPTURED" && payments[0].amount === 0 &&
    payments[0].currency === "BHD" && !payments[0].metadata?.renewal,
  "checkout history changed");

  const quotaDocs = await db.collection("usersubscriptions").find({
    $or: [{ dealer: dealerId, subscriptionSource: "DEALER_BUSINESS" }, { dealerSubscription: main._id }],
  }, { session }).toArray();
  const [quota] = quotaDocs;
  check(quotaDocs.length === 1 && equalsId(quota._id, dealer.business.businessSubscriptionRef) &&
    equalsId(quota.dealer, dealerId) && equalsId(quota.user, dealer.user) &&
    equalsId(quota.dealerSubscription, main._id) && quota.subscriptionSource === "DEALER_BUSINESS" &&
    quota.category === "BULK_LISTING" && ["ACTIVE", "EXHAUSTED"].includes(quota.status) &&
    sameDate(quota.activatedAt, main.startDate) && sameDate(quota.expiresAt, baseEnd) &&
    quota.validityDaysSnapshot === 30 && Number.isInteger(quota.listingsUsed) && quota.listingsUsed >= 0,
  "listing entitlement changed");

  const linkedAds = await db.collection("advertisements").findOne({
    $or: [{ dealerSubscription: { $in: [main._id, addOn._id] } },
      { createdByUser: dealer.user, paymentMethod: "DEALER_PLAN", isDeleted: { $ne: true } }],
  }, { session, projection: { _id: 1 } });
  check(!linkedAds, "dealer-plan ad found; review it before repairing this subscription");

  const listings = await db.collection("vehiclelistings").find({
    isDeleted: { $ne: true },
    $or: [{ dealer: dealerId, listingSource: "DEALER_BUSINESS" },
      { dealerSubscriptionUsed: main._id }, { subscriptionUsed: quota._id }],
  }, { session, projection: {
    owner: 1, dealer: 1, listingSource: 1, status: 1, expiresAt: 1, isActive: 1,
    dealerSubscriptionUsed: 1, subscriptionUsed: 1, createdAt: 1, updatedAt: 1,
  } }).sort({ _id: 1 }).toArray();
  check(listings.every((listing) => equalsId(listing.owner, dealer.user) &&
    equalsId(listing.dealer, dealerId) && listing.listingSource === "DEALER_BUSINESS" &&
    equalsId(listing.dealerSubscriptionUsed, main._id) && equalsId(listing.subscriptionUsed, quota._id) &&
    listing.createdAt < baseEnd &&
    (listing.status !== "PUBLISHED" || sameDate(listing.expiresAt, baseEnd))),
  "listing references or dates changed");

  const bonus = { launchOfferEnabledSnapshot: true, launchOfferFreeMonthsSnapshot: bonusMonths, launchOfferApplied: true };
  const endDate = addOfferDays(baseEnd, getOfferDays(bonusMonths));
  const totalCycles = getDealerSubscriptionTotalCycles({ ...main, ...bonus });
  const cycleNumber = now >= baseEnd ? 2 : 1;
  const cycle = buildDealerSubscriptionCycleWindow({ startDate: main.startDate, endDate, cycleNumber });
  check(now < cycle.cycleEndDate, "the audited repair window has passed; review later-cycle activity manually");
  const rolledOver = cycleNumber === 2;
  const expiring = rolledOver ? listings.filter(({ status }) => ["PUBLISHED", "PENDING_REVIEW"].includes(status)) : [];
  const changes = [
    ["dealersubscriptions", main, { ...bonus, endDate, status: "ACTIVE", totalCycles, cycleNumber,
      ...cycle, lastCycleProcessedAt: rolledOver ? cycle.cycleStartDate : null }],
    ["dealersubscriptions", addOn, { endDate, status: "ACTIVE" }],
    ["usersubscriptions", quota, { expiresAt: endDate, validityDaysSnapshot: 90,
      ...(rolledOver && { activatedAt: cycle.cycleStartDate, listingsUsed: 0, status: "ACTIVE" }) }],
    ...expiring.map((listing) => ["vehiclelistings", listing,
      { status: "EXPIRED", isActive: false, expiresAt: baseEnd }]),
  ].map(([collection, document, set]) => ({
    collection, id: document._id, before: previousValues(document, { ...set, updatedAt: true }), set,
  }));

  const listingStatusCounts = {};
  for (const { status } of listings) listingStatusCounts[status] = (listingStatusCounts[status] || 0) + 1;
  return { appId: target.appId, name: dealer.business.name, startDate: main.startDate,
    previousEndDate: baseEnd, endDate, cycleNumber, totalCycles, ...cycle,
    listingStatusCounts, listingsToExpire: expiring.length,
    listingQuota: { limit: quota.activeListingCountSnapshot, usedBefore: quota.listingsUsed,
      usedAfter: rolledOver ? 0 : quota.listingsUsed },
    stateFingerprint: fingerprint({ dealer, payments, listings }), changes };
}

async function applyChanges(db, session, plans, token, now) {
  for (const plan of plans) {
    for (const [index, change] of plan.changes.entries()) {
      const { collection, id, set, before } = change;
      const expected = Object.fromEntries(Object.keys({ ...set, updatedAt: true }).map((key) =>
        [key, Object.hasOwn(before, key) ? { $eq: before[key], $exists: true } : { $exists: false }]));
      const audit = index === 0 ? { launchOfferRestoration: {
        name: repairName, appId: plan.appId, appliedAt: now, token,
        reason: "Restore two launch-offer months missed at original checkout",
        changes: plan.changes,
      } } : {};
      const result = await db.collection(collection).updateOne({ _id: id, ...expected },
        { $set: { ...set, ...audit, updatedAt: now } }, { session });
      assert(result.matchedCount === 1, `${plan.appId}: concurrent change on ${collection} ${id}`);
      const saved = await db.collection(collection).findOne({ _id: id }, { session });
      assert(saved && sameValues(previousValues(saved, { ...set, ...audit }), { ...set, ...audit }),
        `${plan.appId}: transaction verification failed`);
    }
  }
}

async function run() {
  const args = process.argv.slice(2);
  const requestedToken = args[0] === "--apply" ? args[1] : null;
  assert(args.length === 0 || (args.length === 1 && args[0] === "--dry-run") ||
    (args.length === 2 && requestedToken && /^[a-f0-9]{64}$/.test(requestedToken)),
  "Usage: node src/scripts/restoreMissedDealerLaunchOffers.js [--dry-run | --apply <dry-run-token>]");

  const { MONGO_URI } = dotenv.parse(await readFile(new URL("../../.env", import.meta.url)));
  assert(MONGO_URI, "MONGO_URI is missing from gulf-server/.env");
  const client = new MongoClient(MONGO_URI, {
    serverSelectionTimeoutMS: 8000, appName: "restore-missed-dealer-launch-offers",
  });
  try {
    const db = client.db();
    assert(db.databaseName === databaseName, `Expected database ${databaseName}; got ${db.databaseName}`);
    const topology = await db.command({ hello: 1 });
    assert(topology.setName && topology.localTime instanceof Date, "Expected replica set with a server clock");
    const clockOffset = +topology.localTime - Date.now();
    const result = await client.withSession((session) => session.withTransaction(async () => {
      const now = new Date(Date.now() + clockOffset);
      const planDoc = await db.collection("subscriptionplans").findOne({ _id: premiumPlanId }, { session });
      assert(planDoc?.planName === "Premium Page" && planDoc.launchOfferEnabled === true &&
        planDoc.launchOfferFreeMonths === bonusMonths && planDoc.launchOfferFirstPurchaseOnly === true,
      "The current Premium Page launch offer differs from the verified two-month offer");
      const plans = [];
      for (const target of targets) plans.push(await planDealer(db, session, target, now));
      if (plans.every((plan) => plan.alreadyRestored)) return { mode: "already-restored", plans };
      assert(!plans.some((plan) => plan.alreadyRestored), "Found a partial prior repair; review all records manually");

      const token = fingerprint({ repairName, databaseName, replicaSet: topology.setName, plans });
      if (requestedToken) {
        assert(token === requestedToken, "Dry-run plan changed. Run and review a new dry run before applying.");
        await applyChanges(db, session, plans, token, now);
      }
      return { mode: requestedToken ? "applied" : "dry-run", token, plans };
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }));
    console.log(JSON.stringify({ database: databaseName, ...result }, null, 2));
  } finally {
    await client.close();
  }
}

run().catch((error) => {
  console.error(String(error.message).replace(/mongodb(?:\+srv)?:\/\/\S+/g, "[redacted MongoDB URI]"));
  process.exitCode = 1;
});
