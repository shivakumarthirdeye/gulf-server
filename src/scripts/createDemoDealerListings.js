import dotenv from "dotenv";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Admin from "../modules/admin/admin.model.js";
import Brand from "../modules/catalog/models/brand.model.js";
import CatalogModel from "../modules/catalog/models/catalogModel.model.js";
import Category from "../modules/catalog/models/category.model.js";
import User from "../modules/user/user.model.js";
import VehicleListing from "../modules/vehicleListing/vehicleListing.model.js";
import {
  createListingByAdminSchema,
} from "../modules/vehicleListing/vehicleListing.admin.validation.js";
import {
  createListingByAdminService,
  getListingBehalfDealerAvailabilityService,
} from "../modules/vehicleListing/vehicleListing.admin.service.js";
import { uploadFile } from "../utils/storage.service.js";

dotenv.config();

const DEFAULT_COUNT = 50;
const DEFAULT_DEMO_FOLDERS = ["DemoListing", "demolisting"];
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const BAHRAIN_COUNTRY = "Bahrain";
const BAHRAIN_CURRENCY = "BHD";
const BAHRAIN_DIAL_CODE = "+973";

const BAHRAIN_LOCATIONS = [
  { governorate: "Capital Governorate", city: "Manama", area: "Seef" },
  { governorate: "Capital Governorate", city: "Juffair", area: "Juffair" },
  { governorate: "Capital Governorate", city: "Adliya", area: "Adliya" },
  { governorate: "Muharraq Governorate", city: "Muharraq", area: "Arad" },
  { governorate: "Muharraq Governorate", city: "Hidd", area: "Hidd" },
  { governorate: "Northern Governorate", city: "Hamad Town", area: "Roundabout 17" },
  { governorate: "Northern Governorate", city: "Saar", area: "Saar" },
  { governorate: "Southern Governorate", city: "Riffa", area: "East Riffa" },
  { governorate: "Southern Governorate", city: "Isa Town", area: "Isa Town" },
];

const BODY_TYPES = {
  CAR: ["Sedan", "SUV", "Coupe", "Hatchback", "Pickup", "Convertible"],
  COMMERCIAL: ["Cargo Van", "Delivery Van", "Pickup Truck", "Flatbed Truck", "Mini Bus"],
  HEAVY_EQUIPMENT: ["Excavator", "Wheel Loader", "Forklift", "Crane", "Bulldozer"],
  MOTORBIKE: ["Sport", "Cruiser", "Touring", "Adventure", "Scooter"],
  BUGGY: ["Sport Buggy", "Sand Buggy", "UTV", "Side-by-Side"],
  CARAVAN: ["Travel Trailer", "Motorhome", "Camper Van", "Fifth Wheel"],
};

const FEATURE_POOLS = {
  CAR: {
    comfort: ["Air Conditioning", "Leather Seats", "Navigation System", "Bluetooth"],
    safety: ["Airbags", "ABS (Anti-lock Braking System)", "Reverse Camera", "Blind Spot Monitoring"],
    exterior: ["Alloy Wheels", "LED Headlights", "Roof Rails"],
    performance: ["All-Wheel Drive (AWD)", "Drive Mode Selector"],
  },
  COMMERCIAL: {
    features: ["Air Conditioning", "Rear Camera", "Bluetooth Connectivity", "Hydraulic Liftgate"],
  },
  HEAVY_EQUIPMENT: {
    features: ["Air Conditioning", "Backup Camera", "GPS Tracking", "Work Lights"],
  },
  MOTORBIKE: {
    features: ["ABS (Anti-lock Braking System)", "LED Headlights", "Digital Instrument Cluster"],
  },
  BUGGY: {
    features: ["Roll Cage", "Seat Belts", "LED Headlights", "Tow Hitch"],
  },
  CARAVAN: {
    features: ["Air Conditioner", "Awning", "Bathroom", "Kitchen Sink", "Solar Panels"],
  },
  SPECIAL_NUMBER: {
    features: ["VIP Number", "Easy to Remember", "Premium Number"],
  },
};

