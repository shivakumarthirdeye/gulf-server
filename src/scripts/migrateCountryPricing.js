import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Advertisement from "../modules/advertisement/advertisement.model.js";
import AdvertisementSubscription from "../modules/advertisementSubscription/advertisementSubscription.model.js";
import DealerSubscription from "../modules/dealerSubscription/dealerSubscription.model.js";
import ListingPlanPurchase from "../modules/listingPlanPurchase/listingPlanPurchase.model.js";
import SubscriptionPlan from "../modules/subscriptionPlan/subscriptionPlan.model.js";
import {
  BAHRAIN_COUNTRY_ISO,
  getCurrencyForCountry,
  getPlanLegacyBahrainPricing,
} from "../modules/subscriptionPlan/subscriptionPlan.countryPricing.js";
import User from "../modules/user/user.model.js";
import UserSubscription from "../modules/userSubscription/userSubscription.model.js";

dotenv.config();

const APPLY_FLAG = "--apply";
const DRY_RUN_FLAG = "--dry-run";
const BATCH_SIZE = 500;
const LEGACY_FREE_LISTING_INDEX_NAMES = [
  "userPhoneSnapshot_1_userCountryCodeSnapshot_1_isFreePlan_1",
  "user_1_isFreePlan_1",
];

const args = new Set(process.argv.slice(2));
const shouldApply = args.has(APPLY_FLAG);

if (args.has(APPLY_FLAG) && args.has(DRY_RUN_FLAG)) {
  throw new Error("Use either --apply or --dry-run, not both.");
}

const isMissingString = (value) => !String(value || "").trim();

const countMissingBahrainPricing = (Model) =>
  Model.countDocuments({
    countryPricing: {
      $not: {
        $elemMatch: { countryIso: BAHRAIN_COUNTRY_ISO },
      },
    },
  });

const getLegacyAdvertisementBahrainPricing = (subscription) => ({
  countryIso: BAHRAIN_COUNTRY_ISO,
  countryName: "Bahrain",
  currency: getCurrencyForCountry(BAHRAIN_COUNTRY_ISO),
  pricingTiers: subscription.pricingTiers || [],
  status: subscription.status === "ACTIVE" ? "ACTIVE" : "INACTIVE",
});

const pushMissingBahrainPlanPricing = async () => {
  const cursor = SubscriptionPlan.find({
    countryPricing: {
      $not: {
        $elemMatch: { countryIso: BAHRAIN_COUNTRY_ISO },
      },
    },
  }).cursor();

  let updated = 0;

  for await (const plan of cursor) {
    const result = await SubscriptionPlan.updateOne(
      {
        _id: plan._id,
        countryPricing: {
          $not: {
            $elemMatch: { countryIso: BAHRAIN_COUNTRY_ISO },
          },
        },
      },
      {
        $push: {
          countryPricing: getPlanLegacyBahrainPricing(plan),
        },
      },
    );

    updated += result.modifiedCount || 0;
  }

  return updated;
};

const pushMissingBahrainAdvertisementPricing = async () => {
  const cursor = AdvertisementSubscription.find({
    countryPricing: {
      $not: {
        $elemMatch: { countryIso: BAHRAIN_COUNTRY_ISO },
      },
    },
  }).cursor();

  let updated = 0;

  for await (const subscription of cursor) {
    const result = await AdvertisementSubscription.updateOne(
      {
        _id: subscription._id,
        countryPricing: {
          $not: {
            $elemMatch: { countryIso: BAHRAIN_COUNTRY_ISO },
          },
        },
      },
      {
        $push: {
          countryPricing: getLegacyAdvertisementBahrainPricing(subscription),
        },
      },
    );

    updated += result.modifiedCount || 0;
  }

  return updated;
};

const updateMissingCurrency = async (Model) => {
  const filter = {
    $or: [
      { currency: { $exists: false } },
      { currency: null },
      { currency: "" },
    ],
  };
  const count = await Model.countDocuments(filter);

  if (!shouldApply) {
    return { matched: count, modified: 0 };
  }

  const result = await Model.updateMany(filter, {
    $set: { currency: getCurrencyForCountry(BAHRAIN_COUNTRY_ISO) },
  });

  return { matched: count, modified: result.modifiedCount || 0 };
};

