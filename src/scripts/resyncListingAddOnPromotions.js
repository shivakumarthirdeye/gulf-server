import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import VehicleListing from "../modules/vehicleListing/vehicleListing.model.js";

dotenv.config();

const isDryRun = !process.argv.includes("--apply");

const isHomepageFeaturedAddOn = (addOn = {}) =>
  addOn.promotionTypeSnapshot === "HOMEPAGE_FEATURED" ||
  /homepage/i.test(addOn.planNameSnapshot || "");

const isBumpToTopAddOn = (addOn = {}) =>
  addOn.promotionTypeSnapshot === "BUMP_TO_TOP" ||
  /bump/i.test(addOn.planNameSnapshot || "");

const emptyPromotionDetail = () => ({
  isActive: false,
  source: "",
  planId: null,
  subscriptionId: null,
  activatedAt: null,
  expiresAt: null,
});

const buildAddOnPromotionDetail = (listing, addOn) => ({
  isActive: true,
  source: "ADD_ON",
  planId: addOn.planId || null,
  subscriptionId: addOn.subscriptionId || null,
  activatedAt: listing.submittedAt || listing.publishedAt || listing.createdAt || new Date(),
  expiresAt: null,
});

const buildPromotions = (listing) => {
  const addOns = Array.isArray(listing.addOns) ? listing.addOns : [];
  const featuredAddOn = addOns.find(isHomepageFeaturedAddOn);
  const bumpAddOn = addOns.find(isBumpToTopAddOn);
  const legacyBumpActive = Boolean(listing.bumpToTop?.isActive);
  const isBumpedToTop = legacyBumpActive || Boolean(bumpAddOn);

  return {
    isFeatured: Boolean(featuredAddOn),
    isBumpedToTop,
    featured: featuredAddOn
      ? buildAddOnPromotionDetail(listing, featuredAddOn)
      : emptyPromotionDetail(),
    bumpToTop: isBumpedToTop
      ? legacyBumpActive
        ? {
            isActive: true,
            source: "ADD_ON",
            planId: bumpAddOn?.planId || null,
            subscriptionId: listing.bumpToTop?.subscriptionId || bumpAddOn?.subscriptionId || null,
            activatedAt: listing.bumpToTop?.activatedAt || listing.submittedAt || new Date(),
            expiresAt: null,
          }
        : buildAddOnPromotionDetail(listing, bumpAddOn)
      : emptyPromotionDetail(),
  };
};

const sameJson = (left, right) => JSON.stringify(left || {}) === JSON.stringify(right || {});

const run = async () => {
  await connectDB();

  const cursor = VehicleListing.find({
    isDeleted: { $ne: true },
    $or: [
      { "addOns.0": { $exists: true } },
      { "promotions.isFeatured": true },
      { "promotions.isBumpedToTop": true },
      { "bumpToTop.isActive": true },
    ],
  }).cursor();

  let scanned = 0;
  let changed = 0;

  for await (const listing of cursor) {
    scanned += 1;
    const nextPromotions = buildPromotions(listing);

    if (sameJson(listing.promotions?.toObject?.() || listing.promotions, nextPromotions)) {
      continue;
    }

    changed += 1;
    console.log(
      `${isDryRun ? "Would update" : "Updating"} ${listing._id} ${listing.listingId || ""}: ` +
        `featured ${Boolean(listing.promotions?.isFeatured)} -> ${nextPromotions.isFeatured}, ` +
        `bump ${Boolean(listing.promotions?.isBumpedToTop)} -> ${nextPromotions.isBumpedToTop}`
    );

    if (!isDryRun) {
      listing.promotions = nextPromotions;
      await listing.save();
    }
  }

  console.log(
    `${isDryRun ? "Dry run complete" : "Promotion resync complete"}: scanned ${scanned}, changed ${changed}`
  );

  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("[resyncListingAddOnPromotions]", error);
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  process.exit(1);
});