const parseArgs = () => {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(`
Create demo listings as admin on behalf of an approved dealer.

Usage:
  npm run demo:listings -- --email=dealer@example.com

Options:
  --email=<email>          Required dealer user email.
  --count=<number>         Listings to create. Default: ${DEFAULT_COUNT}.
  --admin-email=<email>    Admin account to record as creator. Defaults to first active admin.
  --image-folder=<folder>  Folder inside public/. Defaults to DemoListing, then demolisting.
  --repair-images          Re-upload existing DemoListing media for this dealer and update listings.
  --dry-run                Validate inputs and print planned listings without creating records.
`);
    process.exit(0);
  }

  const options = {
    count: DEFAULT_COUNT,
    dryRun: args.includes("--dry-run"),
    email: "",
    adminEmail: "",
    imageFolder: "",
    repairImages: args.includes("--repair-images"),
  };

  args.forEach((arg) => {
    const [key, ...rest] = arg.split("=");
    const value = rest.join("=");

    if (key === "--email") options.email = value.trim().toLowerCase();
    if (key === "--admin-email") options.adminEmail = value.trim().toLowerCase();
    if (key === "--count") options.count = Number(value);
    if (key === "--image-folder") options.imageFolder = value.trim();
  });

  if (!options.email) {
    throw new Error("Dealer user email is required. Example: npm run demo:listings -- --email=dealer@example.com");
  }

  if (!Number.isInteger(options.count) || options.count < 1) {
    throw new Error("--count must be a positive integer");
  }

  return options;
};

const sample = (items) => items[Math.floor(Math.random() * items.length)];
const randomInt = (min, max) => Math.floor(min + Math.random() * (max - min + 1));
const pickMany = (items, maxCount) => {
  const shuffled = [...items].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, randomInt(1, Math.min(maxCount, shuffled.length)));
};

const normalizePublicKey = (folderName, fileName) =>
  `${folderName}/${fileName}`.replace(/\\/g, "/").replace(/^\/+/, "");

const toPublicImage = (folderName, fileName) => {
  const key = normalizePublicKey(folderName, fileName);

  return {
    key,
    url: encodeURI(`/${key}`),
    fileName,
    folderName,
    path: path.resolve(process.cwd(), "public", folderName, fileName),
  };
};