const backfillListingPurchaseUserSnapshots = async () => {
  const filter = {
    $or: [
      { userCountryIsoSnapshot: { $exists: false } },
      { userCountryIsoSnapshot: "" },
      { userCountryCodeSnapshot: { $exists: false } },
      { userCountryCodeSnapshot: "" },
      { userPhoneSnapshot: { $exists: false } },
      { userPhoneSnapshot: "" },
    ],
  };
  const matched = await ListingPlanPurchase.countDocuments(filter);

  if (!shouldApply) {
    return { matched, modified: 0 };
  }

  const userCache = new Map();
  const operations = [];
  let modified = 0;

  const flush = async () => {
    if (!operations.length) return;

    const result = await ListingPlanPurchase.bulkWrite(operations, {
      ordered: false,
    });
    modified += result.modifiedCount || 0;
    operations.length = 0;
  };

  const cursor = ListingPlanPurchase.find(filter)
    .select("user userCountryIsoSnapshot userCountryCodeSnapshot userPhoneSnapshot")
    .cursor();

  for await (const purchase of cursor) {
    const userId = String(purchase.user || "");

    if (userId && !userCache.has(userId)) {
      const user = await User.findById(userId)
        .select("countryIso countryCode phone")
        .lean();
      userCache.set(userId, user || null);
    }

    const user = userCache.get(userId);
    const set = {};

    if (isMissingString(purchase.userCountryIsoSnapshot)) {
      set.userCountryIsoSnapshot = user?.countryIso || BAHRAIN_COUNTRY_ISO;
    }

    if (isMissingString(purchase.userCountryCodeSnapshot)) {
      set.userCountryCodeSnapshot = user?.countryCode || "+973";
    }

    if (isMissingString(purchase.userPhoneSnapshot) && user?.phone) {
      set.userPhoneSnapshot = user.phone;
    }

    if (!Object.keys(set).length) continue;

    operations.push({
      updateOne: {
        filter: { _id: purchase._id },
        update: { $set: set },
      },
    });

    if (operations.length >= BATCH_SIZE) {
      await flush();
    }
  }

  await flush();

  return { matched, modified };
};

const dropLegacyFreeListingIndexes = async () => {
  const indexes = await ListingPlanPurchase.collection.indexes();
  const existingIndexNames = new Set(indexes.map((index) => index.name));
  const present = LEGACY_FREE_LISTING_INDEX_NAMES.filter((indexName) =>
    existingIndexNames.has(indexName),
  );

  if (!shouldApply) {
    return { present, dropped: [] };
  }

  const dropped = [];

  for (const indexName of present) {
    await ListingPlanPurchase.collection.dropIndex(indexName);
    dropped.push(indexName);
  }

  return { present, dropped };
};

const run = async () => {
  await connectDB();

  const dryRun = !shouldApply;
  const before = {
    subscriptionPlansMissingBahrainPricing:
      await countMissingBahrainPricing(SubscriptionPlan),
    advertisementSubscriptionsMissingBahrainPricing:
      await countMissingBahrainPricing(AdvertisementSubscription),
  };

  const results = {
    mode: dryRun ? "dry-run" : "apply",
    safety:
      "Existing countryPricing entries are preserved. Only missing Bahrain pricing and missing legacy currency/snapshot fields are backfilled.",
    before,
    subscriptionPlans: {
      missingBahrainPricing: before.subscriptionPlansMissingBahrainPricing,
      updated: shouldApply ? await pushMissingBahrainPlanPricing() : 0,
    },
    advertisementSubscriptions: {
      missingBahrainPricing:
        before.advertisementSubscriptionsMissingBahrainPricing,
      updated: shouldApply
        ? await pushMissingBahrainAdvertisementPricing()
        : 0,
    },
    userSubscriptionsCurrency: await updateMissingCurrency(UserSubscription),
    dealerSubscriptionsCurrency: await updateMissingCurrency(DealerSubscription),
    listingPlanPurchasesCurrency: await updateMissingCurrency(
      ListingPlanPurchase,
    ),
    advertisementsCurrency: await updateMissingCurrency(Advertisement),
    listingPlanPurchaseUserSnapshots:
      await backfillListingPurchaseUserSnapshots(),
    legacyFreeListingIndexes: await dropLegacyFreeListingIndexes(),
  };

  console.log(JSON.stringify(results, null, 2));

  if (dryRun) {
    console.log(
      "Dry run only. Re-run with --apply to write these changes to MongoDB.",
    );
  }
};

run()
  .catch((error) => {
    console.error("Country pricing migration failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
