import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import ListingPlanPurchase from "../modules/listingPlanPurchase/listingPlanPurchase.model.js";

dotenv.config();

const shouldApply = process.argv.includes("--apply");

const LEGACY_INDEX_NAMES = [
  "userPhoneSnapshot_1_userCountryCodeSnapshot_1_isFreePlan_1",
  "user_1_isFreePlan_1",
];

const run = async () => {
  await connectDB();

  const collection = ListingPlanPurchase.collection;
  const indexes = await collection.indexes();
  const existingNames = new Set(indexes.map((index) => index.name));
  const present = LEGACY_INDEX_NAMES.filter((indexName) =>
    existingNames.has(indexName),
  );
  const dropped = [];

  if (shouldApply) {
    for (const indexName of present) {
      await collection.dropIndex(indexName);
      dropped.push(indexName);
    }
  }


  console.log(
    JSON.stringify(
      {
        message: "Legacy free listing unique indexes checked",
        mode: shouldApply ? "apply" : "dry-run",
        present,
        dropped,
      },
      null,
      2,
    ),
  );

  if (!shouldApply) {
    console.log("Dry run only. Re-run with --apply to drop these indexes.");
  }
};

run()
  .catch((error) => {
    console.error("Legacy free listing index cleanup failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
