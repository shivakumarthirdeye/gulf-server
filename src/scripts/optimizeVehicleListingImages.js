import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import VehicleListing from "../modules/vehicleListing/vehicleListing.model.js";
import {
  generateListingImageVariants,
  getListingImageVariantKey,
  LISTING_IMAGE_VARIANT_WIDTHS,
} from "../modules/vehicleListing/vehicleImageOptimization.service.js";
import { buildStoragePublicUrl, getStorageKeyFromPublicUrl } from "../utils/storage.service.js";

dotenv.config();

const apply = process.argv.includes("--apply");
const option = (name, fallback) => {
  const prefix = `${name}=`;
  const value = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return value ? value.slice(prefix.length) : fallback;
};
const limit = Number(option("--limit", "0"));
const hasCompleteVariants = (image) => Array.isArray(image?.variants)
  && image.variants.length > 0
  && image.variants.every((variant) => Number.isInteger(variant.width)
    && variant.width > 0
    && variant.key === getListingImageVariantKey(image.key, Number(variant.width))
    && variant.url === buildStoragePublicUrl(variant.key));

const processImage = async (image, cache, stats) => {
  if (!image?.key) {
    try {
      const storageKey = getStorageKeyFromPublicUrl(image?.url);
      if (storageKey) image.key = storageKey;
    } catch {
      // The URL may not use the configured S3 public origin.
    }
  }
  if (!image?.key) {
    stats.skippedWithoutKey += image?.url ? 1 : 0;
    return false;
  }
  try {
    getListingImageVariantKey(image.key, 1);
  } catch {
    stats.skippedUnsupportedKey += 1;
    return false;
  }
  let complete = false;
  try {
    complete = hasCompleteVariants(image);
  } catch {
    complete = false;
  }
  if (complete) {
    stats.alreadyOptimized += 1;
    return false;
  }

  stats.needingOptimization += 1;
  if (!apply) return false;

  let variants = cache.get(image.key);
  if (!variants) {
    try {
      variants = await generateListingImageVariants(image.key);
      cache.set(image.key, variants);
    } catch (error) {
      stats.failed += 1;
      console.error(`[optimizeVehicleListingImages] Failed ${image.key}: ${error.message}`);
      return false;
    }
  }

  image.variants = variants;
  stats.optimized += 1;
  return true;
};

const main = async () => {
  if (limit && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error("--limit must be a positive integer");
  }

  await connectDB();
  const stats = {
    listingsScanned: 0,
    needingOptimization: 0,
    optimized: 0,
    alreadyOptimized: 0,
    skippedWithoutKey: 0,
    skippedUnsupportedKey: 0,
    failed: 0,
  };
  const cache = new Map();
  const cursor = VehicleListing.find({
    $or: [
      { "media.featuredImage.key": { $exists: true, $ne: null } },
      { "media.images.0": { $exists: true } },
      { "media.secondaryImages.0": { $exists: true } },
      { "vehicleInfo.images360.0": { $exists: true } },
    ],
  }).cursor();

  for await (const listing of cursor) {
    if (limit && stats.listingsScanned >= limit) break;
    stats.listingsScanned += 1;
    let changed = false;
    const imageGroups = [
      [listing.media?.featuredImage],
      listing.media?.images || [],
      listing.media?.secondaryImages || [],
      listing.vehicleInfo?.images360 || [],
    ];

    for (const group of imageGroups) {
      for (const image of group) {
        if (await processImage(image, cache, stats)) changed = true;
      }
    }

    if (apply && changed) {
      listing.markModified("media");
      listing.markModified("vehicleInfo.images360");
      await listing.save();
    }
  }

  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", widths: LISTING_IMAGE_VARIANT_WIDTHS, ...stats }, null, 2));
};

main()
  .catch((error) => {
    console.error("[optimizeVehicleListingImages] Aborted", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
