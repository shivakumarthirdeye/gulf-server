import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import SubscriptionPlan from "../modules/subscriptionPlan/subscriptionPlan.model.js";
import { seedAdvertisementPromotionDefaults } from "../modules/advertisementPromotion/advertisementPromotion.service.js";
import {
  BAHRAIN_COUNTRY_ISO,
} from "../modules/subscriptionPlan/subscriptionPlan.countryPricing.js";

dotenv.config();

const DEFAULT_VAT_ENABLED = process.env.SEED_VAT_ENABLED === "true";
const DEFAULT_VAT_PERCENTAGE = Number(process.env.SEED_VAT_PERCENTAGE || 0);
const isDryRun = process.argv.includes("--dry-run");

const commonIndividualFeatures = [
  "WhatsApp and phone enquiries",
  "Admin approval required",
];

const individualFeatureLabels = {
  Free: ["Standard visibility"],
  Basic: ["Better visibility"],
  Featured: ["Higher visibility", "Featured listing"],
  Premium: ["Highest visibility", "Featured listing", "Automatic refresh"],
};

const individualPlanDisplayNames = {
  Featured: "Standard",
};

const normalizePlanName = (value) =>
  String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");

const buildTier = ({ durationDays, price, vatEnabled = DEFAULT_VAT_ENABLED }) => ({
  durationDays,
  basePrice: price,
  price,
  vatEnabled: price > 0 && vatEnabled,
  vatPercentage: price > 0 && vatEnabled ? DEFAULT_VAT_PERCENTAGE : 0,
});

const individualPlansByGroup = [
  {
    category: "CARS_BIKES",
    pricingGroup: "CARS_MOTORBIKES",
    applicableCategories: ["CARS", "MOTORBIKES", "BUGGY", "SPECIAL_NUMBERS"],
    prices: { Free: 0, Basic: 0.99, Featured: 1.99, Premium: 3.99 },
  },
  {
    category: "COMMERCIAL_VEHICLES",
    pricingGroup: "COMMERCIAL_VEHICLES",
    applicableCategories: ["COMMERCIAL_VEHICLES"],
    prices: { Free: 0, Basic: 1.19, Featured: 2.29, Premium: 4.49 },
  },
  {
    category: "HEAVY_EQUIPMENT",
    pricingGroup: "HEAVY_EQUIPMENT",
    applicableCategories: ["HEAVY_EQUIPMENT", "CARAVAN"],
    prices: { Free: 0, Basic: 1.49, Featured: 2.79, Premium: 5.49 },
  },
];

const individualPlanLimits = {
  Free: {
    durationDays: 3,
    listingDuration: "3 days",
    maxPhotos: 15,
    maxVideos: 0,
    visibility: "Standard",
    hasFeaturedListing: false,
    hasAutomaticListingRefresh: false,
  },
  Basic: {
    durationDays: 5,
    listingDuration: "5 days",
    maxPhotos: 15,
    maxVideos: 0,
    visibility: "Better",
    hasFeaturedListing: false,
    hasAutomaticListingRefresh: false,
  },
  Featured: {
    durationDays: 7,
    listingDuration: "7 days",
    maxPhotos: 20,
    maxVideos: 1,
    visibility: "Higher",
    hasFeaturedListing: true,
    hasAutomaticListingRefresh: false,
  },
  Premium: {
    durationDays: 15,
    listingDuration: "15 days",
    maxPhotos: 20,
    maxVideos: 1,
    visibility: "Highest",
    hasFeaturedListing: true,
    hasAutomaticListingRefresh: true,
  },
};

const bulkPlans = [
  { planName: "Starter", price: 4.99, activeListings: 5, minimumActiveVehicles: 3 },
  { planName: "Growth", price: 8.99, activeListings: 10, minimumActiveVehicles: 7 },
  { planName: "Business", price: 11.99, activeListings: 15, minimumActiveVehicles: 12 },
  { planName: "Enterprise", price: 14.99, activeListings: 20, minimumActiveVehicles: 18 },
];

