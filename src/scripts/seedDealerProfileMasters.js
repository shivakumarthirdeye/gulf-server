import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import { ADVERTISEMENT_BUSINESS_CATEGORIES } from "../modules/advertisement/advertisementBusiness.constants.js";
import DealerProfileMaster from "../modules/catalog/models/dealerProfileMaster.model.js";

dotenv.config();

const isDryRun = process.argv.includes("--dry-run");

const masters = [
  {
    key: "businessCategory",
    label: "Business Category",
    isRequired: true,
    options: ADVERTISEMENT_BUSINESS_CATEGORIES,
  },
  {
    key: "businessType",
    label: "Business Type",
    isRequired: false,
    options: [
      "Individual Dealer",
      "Multi-Brand Dealer",
      "Authorized Dealer",
    ],
  },
];

const toOptions = (options) =>
  options.map((option) => ({
    label: option.label || option,
    value: option.code || option.value || option.label || option,
    isActive: true,
  }));

const seedDealerProfileMasters = async () => {
  await connectDB();

  for (const master of masters) {
    const payload = {
      ...master,
      isActive: true,
      options: toOptions(master.options),
    };

    if (isDryRun) {
      console.log(`[seedDealerProfileMasters] Would upsert ${master.key}`);
      continue;
    }

    await DealerProfileMaster.findOneAndUpdate(
      { key: master.key },
      { $set: payload },
      { upsert: true, new: true },
    );
  }

  console.log(
    `[seedDealerProfileMasters] ${isDryRun ? "Dry run OK" : "Seed complete"}: ${masters.length} dealer profile masters processed`,
  );

  await mongoose.connection.close();
};

seedDealerProfileMasters().catch((error) => {
  console.error("[seedDealerProfileMasters] Failed", error);
  process.exit(1);
});