const findDemoImages = (configuredFolder) => {
  const folderNames = configuredFolder ? [configuredFolder] : DEFAULT_DEMO_FOLDERS;

  for (const folderName of folderNames) {
    const folderPath = path.resolve(process.cwd(), "public", folderName);
    if (!fs.existsSync(folderPath)) continue;

    const files = fs
      .readdirSync(folderPath, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((fileName) => IMAGE_EXTENSIONS.has(path.extname(fileName).toLowerCase()));

    if (files.length) {
      return {
        folderName,
        images: files.map((fileName) => toPublicImage(folderName, fileName)),
      };
    }
  }

  throw new Error(
    `No demo images found. Place JPG, PNG, or WEBP files inside public/${folderNames[0]}.`,
  );
};

const randomBahrainPhone = () => {
  const prefixes = ["33", "36", "37", "38", "39", "66"];
  return `${BAHRAIN_DIAL_CODE} ${sample(prefixes)}${randomInt(100000, 999999)}`;
};

const randomVin = () => {
  const chars = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
  return Array.from({ length: 17 }, () => sample(chars)).join("");
};

const getMimeType = (fileName = "") => {
  const extension = path.extname(fileName).toLowerCase();

  if (extension === ".png") return "image/png";
  if (extension === ".webp") return "image/webp";
  return "image/jpeg";
};

const uploadDemoImage = async (image) =>
  uploadFile({
    file: {
      buffer: await fsp.readFile(image.path),
      originalname: image.fileName,
      mimetype: getMimeType(image.fileName),
    },
    folder: "vehicle-listings/media",
  });

const prepareMediaImage = async (image, shouldUpload) => {
  if (!shouldUpload) {
    return {
      key: image.key,
      url: image.url,
    };
  }

  return uploadDemoImage(image);
};

const buildMedia = async (images, formType, { upload = false } = {}) => {
  const isCaravan = formType === "CARAVAN";
  const selected = pickMany(images, Math.min(5, images.length));
  const featuredImage = await prepareMediaImage(selected[0], upload);
  const gallery = await Promise.all(
    (isCaravan ? [] : selected.slice(1)).map((image) =>
      prepareMediaImage(image, upload),
    ),
  );
  const secondaryImages =
    isCaravan
      ? await Promise.all(
          pickMany(images, Math.min(3, images.length)).map((image) =>
            prepareMediaImage(image, upload),
          ),
        )
      : [];

  return {
    featuredImage,
    images: gallery,
    secondaryImages,
    video: null,
    brochure: null,
  };
};

const getAdmin = async (adminEmail) => {
  const filter = adminEmail
    ? { email: adminEmail, isActive: true }
    : { isActive: true };
  const admin = await Admin.findOne(filter).sort({ role: 1, createdAt: 1 });

  if (!admin) {
    throw new Error(
      adminEmail
        ? `Active admin not found for ${adminEmail}`
        : "No active admin account found. Use --admin-email if needed.",
    );
  }

  return admin;
};

const getDealerUser = async (email) => {
  const user = await User.findOne({
    email,
    isActive: { $ne: false },
    "accountDeletion.isDeleted": { $ne: true },
  }).select("fullName name email phone countryCode countryIso accountType");

  if (!user) {
    throw new Error(`Active user not found for email: ${email}`);
  }

  if (user.countryIso && user.countryIso !== "BH") {
    throw new Error(`Dealer user countryIso is ${user.countryIso}; Bahrain listings require BH.`);
  }

  return user;
};

const getCatalogPool = async () => {
  const categories = await Category.find({
    isDeleted: false,
    status: "ACTIVE",
    vehicleFormType: { $in: Object.keys(FEATURE_POOLS) },
  }).sort({ name: 1 });

  const pool = [];

  for (const category of categories) {
    const brands = await Brand.find({
      category: category._id,
      isDeleted: false,
      status: "ACTIVE",
    }).sort({ name: 1 });

    const brandEntries = [];
    for (const brand of brands) {
      const models = await CatalogModel.find({
        category: category._id,
        brand: brand._id,
        isDeleted: false,
        status: "ACTIVE",
      }).sort({ name: 1 });

      if (models.length) {
        brandEntries.push({ brand, models });
      }
    }

    if (category.vehicleFormType === "SPECIAL_NUMBER" || brandEntries.length) {
      pool.push({ category, brandEntries });
    }
  }

  if (!pool.length) {
    throw new Error("No active listing categories with catalog data were found.");
  }

  return pool;
};

const buildBaseSpecs = (formType) => {
  const fuelType = sample(["Petrol", "Diesel", "Hybrid"]);

  if (formType === "CAR") {
    return {
      driveType: sample(["FWD", "RWD", "AWD", "4WD"]),
      engineType: sample(["Inline/Straight", "V-type", "Other"]),
      horsepower: randomInt(110, 520),
      numberOfCylinders: sample(["4", "6", "8"]),
      doors: sample(["2", "4"]),
      seats: sample(["4", "5", "7"]),
      steeringSide: "LEFT",
      vehicleClass: sample(["Economy", "Mid-Size", "Luxury", "Sports"]),
      previousOwners: sample(["single", "multiple"]),
      serviceHistory: sample(["Full", "Partial"]),
      accidentHistory: sample(["No Accident", "Minor"]),
      warranty: sample(["Dealer", "Extended", "None"]),
      insuranceValid: true,
      numberOfKeys: sample(["1", "2"]),
      isGccSpecs: true,
      isImported: false,
      originalPaintCondition: sample(["Yes", "Partial"]),
    };
  }

  if (formType === "COMMERCIAL") {
    return {
      driveConfiguration: sample(["4x2", "4x4", "6x4"]),
      enginePower: `${randomInt(180, 520)} HP`,
      torque: `${randomInt(650, 1800)} Nm`,
      emissionStandard: sample(["Euro 4", "Euro 5", "Euro 6"]),
      payloadCapacity: `${randomInt(1200, 18500)} kg`,
      grossVehicleWeight: `${randomInt(3500, 26000)} kg`,
      fuelTankCapacity: `${randomInt(70, 320)} L`,
      seatingCapacity: String(randomInt(2, 5)),
      previousOwners: sample(["single", "multiple"]),
      warranty: sample(["Dealer", "None"]),
      serviceHistory: sample(["Full", "Partial"]),
      accidentHistory: sample(["No Accident", "Minor"]),
      insuranceValid: true,
    };
  }

  if (formType === "HEAVY_EQUIPMENT") {
    return {
      engineCapacity: String(randomInt(2200, 9800)),
      enginePowerHp: String(randomInt(80, 420)),
      fuelType: sample(["Diesel", "Hybrid"]),
      transmission: sample(["Manual", "Automatic", "Hydrostatic", "Powershift"]),
      driveType: sample(["4WD", "Tracked", "Wheeled"]),
      emissionStandard: sample(["Tier 3", "Tier 4", "Stage V"]),
      operatingWeight: randomInt(2500, 38000),
      payloadCapacity: randomInt(900, 14000),
      bucketCapacity: String(randomInt(1, 4)),
      liftCapacity: String(randomInt(1000, 12000)),
      serviceHistory: sample(["Full", "Partial"]),
      hasWarrantyAvailable: Math.random() > 0.5,
      insuranceValid: true,
    };
  }

  if (formType === "MOTORBIKE") {
    return {
      engineCapacity: String(randomInt(125, 1300)),
      engineType: sample(["Single Cylinder", "Twin Cylinder", "Inline-4", "V-Twin"]),
      horsepower: randomInt(20, 220),
      torque: String(randomInt(25, 150)),
      topSpeed: String(randomInt(110, 300)),
      fuelType: "Petrol",
      coolingSystem: sample(["air_cooled", "liquid_cooled", "oil_cooled"]),
      transmission: sample(["Manual", "Automatic", "Semi-Automatic"]),
      driveType: sample(["chain", "belt", "shaft"]),
      registrationCountry: BAHRAIN_COUNTRY,
      previousOwners: sample(["1", "2", "3"]),
      serviceHistory: sample(["Full", "Partial"]),
      accidentHistory: sample(["No Accident", "Minor"]),
      hasWarrantyAvailable: Math.random() > 0.5,
      insuranceValid: true,
    };
  }

  if (formType === "BUGGY") {
    return {
      engineCapacity: String(randomInt(450, 1400)),
      engineType: sample(["4-Stroke", "Electric"]),
      horsepower: randomInt(55, 220),
      topSpeed: String(randomInt(80, 150)),
      transmission: sample(["Automatic", "CVT", "Manual"]),
      driveType: sample(["2WD", "4WD", "AWD"]),
      fuelType,
      fuelTankCapacity: `${randomInt(30, 80)} L`,
      weight: randomInt(450, 900),
      seatingCapacity: sample(["2 Seater", "4 Seater", "6 Seater"]),
      insuranceValid: true,
    };
  }

  if (formType === "CARAVAN") {
    return {
      sleepingCapacity: sample(["2 Berth", "4 Berth", "6 Berth"]),
      seatingCapacity: sample(["2 Seater", "4 Seater", "6 Seater"]),
      length: `${randomInt(16, 34)} ft`,
      width: `${randomInt(7, 9)} ft`,
      height: `${randomInt(8, 11)} ft`,
      grossWeight: randomInt(900, 5200),
      freshWaterTank: randomInt(40, 180),
      greyWaterTank: randomInt(40, 160),
      numberOfAxles: sample(["1", "2"]),
      slideOuts: sample(["0", "1", "2"]),
      insuranceValid: true,
    };
  }

  return {};
};

const buildSpecialNumberPayload = ({ category, dealerUser, media }) => {
  const phone = dealerUser.phone
    ? `${dealerUser.countryCode || BAHRAIN_DIAL_CODE} ${String(dealerUser.phone).replace(/\D/g, "").slice(-8)}`
    : randomBahrainPhone();
  const location = sample(BAHRAIN_LOCATIONS);
  const plateNumber = String(randomInt(1000, 999999));

  return {
    behalfUserId: dealerUser._id.toString(),
    behalfUserType: "DEALER",
    category: category._id.toString(),
    listingType: "SALE",
    condition: null,
    vehicleInfo: {
      title: `VIP Bahrain Plate ${plateNumber}`,
      sellerName: dealerUser.fullName || dealerUser.name || "Verified Dealer",
      registrationCountry: BAHRAIN_COUNTRY,
      plateNumber,
      plateType: sample(["Private Plate", "Standard Plate", "Classic / Vintage Plate"]),
      plateCategory: sample(["Premium", "VIP", "Exclusive"]),
      platePrefix: sample(["A", "B", "AA", ""]),
      numberPattern: sample(["Repeated Digits", "Lucky Number", "Mixed Pattern", "Sequential"]),
      numberOfDigits: `${plateNumber.length} Digits`,
      mobileNumber: phone,
      whatsappNumber: phone,
      whatsappAvailable: true,
      contactEmail: dealerUser.email,
      description: "Premium Bahrain registration number with clean transfer documents and immediate availability.",
    },
    specs: {},
    features: FEATURE_POOLS.SPECIAL_NUMBER,
    media,
    location: {
      country: BAHRAIN_COUNTRY,
      governorate: location.governorate,
      city: location.city,
      area: location.area,
      mapsLink: "https://maps.google.com/?q=Manama,Bahrain",
      showPhoneNumber: true,
      showWhatsappNumber: true,
    },
    pricing: {
      price: randomInt(900, 15000),
      rentalPrices: {},
      currency: BAHRAIN_CURRENCY,
      isNegotiable: Math.random() > 0.45,
    },
  };
};

const buildVehiclePayload = ({ catalogEntry, dealerUser, media }) => {
  const { category, brandEntries } = catalogEntry;
  const formType = category.vehicleFormType;
  const selectedBrand = sample(brandEntries);
  const model = sample(selectedBrand.models);
  const location = sample(BAHRAIN_LOCATIONS);
  const year = randomInt(2018, 2026);
  const condition = sample(["NEW", "USED", "CERTIFIED"]);
  const listingType = Math.random() > 0.85 ? "RENT" : "SALE";
  const phone = dealerUser.phone
    ? `${dealerUser.countryCode || BAHRAIN_DIAL_CODE} ${String(dealerUser.phone).replace(/\D/g, "").slice(-8)}`
    : randomBahrainPhone();
  const bodyType = sample(BODY_TYPES[formType] || BODY_TYPES.CAR);
  const mileage = formType === "HEAVY_EQUIPMENT" ? randomInt(500, 9000) : randomInt(0, 95000);
  const titleNoun = formType === "HEAVY_EQUIPMENT" ? "Equipment" : "Vehicle";
  const title = `${year} ${selectedBrand.brand.name} ${model.name} ${bodyType}`;

  const vehicleInfo = {
    title,
    brand: selectedBrand.brand._id.toString(),
    catalogModel: model._id.toString(),
    variantTrim: "",
    manufacturingYear: year,
    bodyType,
    sellerName: dealerUser.fullName || dealerUser.name || "Verified Dealer",
    fuelType: sample(["Petrol", "Diesel", "Hybrid"]),
    transmission: sample(["Automatic", "Manual"]),
    engineCapacity: String(randomInt(1200, 5600)),
    mileage,
    mileageMetric: formType === "HEAVY_EQUIPMENT" ? "ENGINE_HOURS" : "KM",
    exteriorColor: sample(["White", "Black", "Silver", "Grey", "Blue", "Red"]),
    interiorColor: sample(["Black", "Beige", "Grey", "Brown"]),
    vinNumber: randomVin(),
    registrationCountry: BAHRAIN_COUNTRY,
    companyName: dealerUser.dealerProfile?.businessName || "",
    mobileNumber: phone,
    whatsappNumber: phone,
    whatsappAvailable: true,
    contactEmail: dealerUser.email,
    description: `${title} listed by a verified Bahrain dealer. Well maintained ${titleNoun.toLowerCase()} with GCC-friendly specifications, clean documents, and ready handover.`,
    hasLoanOption: Math.random() > 0.5,
  };

  if (formType === "COMMERCIAL") {
    vehicleInfo.vehicleType = bodyType;
  }
  if (formType === "HEAVY_EQUIPMENT") {
    vehicleInfo.equipmentType = bodyType;
    vehicleInfo.operatingHours = mileage;
  }
  if (formType === "MOTORBIKE") {
    vehicleInfo.bikeCategory = bodyType;
    vehicleInfo.bikeType = sample(["Standard", "Touring", "Sport"]);
    delete vehicleInfo.engineCapacity;
    delete vehicleInfo.fuelType;
    delete vehicleInfo.transmission;
  }
  if (formType === "CARAVAN") {
    vehicleInfo.mileageNotApplicable = false;
  }

  const salePricing = {
    price: randomInt(
      formType === "HEAVY_EQUIPMENT" || formType === "COMMERCIAL" ? 6500 : 1200,
      formType === "HEAVY_EQUIPMENT" || formType === "COMMERCIAL" ? 85000 : 48000,
    ),
    rentalPrices: {},
    currency: BAHRAIN_CURRENCY,
    isNegotiable: Math.random() > 0.45,
  };

  return {
    behalfUserId: dealerUser._id.toString(),
    behalfUserType: "DEALER",
    category: category._id.toString(),
    listingType,
    condition,
    vehicleInfo,
    specs: buildBaseSpecs(formType),
    features: FEATURE_POOLS[formType] || { features: [] },
    media,
    location: {
      country: BAHRAIN_COUNTRY,
      governorate: location.governorate,
      city: location.city,
      area: location.area,
      mapsLink: `https://maps.google.com/?q=${encodeURIComponent(`${location.city}, Bahrain`)}`,
      showPhoneNumber: true,
      showWhatsappNumber: true,
    },
    pricing:
      listingType === "RENT"
        ? {
            price: null,
            rentalPrices: {
              daily: randomInt(15, 75),
              weekly: randomInt(90, 420),
              monthly: randomInt(300, 1500),
            },
            currency: BAHRAIN_CURRENCY,
            isNegotiable: false,
          }
        : salePricing,
  };
};

const buildPayload = async ({ catalogPool, dealerUser, images, uploadMedia = false }) => {
  const catalogEntry = sample(catalogPool);
  const formType = catalogEntry.category.vehicleFormType;
  const media = await buildMedia(images, formType, { upload: uploadMedia });

  if (formType === "SPECIAL_NUMBER") {
    return buildSpecialNumberPayload({
      category: catalogEntry.category,
      dealerUser,
      media,
    });
  }

  return buildVehiclePayload({
    catalogEntry,
    dealerUser,
    media,
  });
};

const validatePayload = (payload) => {
  const { media, ...formPayload } = payload;
  const { error, value } = createListingByAdminSchema.validate(formPayload, {
    abortEarly: false,
    stripUnknown: false,
  });

  if (error) {
    throw new Error(error.details.map((detail) => detail.message).join("; "));
  }

  return {
    ...value,
    media,
  };
};

const createListingWithRetry = async ({ adminId, payload, maxAttempts = 3 }) => {
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await createListingByAdminService(adminId, payload);
    } catch (error) {
      lastError = error;
      const isDuplicateKey = error?.code === 11000;

      if (!isDuplicateKey || attempt === maxAttempts) {
        throw error;
      }
    }
  }

  throw lastError;
};

