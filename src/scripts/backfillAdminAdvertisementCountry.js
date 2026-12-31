import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Advertisement from "../modules/advertisement/advertisement.model.js";

dotenv.config();

const isApply = process.argv.includes("--apply");
const overwriteExisting = process.argv.includes("--overwrite");

const BAHRAIN_DETAILS = {
  "details.countryIso": "BH",
  "details.countryNameSnapshot": "Bahrain",
};

const buildFilter = () => {
  const filter = {
    createdByAdmin: { $ne: null },
    isDeleted: false,
  };

  if (!overwriteExisting) {
    filter.$or = [
      { "details.countryIso": { $exists: false } },
      { "details.countryIso": null },
      { "details.countryIso": "" },
    ];
  }

  return filter;
};

const run = async () => {
  await connectDB();

  const filter = buildFilter();
  const matched = await Advertisement.countDocuments(filter);

  console.log(
    `${isApply ? "Backfilling" : "Would backfill"} ${matched} admin-created advertisements to Bahrain`,
  );

  if (matched > 0 && isApply) {
    const result = await Advertisement.updateMany(filter, {
      $set: BAHRAIN_DETAILS,
    });

    console.log(`Updated ${result.modifiedCount} advertisements`);
  }

  if (!isApply) {
    console.log("Dry run only. Re-run with --apply to update records.");
  }

  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("[backfillAdminAdvertisementCountry]", error);
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  process.exit(1);
});
