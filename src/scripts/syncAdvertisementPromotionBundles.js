import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import {
  syncAdvertisementPromotionBundleDefaults,
} from "../modules/advertisementPromotion/advertisementPromotion.service.js";
import {
  BAHRAIN_COUNTRY_ISO,
} from "../modules/subscriptionPlan/subscriptionPlan.countryPricing.js";

dotenv.config();

const isApply = process.argv.includes("--apply");
const countryArg = process.argv.find((arg) => arg.startsWith("--country="));
const countryIso = String(countryArg?.split("=")[1] || BAHRAIN_COUNTRY_ISO)
  .trim()
  .toUpperCase();

const run = async () => {
  await connectDB();

  const result = await syncAdvertisementPromotionBundleDefaults({
    countryIso,
    dryRun: !isApply,
  });

  console.table(
    result.bundles.map((bundle) => ({
      countryIso: bundle.countryIso,
      code: bundle.code,
      action: bundle.action,
      name: bundle.after.name,
      bundlePrice: bundle.after.bundlePrice,
      status: bundle.after.status,
      items: bundle.after.items
        .map((item) => `${item.category} x${item.quantity}`)
        .join(", "),
    })),
  );

  console.log(
    `[syncAdvertisementPromotionBundles] ${
      isApply ? "Applied" : "Dry run"
    }: ${result.bundles.length} bundle configs for ${result.countryIso}`,
  );
};

run()
  .catch((error) => {
    console.error("[syncAdvertisementPromotionBundles] Failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
