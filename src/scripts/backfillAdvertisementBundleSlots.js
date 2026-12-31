import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Advertisement from "../modules/advertisement/advertisement.model.js";
import { ensureBundleAdvertisementSlotsService } from "../modules/advertisement/advertisement.service.js";

dotenv.config();

const isDryRun = !process.argv.includes("--apply");

const countBundleSlots = (items = []) =>
  items.reduce((total, item) => total + Math.max(1, Number(item.quantity || 1)), 0);

const run = async () => {
  await connectDB();

  const cursor = Advertisement.find({
    packageType: "BUNDLE",
    paymentStatus: "PAID",
    bundleParentAdvertisement: null,
    isDeleted: false,
  }).cursor();

  let scanned = 0;
  let changed = 0;

  for await (const parent of cursor) {
    scanned += 1;

    const expectedSlots = countBundleSlots(parent.bundleItemsSnapshot || []);
    if (!expectedSlots) continue;

    const existingSlots = await Advertisement.countDocuments({
      bundleParentAdvertisement: parent._id,
      isDeleted: false,
    });

    if (existingSlots >= expectedSlots) continue;

    changed += 1;
    console.log(
      `${isDryRun ? "Would create" : "Creating"} ${expectedSlots - existingSlots} bundle slots for ${
        parent.advertisementId
      } (${parent.bundleNameSnapshot || parent.bundleCode || "bundle"})`
    );

    if (!isDryRun) {
      await ensureBundleAdvertisementSlotsService({
        parentAdvertisement: parent,
        submitFirstSlot: true,
      });
    }
  }

  console.log(
    `${isDryRun ? "Dry run complete" : "Bundle slot backfill complete"}: scanned ${scanned}, changed ${changed}`
  );

  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("[backfillAdvertisementBundleSlots]", error);
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  process.exit(1);
});
