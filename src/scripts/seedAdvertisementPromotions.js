import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import {
  seedAdvertisementPromotionDefaults,
} from "../modules/advertisementPromotion/advertisementPromotion.service.js";
import {
  BAHRAIN_COUNTRY_ISO,
} from "../modules/subscriptionPlan/subscriptionPlan.countryPricing.js";

dotenv.config();

const isDryRun = process.argv.includes("--dry-run");
const countryArg = process.argv.find((arg) => arg.startsWith("--country="));
const countryIso = String(countryArg?.split("=")[1] || BAHRAIN_COUNTRY_ISO)
  .trim()
  .toUpperCase();

const seedAdvertisementPromotions = async () => {
  const result = await seedAdvertisementPromotionDefaults({
    countryIso,
    dryRun: isDryRun,
  });

  console.table(
    result.bundles.map((bundle) => ({
      countryIso: bundle.countryIso,
      code: bundle.code,
      name: bundle.name,
      baseDurationDays: bundle.baseDurationDays,
      bundlePrice: bundle.bundlePrice,
      status: bundle.status,
    })),
  );

  console.log(
    `[seedAdvertisementPromotions] ${
      isDryRun ? "Dry run OK" : "Seed complete"
    }: ${result.bundles.length} bundles + launch offer for ${countryIso}`,
  );
};

const run = async () => {
  if (!isDryRun) {
    await connectDB();
  }

  await seedAdvertisementPromotions();
};

run()
  .catch((error) => {
    console.error("[seedAdvertisementPromotions] Seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