const getDemoImageForStoredMedia = (mediaItem, demoImages) => {
  const key = String(mediaItem?.key || "").replace(/^\/+/, "");
  if (!key) return null;

  return demoImages.images.find((image) => image.key === key) || null;
};

const repairMediaItem = async (mediaItem, demoImages, dryRun) => {
  const sourceImage = getDemoImageForStoredMedia(mediaItem, demoImages);

  if (!sourceImage) {
    return {
      item: mediaItem,
      repaired: false,
    };
  }

  if (dryRun) {
    return {
      item: mediaItem,
      repaired: true,
    };
  }

  return {
    item: await uploadDemoImage(sourceImage),
    repaired: true,
  };
};

const repairDemoImagesForDealer = async ({ dealerUser, demoImages, dryRun }) => {
  const listings = await VehicleListing.find({
    owner: dealerUser._id,
    createdByAdmin: true,
    "filledByAdmin.isFilled": true,
    isDeleted: false,
    $or: [
      { "media.featuredImage.key": { $regex: `^${demoImages.folderName}/` } },
      { "media.images.key": { $regex: `^${demoImages.folderName}/` } },
      { "media.secondaryImages.key": { $regex: `^${demoImages.folderName}/` } },
    ],
  });

  let repairedListings = 0;
  let repairedImages = 0;

  for (const listing of listings) {
    let listingChanged = false;

    const featured = await repairMediaItem(
      listing.media?.featuredImage,
      demoImages,
      dryRun,
    );
    if (featured.repaired) {
      listing.media.featuredImage = featured.item;
      listingChanged = true;
      repairedImages += 1;
    }

    const images = [];
    for (const image of listing.media?.images || []) {
      const repaired = await repairMediaItem(image, demoImages, dryRun);
      images.push(repaired.item);
      if (repaired.repaired) {
        listingChanged = true;
        repairedImages += 1;
      }
    }
    listing.media.images = images;

    const secondaryImages = [];
    for (const image of listing.media?.secondaryImages || []) {
      const repaired = await repairMediaItem(image, demoImages, dryRun);
      secondaryImages.push(repaired.item);
      if (repaired.repaired) {
        listingChanged = true;
        repairedImages += 1;
      }
    }
    listing.media.secondaryImages = secondaryImages;

    if (listingChanged) {
      repairedListings += 1;
      console.log(
        `[${dryRun ? "would-repair" : "repaired"}] ${listing.listingId} - ${listing.vehicleInfo?.title}`,
      );

      if (!dryRun) {
        await listing.save();
      }
    }
  }

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? "dry-run" : "apply",
        dealerEmail: dealerUser.email,
        matchedListings: listings.length,
        repairedListings,
        repairedImages,
      },
      null,
      2,
    ),
  );
};