const businessShowcasePlans = [
  {
    planName: "Pro Page",
    price: 24.9,
    activeListings: 50,
    businessFeatures: {
      dedicatedBusinessPage: true,
      logoCoverBusinessDetails: true,
      addressMapBusinessHours: true,
      dealerIdentityBadge: true,
      clickableCompanyName: true,
      websiteLink: false,
      socialMediaLinks: false,
    },
  },
  {
    planName: "Prestige Page",
    price: 44.9,
    activeListings: 100,
    businessFeatures: {
      dedicatedBusinessPage: true,
      logoCoverBusinessDetails: true,
      addressMapBusinessHours: true,
      dealerIdentityBadge: true,
      clickableCompanyName: true,
      websiteLink: true,
      socialMediaLinks: false,
    },
  },
  {
    planName: "Premium Page",
    price: 79.9,
    activeListings: 200,
    businessFeatures: {
      dedicatedBusinessPage: true,
      logoCoverBusinessDetails: true,
      addressMapBusinessHours: true,
      dealerIdentityBadge: true,
      clickableCompanyName: true,
      websiteLink: true,
      socialMediaLinks: true,
    },
  },
];

const buildPlans = () => {
  const plans = [];

  for (const group of individualPlansByGroup) {
    Object.entries(group.prices).forEach(([planKey, price], index) => {
      const limits = individualPlanLimits[planKey];
      const planName = individualPlanDisplayNames[planKey] || planKey;

      plans.push({
        planName,
        legacyPlanName: planKey !== planName ? planKey : "",
        category: group.category,
        planType: "INDIVIDUAL_LISTING",
        pricingGroup: group.pricingGroup,
        applicableCategories: group.applicableCategories,
        isAddOn: false,
        promotionType: limits.hasFeaturedListing ? "FEATURED_LISTING" : "NONE",
        listingDuration: limits.listingDuration,
        maxPhotos: limits.maxPhotos,
        maxVideos: limits.maxVideos,
        activeListingCount: null,
        listingLimit: null,
        minimumActiveVehicles: null,
        hasVehicleVideo: limits.maxVideos > 0,
        visibility: limits.visibility,
        hasFeaturedListing: limits.hasFeaturedListing,
        hasAutomaticListingRefresh: limits.hasAutomaticListingRefresh,
        hasWhatsappPhoneEnquiries: true,
        requiresAdminApproval: true,
        features: [...commonIndividualFeatures, ...individualFeatureLabels[planKey]],
        isMostPopular: planKey === "Featured",
        displayOrder: index + 1,
        pricingTiers: [buildTier({ durationDays: limits.durationDays, price })],
      });
    });
  }

  bulkPlans.forEach((plan, index) => {
    plans.push({
      planName: plan.planName,
      category: "BULK_LISTING",
      planType: "BULK_LISTING",
      pricingGroup: "BULK_LISTING",
      applicableCategories: ["CARS", "MOTORBIKES", "COMMERCIAL_VEHICLES"],
      isAddOn: false,
      promotionType: "NONE",
      listingDuration: "30 days",
      maxPhotos: 20,
      maxVideos: 1,
      activeListingCount: plan.activeListings,
      listingLimit: plan.activeListings,
      minimumActiveVehicles: plan.minimumActiveVehicles,
      hasVehicleVideo: true,
      visibility: "Higher",
      hasFeaturedListing: false,
      hasAutomaticListingRefresh: false,
      hasWhatsappPhoneEnquiries: true,
      requiresAdminApproval: true,
      features: [
        `${plan.activeListings} active listings`,
        "20 photos per listing",
        "1 video per listing",
        `Minimum ${plan.minimumActiveVehicles} active vehicles`,
      ],
      isMostPopular: plan.planName === "Business",
      displayOrder: index + 1,
      pricingTiers: [buildTier({ durationDays: 30, price: plan.price })],
    });
  });

  businessShowcasePlans.forEach((plan, index) => {
    plans.push({
      planName: plan.planName,
      category: "BUSINESS_PAGE",
      planType: "BUSINESS_SHOWCASE",
      pricingGroup: "BUSINESS_SHOWCASE",
      applicableCategories: [],
      isAddOn: false,
      promotionType: "NONE",
      listingDuration: "30 days",
      maxPhotos: 20,
      maxVideos: 1,
      activeListingCount: plan.activeListings,
      listingLimit: plan.activeListings,
      minimumActiveVehicles: null,
      hasVehicleVideo: true,
      visibility: "Highest",
      hasFeaturedListing: true,
      hasAutomaticListingRefresh: false,
      hasWhatsappPhoneEnquiries: true,
      requiresAdminApproval: true,
      businessFeatures: plan.businessFeatures,
      features: [
        `${plan.activeListings} active listings`,
        "Dedicated business page",
        "Logo, cover and business details",
        "Address, Google Map and business hours",
        "Dealer identity badge",
        "Clickable company name",
        ...(plan.businessFeatures.websiteLink ? ["Website link"] : []),
        ...(plan.businessFeatures.socialMediaLinks ? ["Social-media links"] : []),
      ],
      launchOfferEnabled: true,
      launchOfferFreeMonths: 2,
      launchOfferFirstPurchaseOnly: true,
      isMostPopular: false,
      displayOrder: index + 1,
      pricingTiers: [buildTier({ durationDays: 30, price: plan.price })],
    });
  });

  plans.push({
    planName: "Featured Dealer",
    category: "BUSINESS_PAGE",
    planType: "BUSINESS_SHOWCASE",
    pricingGroup: "BUSINESS_SHOWCASE",
    applicableCategories: [],
    isAddOn: true,
    promotionType: "FEATURED_DEALER",
    listingDuration: "30 days",
    maxPhotos: null,
    maxVideos: null,
    activeListingCount: null,
    listingLimit: null,
    minimumActiveVehicles: null,
    hasVehicleVideo: false,
    visibility: "Highest",
    hasFeaturedListing: false,
    hasAutomaticListingRefresh: false,
    hasWhatsappPhoneEnquiries: true,
    requiresAdminApproval: true,
    businessFeatures: {},
    features: [
      "Featured dealer placement on homepage",
      "Shown in Featured Dealers section after approval",
    ],
    isMostPopular: false,
    displayOrder: businessShowcasePlans.length + 1,
    pricingTiers: [buildTier({ durationDays: 30, price: 9.99 })],
  });

  return plans;
};

