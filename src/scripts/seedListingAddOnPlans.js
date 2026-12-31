import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import SubscriptionPlan from "../modules/subscriptionPlan/subscriptionPlan.model.js";

dotenv.config();

const DEFAULT_VAT_ENABLED = process.env.SEED_VAT_ENABLED === "true";
const DEFAULT_VAT_PERCENTAGE = Number(process.env.SEED_VAT_PERCENTAGE || 0);
const isDryRun = process.argv.includes("--dry-run");

const buildTier = ({ durationDays = 30, price }) => ({
  durationDays,
  basePrice: price,
  price,
  vatEnabled: price > 0 && DEFAULT_VAT_ENABLED,
  vatPercentage: price > 0 && DEFAULT_VAT_ENABLED ? DEFAULT_VAT_PERCENTAGE : 0,
});

const individualAddOnCategories = [
  {
    category: "CARS_BIKES",
    pricingGroup: "CARS_MOTORBIKES",
    applicableCategories: ["CARS", "MOTORBIKES", "BUGGY", "SPECIAL_NUMBERS"],
  },
  {
    category: "COMMERCIAL_VEHICLES",
    pricingGroup: "COMMERCIAL_VEHICLES",
    applicableCategories: ["COMMERCIAL_VEHICLES"],
  },
  {
    category: "HEAVY_EQUIPMENT",
    pricingGroup: "HEAVY_EQUIPMENT",
    applicableCategories: ["HEAVY_EQUIPMENT", "CARAVAN"],
  },
];

const buildListingAddOnPlans = () => {
  const plans = [];

  individualAddOnCategories.forEach((group, groupIndex) => {
    plans.push(
      {
        planName: "Bump to Top",
        category: group.category,
        planType: "INDIVIDUAL_LISTING",
        pricingGroup: group.pricingGroup,
        applicableCategories: group.applicableCategories,
        isAddOn: true,
        promotionType: "BUMP_TO_TOP",
        listingDuration: null,
        maxPhotos: null,
        maxVideos: null,
        activeListingCount: null,
        listingLimit: null,
        minimumActiveVehicles: null,
        hasVehicleVideo: false,
        visibility: "Higher",
        hasFeaturedListing: false,
        hasAutomaticListingRefresh: false,
        hasWhatsappPhoneEnquiries: true,
        requiresAdminApproval: true,
        features: ["Move listing to the top once"],
        isMostPopular: false,
        displayOrder: 90 + groupIndex * 10,
        pricingTiers: [buildTier({ price: 0.5 })],
      },
      {
        planName: "Homepage Featured Listing",
        category: group.category,
        planType: "INDIVIDUAL_LISTING",
        pricingGroup: group.pricingGroup,
        applicableCategories: group.applicableCategories,
        isAddOn: true,
        promotionType: "HOMEPAGE_FEATURED",
        listingDuration: null,
        maxPhotos: null,
        maxVideos: null,
        activeListingCount: null,
        listingLimit: null,
        minimumActiveVehicles: null,
        hasVehicleVideo: false,
        visibility: "Highest",
        hasFeaturedListing: true,
        hasAutomaticListingRefresh: false,
        hasWhatsappPhoneEnquiries: true,
        requiresAdminApproval: true,
        features: ["Show listing in homepage featured placements"],
        isMostPopular: false,
        displayOrder: 91 + groupIndex * 10,
        pricingTiers: [buildTier({ price: 1 })],
      }
    );
  });

  plans.push({
    planName: "Bump to Top",
    category: "BULK_LISTING",
    planType: "BULK_LISTING",
    pricingGroup: "BULK_LISTING",
    applicableCategories: ["CARS", "MOTORBIKES", "COMMERCIAL_VEHICLES"],
    isAddOn: true,
    promotionType: "BUMP_TO_TOP",
    listingDuration: null,
    maxPhotos: null,
    maxVideos: null,
    activeListingCount: 2,
    listingLimit: 2,
    minimumActiveVehicles: null,
    hasVehicleVideo: false,
    visibility: "Higher",
    hasFeaturedListing: false,
    hasAutomaticListingRefresh: false,
    hasWhatsappPhoneEnquiries: true,
    requiresAdminApproval: true,
    features: ["Move up to 2 bulk listings to the top"],
    isMostPopular: false,
    displayOrder: 90,
    pricingTiers: [buildTier({ price: 1 })],
  });

  return plans;
};

const validatePlans = async (plans) => {
  const results = await Promise.all(
    plans.map(async (plan) => {
      const document = new SubscriptionPlan(plan);

      try {
        await document.validate();
        return null;
      } catch (error) {
        return error;
      }
    })
  );

  const errors = results.filter(Boolean);

  if (errors.length > 0) {
    throw new Error(
      errors
        .map((error) => Object.values(error.errors).map((item) => item.message).join(", "))
        .join("; ")
    );
  }
};

const seedListingAddOnPlans = async () => {
  const plans = buildListingAddOnPlans();
  await validatePlans(plans);

  if (isDryRun) {
    console.table(
      plans.map((plan) => ({
        category: plan.category,
        planName: plan.planName,
        promotionType: plan.promotionType,
        price: plan.pricingTiers[0].basePrice,
        vehicleCount: plan.activeListingCount ?? "-",
      }))
    );
    console.log(`[seedListingAddOnPlans] Dry run OK: ${plans.length} add-ons prepared`);
    return;
  }

  await connectDB();

  let upserted = 0;

  for (const plan of plans) {
    const planNameNormalized = plan.planName.trim().toLowerCase().replace(/\s+/g, "");
    const document =
      (await SubscriptionPlan.findOne({
        planNameNormalized,
        category: plan.category,
        isAddOn: true,
      })) || new SubscriptionPlan();

    Object.assign(document, { ...plan, status: "ACTIVE" });
    await document.save();
    upserted += 1;
  }

  console.log(`[seedListingAddOnPlans] Seed complete: ${upserted}/${plans.length} add-ons upserted`);
};

seedListingAddOnPlans()
  .catch((error) => {
    console.error("[seedListingAddOnPlans] Seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