const run = async () => {
  const options = parseArgs();
  await connectDB();

  const [admin, dealerUser, catalogPool, demoImages] = await Promise.all([
    getAdmin(options.adminEmail),
    getDealerUser(options.email),
    getCatalogPool(),
    Promise.resolve(findDemoImages(options.imageFolder)),
  ]);

  if (options.repairImages) {
    await repairDemoImagesForDealer({
      dealerUser,
      demoImages,
      dryRun: options.dryRun,
    });
    return;
  }

  const availability = await getListingBehalfDealerAvailabilityService({
    userId: dealerUser._id,
  });

  if (!availability.subscription || !availability.userSubscription) {
    throw new Error("Selected dealer has no active listing plan.");
  }

  if (availability.listings.remaining < options.count) {
    throw new Error(
      `Selected dealer has only ${availability.listings.remaining} remaining listing slots; ${options.count} requested.`,
    );
  }

  console.log(
    JSON.stringify(
      {
        mode: options.dryRun ? "dry-run" : "apply",
        dealerEmail: dealerUser.email,
        dealerUserId: dealerUser._id,
        adminEmail: admin.email,
        count: options.count,
        remainingSlotsBeforeRun: availability.listings.remaining,
        imageFolder: `public/${demoImages.folderName}`,
        demoImageCount: demoImages.images.length,
        categoryCount: catalogPool.length,
      },
      null,
      2,
    ),
  );

  const created = [];

  for (let index = 0; index < options.count; index += 1) {
    const payload = validatePayload(
      await buildPayload({
        catalogPool,
        dealerUser,
        images: demoImages.images,
        uploadMedia: !options.dryRun,
      }),
    );

    if (options.dryRun) {
      console.log(
        `[dry-run] ${index + 1}/${options.count}: ${payload.vehicleInfo.title} (${payload.listingType}, ${payload.location.city})`,
      );
      continue;
    }

    const listing = await createListingWithRetry({
      adminId: admin._id,
      payload,
    });
    created.push({
      id: listing._id?.toString(),
      listingId: listing.listingId,
      title: listing.vehicleInfo?.title,
      category: listing.category?.name || payload.category,
    });

    console.log(
      `[created] ${index + 1}/${options.count}: ${listing.listingId} - ${listing.vehicleInfo?.title}`,
    );
  }

  console.log(
    JSON.stringify(
      {
        mode: options.dryRun ? "dry-run" : "apply",
        requested: options.count,
        createdCount: created.length,
        created,
      },
      null,
      2,
    ),
  );
};

run()
  .catch((error) => {
    console.error("[createDemoDealerListings]", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