const seedSubscriptionPlans = async () => {
  const plans = buildPlans();
  const advertisementPromotionDefaults = await seedAdvertisementPromotionDefaults({
    countryIso: BAHRAIN_COUNTRY_ISO,
    dryRun: true,
  });
  const validationResults = await Promise.all(
    plans.map(async (plan) => {
      const document = new SubscriptionPlan(plan);

      try {
        await document.validate();
        return null;
      } catch (error) {
        return error;
      }
    }),
  );
  const validationErrors = validationResults.filter(Boolean);

  if (validationErrors.length > 0) {
    throw new Error(
      validationErrors
        .map((error) => Object.values(error.errors).map((item) => item.message).join(", "))
        .join("; "),
    );
  }

  if (isDryRun) {
    console.table(
      plans.map((plan) => ({
        category: plan.category,
        planType: plan.planType,
        planName: plan.planName,
        price: plan.pricingTiers[0].basePrice,
        durationDays: plan.pricingTiers[0].durationDays,
      })),
    );
    console.log(`[seedSubscriptionPlans] Dry run OK: ${plans.length} plans prepared`);
    console.log(
      `[seedSubscriptionPlans] Dry run OK: ${advertisementPromotionDefaults.bundles.length} advertisement bundles prepared`,
    );
    return;
  }

  await connectDB();

  let upserted = 0;

  for (const plan of plans) {
    const planNameNormalized = normalizePlanName(plan.planName);
    const legacyPlanNameNormalized = normalizePlanName(plan.legacyPlanName);
    const document =
      (await SubscriptionPlan.findOne({
        planNameNormalized,
        category: plan.category,
      })) || (legacyPlanNameNormalized
        ? await SubscriptionPlan.findOne({
            planNameNormalized: legacyPlanNameNormalized,
            category: plan.category,
          })
        : null) || new SubscriptionPlan();

    const { legacyPlanName, ...planPayload } = plan;

    Object.assign(document, { ...planPayload, status: "ACTIVE" });
    await document.save();
    upserted += 1;
  }

  const advertisementPromotions = await seedAdvertisementPromotionDefaults({
    countryIso: BAHRAIN_COUNTRY_ISO,
  });

  console.log(`[seedSubscriptionPlans] Seed complete: ${upserted}/${plans.length} plans upserted`);
  console.log(
    `[seedSubscriptionPlans] Advertisement promotions ready: ${advertisementPromotions.bundles.length} bundles + launch offer`,
  );
};

seedSubscriptionPlans()
  .catch((error) => {
    console.error("[seedSubscriptionPlans] Seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
