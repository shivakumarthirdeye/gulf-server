import { createHash } from "node:crypto";
import mongoose from "mongoose";

import UserSubscription, {
  USER_SUBSCRIPTION_SOURCES,
} from "../userSubscription/userSubscription.model.js";
import SubscriptionPlan from "../subscriptionPlan/subscriptionPlan.model.js";
import ListingPlanPurchase from "../listingPlanPurchase/listingPlanPurchase.model.js";
import Category from "../catalog/models/category.model.js";
import Brand from "../catalog/models/brand.model.js";
import CatalogModel from "../catalog/models/catalogModel.model.js";
import { validateListingAttributeValues } from "../catalog/listingAttributeMaster.service.js";
import User from "../user/user.model.js";
import Lead from "../leads/lead.model.js";
import ApiError from "../../utils/ApiError.js";
import {
  getPublicDealerEligibilityStages,
  getPublicVisibleListingMatch,
  getPublishedDealerMatch,
} from "../../utils/publicMarketplaceMatch.js";
import { hasListingCoordinates, resolveListingMapLink } from "./listingMap.js";
import {
  LISTING_CONTACT_FIELDS,
  omitListingContactFields,
  stripListingContactText,
} from "../../utils/publicContactPrivacy.js";
import {
  buildListingSlug,
  buildSellerSlug,
  extractObjectIdFromSlug,
} from "../../utils/seoSlug.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import { getDealerSubscriptionCycleEndDate } from "../dealerSubscription/dealerSubscription.utils.js";
import Dealer from "../dealer/dealer.model.js";
import DealerRating from "../dealer/dealerRating.model.js";
import VehicleListing, {
  LISTING_SOURCES,
  ViewLog,
} from "./vehicleListing.model.js";
import ListingReport from "./listingReport.model.js";
import { translateDocument, translateDocuments } from "../translation/translation.service.js";
import {
  notifySafely,
  sendListingLimitReachedNotification,
  sendListingSubmittedNotification,
  sendNotificationToUser,
} from "../notifications/notification.service.js";
import {
  assertPlanCountryActiveForUser,
  getCountryName,
} from "../subscriptionPlan/subscriptionPlan.countryPricing.js";
import {
  abortMultipartUpload,
  buildStoragePublicUrl,
  completeMultipartUpload,
  createMultipartUpload,
  deleteFile,
  getDirectPutUploadUrl,
  getMultipartPartUploadUrl,
} from "../../utils/storage.service.js";
import {
  optimizeListingImageBestEffort,
  optimizeListingImagesBestEffort,
} from "./vehicleImageOptimization.service.js";

const COUNTRY_CURRENCY_MAP = {
  Bahrain: "BHD",
  BH: "BHD",
  "+973": "BHD",
  "Saudi Arabia": "SAR",
  SA: "SAR",
  "+966": "SAR",
  "United Arab Emirates": "AED",
  UAE: "AED",
  AE: "AED",
  "+971": "AED",
  Kuwait: "KWD",
  KW: "KWD",
  "+965": "KWD",
  Oman: "OMR",
  OM: "OMR",
  "+968": "OMR",
  Qatar: "QAR",
  QA: "QAR",
  "+974": "QAR",
};

const getCurrencyForListingCountry = (country) =>
  COUNTRY_CURRENCY_MAP[String(country || "").trim()] || "BHD";

const VEHICLE_VIDEO_UPLOAD_FOLDER = "vehicle-listings/media/videos";
const VEHICLE_IMAGE_UPLOAD_FOLDER = "vehicle-listings/media/images";
const VEHICLE_BROCHURE_UPLOAD_FOLDER = "vehicle-listings/media/brochures";
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const ALLOWED_BROCHURE_TYPES = ["application/pdf"];
const MAX_VIDEO_UPLOAD_SIZE_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_UPLOAD_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_BROCHURE_UPLOAD_SIZE_BYTES = 20 * 1024 * 1024;

const getFileExtension = (fileName = "") => {
  const extension = String(fileName).split(".").pop()?.toLowerCase();
  return extension && extension !== fileName.toLowerCase() ? extension : "mp4";
};

const buildVideoUploadKey = ({ listingId, fileName }) => (
  `${VEHICLE_VIDEO_UPLOAD_FOLDER}/${listingId}/${Date.now()}-${new mongoose.Types.ObjectId().toString()}.${getFileExtension(fileName)}`
);


const SEARCH_CATEGORY_CONFIG = {
  cars: {
    parentCategory: "VEHICLE",
    names: ["Cars"],
    vehicleFormTypes: ["CAR"],
  },
  motorcycles: {
    parentCategory: "VEHICLE",
    names: ["Motorcycles", "Motorcycle", "Motercycle", "Motercycles"],
    vehicleFormTypes: ["MOTORBIKE"],
  },
  "commercial-vehicles": {
    parentCategory: "VEHICLE",
    names: ["Commercial Vehicles", "Commercial Vehicle"],
    vehicleFormTypes: ["COMMERCIAL"],
  },
  "heavy-equipments": {
    parentCategory: "EQUIPMENT",
    names: ["Heavy Equipment", "Heavy Equipments"],
    vehicleFormTypes: ["HEAVY_EQUIPMENT"],
  },
  buggy: {
    parentCategory: "VEHICLE",
    names: ["Buggies", "Buggy"],
    vehicleFormTypes: ["BUGGY"],
  },
  caravan: {
    parentCategory: "EQUIPMENT",
    names: ["Caravans", "Caravan", "Carvaan"],
    vehicleFormTypes: ["CARAVAN"],
  },
  "special-number": {
    parentCategory: "VEHICLE",
    names: ["Special Numbers", "Special Number"],
    vehicleFormTypes: ["SPECIAL_NUMBER"],
  },
};

const categoryAliases = {
  car: "cars",
  cars: "cars",
  vehicle: "cars",
  vehicles: "cars",
  buggy: "buggy",
  buggies: "buggy",
  caravan: "caravan",
  caravans: "caravan",
  carvaan: "caravan",
  carvaans: "caravan",
  "special-number": "special-number",
  "special-numbers": "special-number",
  "special-number-plate": "special-number",
  "number-plate": "special-number",
  showroom: "cars",
  showrooms: "cars",
  dealer: "cars",
  dealers: "cars",
  motercycle: "motorcycles",
  motercycles: "motorcycles",
  motorcycle: "motorcycles",
  motorcycles: "motorcycles",
  commercial: "commercial-vehicles",
  "commercial-vehicle": "commercial-vehicles",
  "commercial-vehicles": "commercial-vehicles",
  truck: "commercial-vehicles",
  trucks: "commercial-vehicles",
  bus: "commercial-vehicles",
  equipment: "heavy-equipments",
  equipments: "heavy-equipments",
  "heavy-equipment": "heavy-equipments",
  "heavy-equipments": "heavy-equipments",
};

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizeToken = (value = "") =>
  String(value)
    .toLowerCase()
    .trim()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const humanizeSlug = (value = "") =>
  String(value || "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const parseCsv = (value) =>
  String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
const OTHER_OPTION_VALUE = "__OTHER__";
const isOtherFilterValue = (value) =>
  ["other", OTHER_OPTION_VALUE.toLowerCase()].includes(
    String(value || "").trim().toLowerCase(),
  );

const createLooseRegex = (value) => {
  const normalized = humanizeSlug(value).replace(/\([^)]*\)/g, "").trim();
  const tokens = String(normalized || value).match(/[a-z0-9]+/gi) || [];
  const pattern = tokens.length
    ? tokens.map(escapeRegex).join("[^a-z0-9]+")
    : escapeRegex(normalized || value).replace(/\s+/g, "[-_\\s]+");
  return new RegExp(pattern, "i");
};

const createNormalizedValueRegexes = (value) => {
  const normalized = normalizeToken(value);
  const humanized = humanizeSlug(value);
  const values = new Set([value, humanized]);

  if (normalized) {
    values.add(normalized);
    values.add(normalized.replace(/-/g, " "));
  }

  return Array.from(values).filter(Boolean).map(createLooseRegex);
};

const createSearchTokenRegexes = (value) => {
  const tokens = humanizeSlug(value).match(/[a-z0-9]+/gi) || [];
  const uniqueTokens = Array.from(new Set(tokens.map((token) => token.toLowerCase())));

  if (!uniqueTokens.length && value) {
    return [createLooseRegex(value)];
  }

  return uniqueTokens.map((token) => {
    if (token === "rental") {
      return /rent(al)?/i;
    }

    const baseToken = token.length > 3 && token.endsWith("s") ? token.slice(0, -1) : token;
    return new RegExp(escapeRegex(baseToken) + "s?", "i");
  });
};

const isSpecialNumberCategory = async (category) => {
  const categoryDoc =
    typeof category === "object" && category?.vehicleFormType
      ? category
      : await Category.findById(category).select("vehicleFormType").lean();

  return String(categoryDoc?.vehicleFormType || "").toUpperCase() === "SPECIAL_NUMBER";
};

const CARAVAN_GALLERY_IMAGE_LIMIT = 10;

const getMediaCategoryFormType = async (category) => {
  const categoryDoc =
    typeof category === "object" && category?.vehicleFormType
      ? category
      : await Category.findById(category).select("vehicleFormType").lean();

  return String(categoryDoc?.vehicleFormType || "").toUpperCase();
};

const getPrimaryGalleryLimit = (maxPhotos, formType) => {
  if (formType !== "CARAVAN") return maxPhotos;
  return Math.min(maxPhotos ?? CARAVAN_GALLERY_IMAGE_LIMIT, CARAVAN_GALLERY_IMAGE_LIMIT);
};

const enforceGalleryLimit = ({ total, limit, label, planName }) => {
  if (limit === null || limit === undefined || total <= limit) return;

  throw ApiError(
    403,
    planName
      ? `Your plan (${planName}) allows a maximum of ${limit} ${label}`
      : `You can upload a maximum of ${limit} ${label}`
  );
};

const createExactLocationRegex = (value) =>
  new RegExp(`^${escapeRegex(humanizeSlug(value))}$`, "i");

const COUNTRY_LOCATION_ALIASES = {
  bahrain: ["Bahrain", "BH"],
  bh: ["Bahrain", "BH"],
  "saudi-arabia": ["Saudi Arabia", "SA", "KSA"],
  sa: ["Saudi Arabia", "SA", "KSA"],
  ksa: ["Saudi Arabia", "SA", "KSA"],
  kuwait: ["Kuwait", "KW"],
  kw: ["Kuwait", "KW"],
  "united-arab-emirates": ["United Arab Emirates", "UAE", "AE"],
  uae: ["United Arab Emirates", "UAE", "AE"],
  ae: ["United Arab Emirates", "UAE", "AE"],
  oman: ["Oman", "OM"],
  om: ["Oman", "OM"],
  qatar: ["Qatar", "QA"],
  qa: ["Qatar", "QA"],
};

const createCountryLocationFilter = (value) => {
  const normalized = normalizeToken(value);
  const aliases = COUNTRY_LOCATION_ALIASES[normalized] || [value];

  return {
    "location.country": {
      $in: aliases.map(createExactLocationRegex),
    },
  };
};

const getSelectedCountryValue = (query = {}) =>
  String(query.country || query.selectedCountry || query.countryName || "").trim();

const getSelectedCountryFilter = (query = {}) => {
  const selectedCountry = getSelectedCountryValue(query);

  return selectedCountry ? createCountryLocationFilter(selectedCountry) : null;
};

// A dealer belongs to a country through its main address or any of its offices,
// so a dealer with offices in UAE and KSA is listed under both countries.
const getSelectedCountryDealerFilter = (query = {}) => {
  const selectedCountry = getSelectedCountryValue(query);
  if (!selectedCountry) return null;

  const countryMatch = createCountryLocationFilter(selectedCountry)["location.country"];

  return {
    $or: [
      { "location.country": countryMatch },
      { "offices.country": countryMatch },
    ],
  };
};

const doesCountryMatch = (value, selectedCountry) => {
  if (!value || !selectedCountry) return false;
  return createCountryLocationFilter(selectedCountry)["location.country"].$in.some((regex) =>
    regex.test(String(value).trim()),
  );
};

const findOfficeForCountry = (offices = [], selectedCountry = "") =>
  selectedCountry
    ? offices.find((office) => doesCountryMatch(office?.country, selectedCountry)) || null
    : null;

const firstNonEmptyExpression = (...values) =>
  values.reduceRight(
    (fallback, value) => ({
      $let: {
        vars: {
          candidate: {
            $trim: {
              input: {
                $toString: {
                  $ifNull: [value, ""],
                },
              },
            },
          },
        },
        in: {
          $cond: [{ $ne: ["$$candidate", ""] }, "$$candidate", fallback],
        },
      },
    }),
    "",
  );

const hasApprovedDealerExpression = (dealerIdExpression = "$owner.publicDealerId") => ({
  $ne: [{ $ifNull: [dealerIdExpression, null] }, null],
});

const getApprovedDealerLookupStage = (ownerIdExpression, as = "publicDealerDetails") => ({
  $lookup: {
    from: "dealers",
    let: { ownerUserId: ownerIdExpression },
    as,
    pipeline: [
      {
        $match: {
          $expr: {
            $and: [
              { $eq: ["$user", "$$ownerUserId"] },
              { $eq: ["$status", "APPROVED"] },
              { $eq: ["$isPublished", true] },
            ],
          },
        },
      },
      { $sort: { updatedAt: -1, createdAt: -1 } },
      { $limit: 1 },
      { $project: { _id: 1 } },
    ],
  },
});

const ownerWithApprovedDealerExpression = {
  $mergeObjects: [
    "$ownerDetails",
    {
      publicDealerId: { $first: "$publicDealerDetails._id" },
    },
  ],
};

const isDealerBusinessListingExpression = (path = "$listingSource") => ({
  $eq: [path, LISTING_SOURCES.DEALER_BUSINESS],
});

const isDirectAdminListingExpression = ({
  createdByAdminPath = "$createdByAdmin",
  filledByAdminPath = "$filledByAdmin.isFilled",
} = {}) => ({
  $and: [
    { $eq: [createdByAdminPath, true] },
    { $ne: [filledByAdminPath, true] },
  ],
});

const publicSellerNameExpression = {
  $switch: {
    branches: [
      {
        case: isDirectAdminListingExpression(),
        then: "GulfInCart",
      },
      {
        case: isDealerBusinessListingExpression(),
        then: firstNonEmptyExpression(
          "$owner.dealerProfile.businessName",
          "$vehicleInfo.companyName",
          "$vehicleInfo.sellerName",
          "$owner.fullName",
          "Verified dealer",
        ),
      },
    ],
    default: firstNonEmptyExpression(
      "$vehicleInfo.sellerName",
      "$owner.fullName",
      "Private seller",
    ),
  },
};

const recentViewedSellerNameExpression = {
  $switch: {
    branches: [
      {
        case: isDirectAdminListingExpression({
          createdByAdminPath: "$listing.createdByAdmin",
          filledByAdminPath: "$listing.filledByAdmin.isFilled",
        }),
        then: "GulfInCart",
      },
      {
        case: isDealerBusinessListingExpression("$listing.listingSource"),
        then: firstNonEmptyExpression(
          { $first: "$owner.dealerProfile.businessName" },
          "$listing.vehicleInfo.companyName",
          "$listing.vehicleInfo.sellerName",
          { $first: "$owner.fullName" },
          "Verified dealer",
        ),
      },
    ],
    default: firstNonEmptyExpression(
      "$listing.vehicleInfo.sellerName",
      { $first: "$owner.fullName" },
      "Private seller",
    ),
  },
};

const publicListingCardProject = {
  _id: 0,
  id: { $toString: "$_id" },
  translations: 1,
  listingId: 1,
  listingSource: 1,
  status: 1,
  isActive: 1,
  isSold: { $toBool: "$isSold" },
  expiresAt: 1,
  title: {
    $ifNull: [
      "$vehicleInfo.title",
      {
        $trim: {
          input: {
            $concat: [
              { $ifNull: ["$vehicleInfo.brand.name", "$vehicleInfo.brandOther"] },
              " ",
              { $ifNull: ["$vehicleInfo.catalogModel.name", "$vehicleInfo.catalogModelOther"] },
            ],
          },
        },
      },
    ],
  },
  brand: { $ifNull: ["$vehicleInfo.brand.name", "$vehicleInfo.brandOther"] },
  model: { $ifNull: ["$vehicleInfo.catalogModel.name", "$vehicleInfo.catalogModelOther"] },
  category: 1,
  vehicleFormType: { $ifNull: ["$category.vehicleFormType", ""] },
  listingType: 1,
  condition: 1,
  type: {
    $ifNull: [
      "$vehicleInfo.bodyType",
      {
        $ifNull: [
          "$vehicleInfo.vehicleType",
          {
            $ifNull: [
              "$vehicleInfo.equipmentType",
              {
                $ifNull: [
                  "$vehicleInfo.bikeType",
                  {
                    $ifNull: [
                      "$vehicleInfo.bikeCategory",
                      {
                        $ifNull: [
                          "$specs.vehicleClass",
                          { $ifNull: ["$specs.sampleEquipment", ""] },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  vehicleType: { $ifNull: ["$vehicleInfo.vehicleType", ""] },
  equipmentType: { $ifNull: ["$vehicleInfo.equipmentType", ""] },
  bikeCategory: { $ifNull: ["$vehicleInfo.bikeCategory", ""] },
  year: "$vehicleInfo.manufacturingYear",
  mileage: "$vehicleInfo.mileage",
  mileageMetric: { $ifNull: ["$vehicleInfo.mileageMetric", "KM"] },
  fuelType: { $ifNull: ["$vehicleInfo.fuelType", { $ifNull: ["$specs.fuelType", ""] }] },
  transmission: {
    $ifNull: ["$vehicleInfo.transmission", { $ifNull: ["$specs.transmission", ""] }],
  },
  exteriorColor: { $ifNull: ["$vehicleInfo.exteriorColor", ""] },
  bodyType: { $ifNull: ["$vehicleInfo.bodyType", ""] },
  engineCapacity: {
    $ifNull: ["$vehicleInfo.engineCapacity", { $ifNull: ["$specs.engineCapacity", ""] }],
  },
  driveType: { $ifNull: ["$specs.driveType", ""] },
  driveConfiguration: { $ifNull: ["$specs.driveConfiguration", ""] },
  operatingHours: {
    $ifNull: ["$vehicleInfo.operatingHours", { $ifNull: ["$specs.operatingHours", ""] }],
  },
  enginePower: { $ifNull: ["$specs.enginePower", ""] },
  enginePowerHp: { $ifNull: ["$specs.enginePowerHp", ""] },
  seats: { $ifNull: ["$specs.seats", "$specs.seatingCapacity"] },
  seatingCapacity: { $ifNull: ["$specs.seatingCapacity", "$specs.seats"] },
  sleepingCapacity: { $ifNull: ["$specs.sleepingCapacity", ""] },
  grossWeight: { $ifNull: ["$specs.grossWeight", ""] },
  grossVehicleWeight: { $ifNull: ["$specs.grossVehicleWeight", ""] },
  payloadCapacity: { $ifNull: ["$specs.payloadCapacity", ""] },
  operatingWeight: { $ifNull: ["$specs.operatingWeight", ""] },
  numberOfAxles: { $ifNull: ["$specs.numberOfAxles", ""] },
  axleType: { $ifNull: ["$specs.axleType", ""] },
  weight: { $ifNull: ["$specs.weight", ""] },
  plateNumber: { $ifNull: ["$vehicleInfo.plateNumber", ""] },
  plateType: { $ifNull: ["$vehicleInfo.plateType", ""] },
  plateCategory: { $ifNull: ["$vehicleInfo.plateCategory", ""] },
  numberPattern: { $ifNull: ["$vehicleInfo.numberPattern", ""] },
  numberOfDigits: { $ifNull: ["$vehicleInfo.numberOfDigits", ""] },
  price: "$pricing.price",
  rentalPrices: "$pricing.rentalPrices",
  isNegotiable: "$pricing.isNegotiable",
  location: {
    $trim: {
      input: {
        $reduce: {
          input: [
            { $ifNull: ["$location.city", ""] },
            { $ifNull: ["$location.country", ""] },
          ],
          initialValue: "",
          in: {
            $cond: [
              { $eq: ["$$this", ""] },
              "$$value",
              {
                $cond: [
                  { $eq: ["$$value", ""] },
                  "$$this",
                  { $concat: ["$$value", ", ", "$$this"] },
                ],
              },
            ],
          },
        },
      },
    },
  },
  country: { $ifNull: ["$location.country", ""] },
  sellerType: {
    $cond: [
      isDirectAdminListingExpression(),
      "admin",
      { $cond: [isDealerBusinessListingExpression(), "dealer", "owner"] },
    ],
  },
  sellerId: {
    $cond: [
      isDirectAdminListingExpression(),
      "gulfincart",
      { $cond: ["$owner._id", { $toString: "$owner._id" }, null] },
    ],
  },
  dealer: publicSellerNameExpression,
  image: {
    $ifNull: ["$media.featuredImage.url", { $first: "$media.images.url" }],
  },
  imageVariants: {
    $cond: [
      { $ne: [{ $ifNull: ["$media.featuredImage.url", null] }, null] },
      { $ifNull: ["$media.featuredImage.variants", []] },
      { $first: "$media.images.variants" },
    ],
  },
  views: { $ifNull: ["$viewCount", 0] },
  viewCount: { $ifNull: ["$viewCount", 0] },
  isSaved: { $toBool: "$isSaved" },
  isFeatured: {
    $toBool: "$isFeatured",
  },
  isBumpedToTop: {
    $toBool: "$isBumpedToTop",
  },
  publishedAt: { $ifNull: ["$publishedAt", "$createdAt"] },
};

export const PUBLIC_LISTING_CARD_TRANSLATION_PATHS = [
  "title",
  "brand",
  "model",
  "type",
  "fuelType",
  "transmission",
  "exteriorColor",
  "bodyType",
  "driveType",
  "location",
  "country",
  "dealer",
];

export const PUBLIC_LISTING_DETAIL_TRANSLATION_PATHS = [
  "vehicleInfo.title",
  "vehicleInfo.description",
  "vehicleInfo.variantTrim",
  "vehicleInfo.bodyType",
  "vehicleInfo.fuelType",
  "vehicleInfo.transmission",
  "vehicleInfo.exteriorColor",
  "vehicleInfo.interiorColor",
  "vehicleInfo.seatUpholstery",
  "vehicleInfo.registrationCountry",
  "vehicleInfo.companyName",
  "vehicleInfo.plateType",
  "vehicleInfo.plateCategory",
  "vehicleInfo.numberPattern",
  "specs.driveType",
  "specs.engineType",
  "specs.vehicleClass",
  "specs.serviceHistory",
  "specs.accidentHistory",
  "specs.warranty",
  "specs.originalPaintCondition",
  "specs.driveConfiguration",
  "specs.emissionStandard",
  "specs.fuelType",
  "specs.transmission",
  "specs.sampleEquipment",
  "specs.coolingSystem",
  "specs.registrationCountry",
  "location.country",
  "location.governorate",
  "location.city",
  "location.area",
];

const decoratePublicListingSeo = (listing) => {
  if (!listing) return listing;

  const slug = buildListingSlug(listing);
  listing.slug = slug;
  listing.canonicalPath = slug ? `/listing/${slug}` : "";

  return listing;
};

const decoratePublicSellerSeo = (seller) => {
  if (!seller) return seller;

  const slug = buildSellerSlug(seller);
  seller.slug = slug;
  seller.canonicalPath = slug ? `/seller/${slug}` : "";

  return seller;
};

const HOME_CATEGORY_TYPE_COUNT_CONFIG = {
  cars: {
    formType: "CAR",
    fields: ["$vehicleInfo.bodyType"],
    items: [
      { type: "suv", patterns: ["\\bsuv\\b"] },
      { type: "sedan", patterns: ["\\bsedan\\b"] },
      { type: "hatchback", patterns: ["\\bhatchback\\b"] },
      { type: "pickup", patterns: ["\\bpick[\\s-]*up\\b"] },
      { type: "crossover", patterns: ["\\bcrossover\\b"] },
      { type: "coupe", patterns: ["\\bcoupe\\b"] },
      { type: "convertible", patterns: ["\\bconvertible\\b"] },
    ],
  },
  motorcycles: {
    formType: "MOTORBIKE",
    fields: ["$vehicleInfo.bikeType", "$vehicleInfo.bikeCategory"],
    items: [
      { type: "cruiser", patterns: ["\\bcruiser\\b"] },
      { type: "sport-bike", patterns: ["\\bsport\\s*bike\\b", "\\bsport\\b"] },
      { type: "touring", patterns: ["\\btouring\\b"] },
      { type: "adventure-bike", patterns: ["\\badventure\\s*bike\\b", "\\badventure\\b"] },
      { type: "scooter", patterns: ["\\bscooter\\b"] },
      { type: "naked-bike", patterns: ["\\bnaked\\s*bike\\b", "\\bnaked\\b"] },
    ],
  },
  "heavy-equipments": {
    formType: "HEAVY_EQUIPMENT",
    fields: ["$vehicleInfo.equipmentType"],
    items: [
      { type: "excavator", patterns: ["\\bexcavator\\b"] },
      { type: "loader", patterns: ["\\bloader\\b", "\\bwheel\\s*loader\\b"] },
      { type: "bulldozer", patterns: ["\\bbulldozer\\b"] },
      { type: "backhoe-loader", patterns: ["\\bbackhoe\\s*loader\\b"] },
      { type: "forklift", patterns: ["\\bforklift\\b"] },
      { type: "crane", patterns: ["\\bcrane\\b", "\\bmobile\\s*crane\\b"] },
    ],
  },
  "commercial-vehicles": {
    formType: "COMMERCIAL",
    fields: ["$vehicleInfo.vehicleType", "$vehicleInfo.bodyType"],
    items: [
      { type: "bus", patterns: ["\\bbus(es)?\\b"] },
      { type: "truck", patterns: ["\\btruck\\b", "\\btipper\\s*truck\\b", "\\bmini\\s*truck\\b"] },
      { type: "van", patterns: ["\\bvan\\b", "\\bcargo\\s*van\\b"] },
      { type: "pickup", patterns: ["\\bpickup\\b", "\\bpickup\\s*truck\\b"] },
      { type: "trailer", patterns: ["\\btrailer\\b"] },
      { type: "box-body", patterns: ["\\bbox\\s*body\\b", "\\bbox\\s*truck\\b"] },
    ],
  },
};

const buildHomeCategoryTypeAccumulator = (categoryConfig, item) => {
  const fieldMatches = categoryConfig.fields.flatMap((fieldPath) =>
    item.patterns.map((pattern) => ({
      $regexMatch: {
        input: { $ifNull: [fieldPath, ""] },
        regex: pattern,
        options: "i",
      },
    })),
  );

  return {
    $sum: {
      $cond: [
        {
          $and: [
            { $eq: ["$category.vehicleFormType", categoryConfig.formType] },
            { $or: fieldMatches },
          ],
        },
        1,
        0,
      ],
    },
  };
};

const getTypeSearchRegexes = (value) => {
  const values = new Set([humanizeSlug(value)]);
  const withoutBikeSuffix = humanizeSlug(value)
    .replace(/\bmotercycle(s)?\b/gi, "")
    .replace(/\bmotorcycle(s)?\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const normalized = normalizeToken(value);

  if (withoutBikeSuffix) values.add(withoutBikeSuffix);
  if (normalized === "tourer") values.add("Touring");
  if (normalized === "wheel-loader") values.add("Loader");
  if (normalized === "mobile-crane") values.add("Crane");
  if (normalized === "motor-grader") values.add("Grader");
  if (normalized === "box-body") values.add("Box Body");
  if (normalized === "box-body") values.add("Box Truck");
  if (normalized === "pickup") values.add("Pickup Truck");
  if (normalized === "truck") values.add("Tipper Truck");
  if (normalized === "truck") values.add("Mini Truck");
  if (normalized === "van") values.add("Cargo Van");
  if (normalized === "van") values.add("Delivery Van");
  if (normalized === "travel-caravan") values.add("Touring Caravan");
  if (normalized === "luxury-caravan") values.add("Motorhome");
  if (normalized === "family-caravan") values.add("Touring Caravan");
  if (normalized === "dune-buggy") values.add("Dune Buggy");
  if (normalized === "sport-buggy") values.add("Sport Buggy");
  if (normalized === "utility-buggy") values.add("Utility Buggy");
  if (normalized === "recreational") values.add("Recreational");
  if (normalized === "side-by-side") values.add("Side-by-Side");
  if (normalized === "utv") values.add("Side-by-Side");

  return Array.from(values).filter(Boolean).map(createLooseRegex);
};

const addRangeFilter = (filter, field, min, max) => {
  const range = {};

  if (min !== undefined) range.$gte = Number(min);
  if (max !== undefined) range.$lte = Number(max);

  if (Object.keys(range).length) {
    filter[field] = range;
  }
};

const addMultiPathRegexFilter = (filter, fields, values = []) => {
  const regexes = values.flatMap(createNormalizedValueRegexes);

  if (!regexes.length) return;

  filter.$and = [
    ...(filter.$and || []),
    {
      $or: fields.map((field) => ({
        [field]: { $in: regexes },
      })),
    },
  ];
};

const getSeatCapacityMatchers = (values = []) => {
  const seatNumbers = values
    .map((item) => Number(String(item).match(/\d+/)?.[0]))
    .filter(Number.isFinite);

  const uniqueSeatNumbers = Array.from(new Set(seatNumbers));

  return {
    numbers: uniqueSeatNumbers,
    strings: uniqueSeatNumbers.map(String),
    labels: uniqueSeatNumbers.map(
      (seatNumber) =>
        new RegExp(`^\\s*0*${seatNumber}\\+?\\s*(?:seaters?|seats?|persons?)?\\s*$`, "i"),
    ),
  };
};

const addSeatCapacityFilter = (filter, values = []) => {
  const { numbers, strings, labels } = getSeatCapacityMatchers(values);

  if (!numbers.length) {
    return;
  }

  const matchers = [...numbers, ...strings, ...labels];

  filter.$and = [
    ...(filter.$and || []),
    {
      $or: [
        { "specs.seats": { $in: matchers } },
        { "specs.seatingCapacity": { $in: matchers } },
      ],
    },
  ];
};

const getSearchText = (query) =>
  query.q ||
  query.keyword ||
  humanizeSlug(query.listing) ||
  humanizeSlug(query.dealer) ||
  "";

const mapListingCategoryToSubscriptionCategory = (category = {}) => {
  const formType = String(category.vehicleFormType || "").toUpperCase();

  if (["HEAVY_EQUIPMENT", "CARAVAN"].includes(formType)) {
    return "HEAVY_EQUIPMENT";
  }

  if (formType === "COMMERCIAL") {
    return "COMMERCIAL_VEHICLES";
  }

  if (["CAR", "MOTORBIKE", "BUGGY", "SPECIAL_NUMBER"].includes(formType)) {
    return "CARS_BIKES";
  }

  const normalized = [
    category.name,
    category.parentCategory,
    category.vehicleFormType,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  if (/caravan|carvaan/.test(normalized)) return "HEAVY_EQUIPMENT";
  if (/heavy|equipment/.test(normalized)) return "HEAVY_EQUIPMENT";
  if (/commercial/.test(normalized)) return "COMMERCIAL_VEHICLES";

  return "CARS_BIKES";
};

const getSubscriptionPlanPriceSnapshot = (plan) => {
  const tier = plan?.pricingTiers?.[0] || {};
  const basePrice = Number(plan?.basePrice ?? tier.basePrice ?? tier.price ?? 0);
  const vatEnabled = basePrice > 0 && Boolean(plan?.vatEnabled ?? tier.vatEnabled);
  const vatPercentage = vatEnabled ? Number(plan?.vatPercentage ?? tier.vatPercentage ?? 0) : 0;
  const taxName = String(plan?.taxName ?? tier.taxName ?? "VAT").trim() || "VAT";
  const vatAmount = vatEnabled
    ? Number(plan?.vatAmount ?? tier.vatAmount ?? basePrice * (vatPercentage / 100))
    : 0;
  const finalPrice = Number(
    plan?.finalPrice ?? tier.finalPrice ?? tier.price ?? basePrice + vatAmount
  );

  return {
    basePrice,
    vatEnabled,
    vatPercentage,
    taxName,
    vatAmount,
    finalPrice,
  };
};

const FREE_PLAN_UNAVAILABLE_MESSAGE = "Free Plan is unavailable";

const normalizeEmail = (value = "") => String(value || "").trim().toLowerCase();
const normalizePhone = (value = "") => String(value || "").replace(/[^\d+]/g, "").trim();
const getPhoneVariants = (value = "") =>
  Array.from(new Set([String(value || "").trim(), normalizePhone(value)].filter(Boolean)));

const buildFreeListingIdentityFilters = ({ userId, user }) => {
  const filters = [{ user: userId }];
  const email = normalizeEmail(user?.email);
  const phoneVariants = getPhoneVariants(user?.phone);

  if (email) {
    filters.push({ userEmailSnapshot: email });
  }

  if (user?.countryCode && phoneVariants.length) {
    filters.push({
      userCountryCodeSnapshot: user.countryCode,
      userPhoneSnapshot: { $in: phoneVariants },
    });
  }

  return filters;
};

const buildLegacyFreeUserQuery = (user) => {
  const filters = [];
  const email = normalizeEmail(user?.email);
  const phoneVariants = getPhoneVariants(user?.phone);

  if (email) {
    filters.push({ email });
  }

  if (user?.countryCode && phoneVariants.length) {
    filters.push({
      countryCode: user.countryCode,
      phone: { $in: phoneVariants },
    });
  }

  return filters.length ? { $or: filters } : { _id: user?._id };
};

const assertFreeListingAvailableForSubmit = async ({ userId, session }) => {
  const user = await User.findById(userId)
    .select("countryIso countryCode email phone isPhoneVerified")
    .session(session);

  if (!user) {
    throw ApiError(404, "User not found");
  }

  if (!user.isPhoneVerified || !user.countryCode || !user.phone) {
    throw ApiError(403, FREE_PLAN_UNAVAILABLE_MESSAGE);
  }

  user.email = normalizeEmail(user.email);
  user.phone = normalizePhone(user.phone);

  return user;
};

const assertFreeListingLimitAvailable = async ({
  userId,
  user,
  plan,
  session,
}) => {
  if (!plan?.freeListingLimitEnabled) {
    return;
  }

  const limit = Math.max(1, Number(plan.freeListingLimitCount || 1));

  const usedFreeListingCount = await ListingPlanPurchase.countDocuments({
    isFreePlan: true,
    status: "PAID",
    $or: buildFreeListingIdentityFilters({ userId, user }),
  }).session(session);

  const legacyFreeUserIds = await User.distinct(
    "_id",
    buildLegacyFreeUserQuery(user),
  ).session(session);

  const legacyFreeSubscription = await UserSubscription.findOne({
    user: { $in: [...legacyFreeUserIds, userId] },
    pricePaid: 0,
    category: { $in: ["CARS_BIKES", "COMMERCIAL_VEHICLES", "HEAVY_EQUIPMENT"] },
  }).session(session);

  const totalUsedFreeListings =
    usedFreeListingCount + (legacyFreeSubscription ? 1 : 0);

  if (totalUsedFreeListings >= limit) {
    throw ApiError(
      409,
      FREE_PLAN_UNAVAILABLE_MESSAGE,
    );
  }
};

const buildFreeListingPlanPurchasePayload = ({ userId, listing, plan, user }) => {
  const price = getSubscriptionPlanPriceSnapshot(plan);

  return {
    user: userId,
    listing: listing._id,
    plan: plan._id,
    category: plan.category,
    planNameSnapshot: plan.planName,
    listingDurationSnapshot: plan.listingDuration,
    maxPhotosSnapshot: plan.maxPhotos,
    maxVideosSnapshot: plan.maxVideos,
    visibilitySnapshot: plan.visibility,
    hasFeaturedListingSnapshot: Boolean(plan.hasFeaturedListing),
    hasAutomaticListingRefreshSnapshot: Boolean(plan.hasAutomaticListingRefresh),
    hasWhatsappPhoneEnquiriesSnapshot: plan.hasWhatsappPhoneEnquiries !== false,
    requiresAdminApprovalSnapshot: plan.requiresAdminApproval !== false,
    basePrice: price.basePrice,
    vatEnabled: price.vatEnabled,
    vatPercentage: price.vatPercentage,
    taxName: price.taxName,
    vatAmount: price.vatAmount,
    finalPrice: price.finalPrice,
    currency: plan.currency || "BHD",
    isFreePlan: true,
    userCountryIsoSnapshot: user.countryIso || "",
    userCountryCodeSnapshot: user.countryCode || "",
    userPhoneSnapshot: user.phone || "",
    userEmailSnapshot: normalizeEmail(user.email),
    paymentMethod: "CARD",
    walletAmountUsed: 0,
    onlineAmountPaid: 0,
    paymentReference: "FREE_LISTING_PLAN_SUBMIT",
    status: "PAID",
  };
};

const resolveCategoryKey = (value = "") => {
  const normalized = normalizeToken(value);
  return SEARCH_CATEGORY_CONFIG[normalized] ? normalized : categoryAliases[normalized] || "";
};

const CATEGORY_CACHE_TTL_MS = 5 * 60 * 1000;
const categoryIdsCache = new Map();

const getCategoryIdsForSearch = async ({ category, categoryId }) => {
  const categoryKey = resolveCategoryKey(category);
  const config = SEARCH_CATEGORY_CONFIG[categoryKey];

  if (!config && !categoryId) return [];

  const cacheKey = `${categoryKey}|${categoryId || ""}`;
  const cached = categoryIdsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const value = await getCategoryIdsForSearchUncached({ category, categoryId });
  categoryIdsCache.set(cacheKey, { value, expiresAt: Date.now() + CATEGORY_CACHE_TTL_MS });
  return value;
};

const getCategoryIdsForSearchUncached = async ({ category, categoryId }) => {
  const categoryKey = resolveCategoryKey(category);
  const config = SEARCH_CATEGORY_CONFIG[categoryKey];

  if (categoryId && mongoose.Types.ObjectId.isValid(categoryId)) {
    const categoryObjectId = new mongoose.Types.ObjectId(categoryId);

    if (!config) {
      return [categoryObjectId];
    }

    const matchingCategory = await Category.findOne({
      _id: categoryObjectId,
      isDeleted: false,
      status: "ACTIVE",
      parentCategory: config.parentCategory,
      $or: [
        {
          name: {
            $in: config.names.map((name) => new RegExp(`^${escapeRegex(name)}$`, "i")),
          },
        },
        ...(config.vehicleFormTypes?.length
          ? [{ vehicleFormType: { $in: config.vehicleFormTypes } }]
          : []),
      ],
    }).select("_id").lean();

    if (matchingCategory) {
      return [matchingCategory._id];
    }
  }

  if (!config) return [];

  const categories = await Category.find({
    isDeleted: false,
    status: "ACTIVE",
    parentCategory: config.parentCategory,
    $or: [
      {
        name: {
          $in: config.names.map((name) => new RegExp(`^${escapeRegex(name)}$`, "i")),
        },
      },
      ...(config.vehicleFormTypes?.length
        ? [{ vehicleFormType: { $in: config.vehicleFormTypes } }]
        : []),
    ],
  }).select("_id").lean();

  return categories.map((item) => item._id);
};

const mapListingTypeFilters = (queryValues, conditionValues) => {
  const conditions = new Set(parseCsv(conditionValues).map((item) => normalizeToken(item).toUpperCase()));
  const listingTypes = new Set();

  parseCsv(queryValues).forEach((item) => {
    const value = normalizeToken(item);

    if (value === "new") conditions.add("NEW");
    if (value === "used") conditions.add("USED");
    if (value === "certified") conditions.add("CERTIFIED");
    if (value === "rental" || value === "rent") listingTypes.add("RENT");
    if (value === "sale" || value === "sell") listingTypes.add("SALE");
  });

  return {
    conditions: Array.from(conditions).filter((value) =>
      ["NEW", "USED", "CERTIFIED"].includes(value),
    ),
    listingTypes: Array.from(listingTypes),
  };
};

const getSortForSearch = (sort = "relevance") => {
  if (sort === "views") {
    return { viewCount: -1, publishedAt: -1, createdAt: -1, _id: -1 };
  }

  return { isBumpedToTop: -1, publishedAt: -1, createdAt: -1, _id: -1 };
};

export const getHomeCategoryTypeCountsService = async (query = {}) => {
  const match = {
    ...getPublicVisibleListingMatch(),
    ...(getSelectedCountryFilter(query) || {}),
  };
  const groupStage = { _id: null };

  Object.entries(HOME_CATEGORY_TYPE_COUNT_CONFIG).forEach(([categoryKey, categoryConfig]) => {
    categoryConfig.items.forEach((item) => {
      groupStage[`${categoryKey}__${item.type}`] = buildHomeCategoryTypeAccumulator(
        categoryConfig,
        item,
      );
    });
  });

  const [rawCounts = {}] = await VehicleListing.aggregate([
    { $match: match },
    {
      $lookup: {
        from: "categories",
        let: { categoryId: "$category" },
        as: "category",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$categoryId"] } } },
          { $project: { vehicleFormType: 1 } },
        ],
      },
    },
    { $unwind: { path: "$category", preserveNullAndEmptyArrays: false } },
    { $group: groupStage },
  ]);

  const counts = {};

  Object.entries(HOME_CATEGORY_TYPE_COUNT_CONFIG).forEach(([categoryKey, categoryConfig]) => {
    counts[categoryKey] = {};

    categoryConfig.items.forEach((item) => {
      counts[categoryKey][item.type] = Number(rawCounts[`${categoryKey}__${item.type}`] || 0);
    });
  });

  return {
    country: String(query.country || query.selectedCountry || query.countryName || "").trim(),
    counts,
  };
};

const homepageFeaturedAddOnRegex = /homepage/i;
const bumpAddOnRegex = /bump/i;
const PROMOTION_TYPES = Object.freeze({
  NONE: "NONE",
  FEATURED_LISTING: "FEATURED_LISTING",
  BUMP_TO_TOP: "BUMP_TO_TOP",
  HOMEPAGE_FEATURED: "HOMEPAGE_FEATURED",
});
const VIEW_DEDUPE_WINDOW_MS = 60 * 60 * 1000;

const toObjectId = (value) => {
  if (!value) return null;
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (mongoose.Types.ObjectId.isValid(value)) return new mongoose.Types.ObjectId(value);
  return null;
};

const sameObjectId = (left, right) => {
  if (!left || !right) return false;
  return String(left) === String(right);
};

const inferPromotionType = (name = "", explicitType = PROMOTION_TYPES.NONE) => {
  if (explicitType && explicitType !== PROMOTION_TYPES.NONE) {
    return explicitType;
  }

  if (bumpAddOnRegex.test(name)) {
    return PROMOTION_TYPES.BUMP_TO_TOP;
  }

  if (/homepage/i.test(name)) {
    return PROMOTION_TYPES.HOMEPAGE_FEATURED;
  }

  if (/featured/i.test(name)) {
    return PROMOTION_TYPES.FEATURED_LISTING;
  }

  return PROMOTION_TYPES.NONE;
};

const isHomepageFeaturedPromotionType = (type) =>
  type === PROMOTION_TYPES.HOMEPAGE_FEATURED;

const isBumpToTopPromotionType = (plan = {}) =>
  inferPromotionType(plan.planNameSnapshot || plan.planName, plan.promotionTypeSnapshot || plan.promotionType) ===
  PROMOTION_TYPES.BUMP_TO_TOP;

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
  activatedAt: listing.submittedAt || listing.createdAt || new Date(),
  expiresAt: null,
});

const syncListingPromotions = (listing) => {
  const addOns = Array.isArray(listing.addOns) ? listing.addOns : [];
  const featuredAddOn = addOns.find((addOn) =>
    isHomepageFeaturedPromotionType(
      inferPromotionType(addOn.planNameSnapshot, addOn.promotionTypeSnapshot)
    )
  );
  const bumpAddOn = addOns.find(
    (addOn) =>
      inferPromotionType(addOn.planNameSnapshot, addOn.promotionTypeSnapshot) ===
      PROMOTION_TYPES.BUMP_TO_TOP
  );

  const legacyBumpActive = Boolean(listing.bumpToTop?.isActive);
  const bumpActive = legacyBumpActive || (!listing.isBulkListing && Boolean(bumpAddOn));

  listing.promotions = {
    isFeatured: Boolean(featuredAddOn),
    isBumpedToTop: bumpActive,
    featured: featuredAddOn
      ? buildAddOnPromotionDetail(listing, featuredAddOn)
      : emptyPromotionDetail(),
    bumpToTop: bumpActive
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

  return listing;
};

const consumeListingAddOns = async ({ listing, userId, session }) => {
  for (const addOn of listing.addOns || []) {
    if (!addOn.subscriptionId) {
      continue;
    }

    const addOnSubscription = await UserSubscription.findOne({
      _id: addOn.subscriptionId,
      user: userId,
      status: "ACTIVE",
      isAddOn: true,
    }).session(session);

    if (!addOnSubscription) {
      throw ApiError(400, `Add-on plan is no longer active: ${addOn.planNameSnapshot}`);
    }

    const maxUses = addOnSubscription.activeListingCountSnapshot;
    const hasQuota =
      maxUses === null || maxUses === undefined || addOnSubscription.listingsUsed < maxUses;

    if (!hasQuota) {
      throw ApiError(
        403,
        `${addOn.planNameSnapshot} has already been used on its allowed number of listings`
      );
    }

    addOnSubscription.listingsUsed += 1;

    if (maxUses === null || maxUses === undefined || addOnSubscription.listingsUsed >= maxUses) {
      addOnSubscription.status = "EXHAUSTED";
    }

    await addOnSubscription.save({ session });
  }
};

const addNumericExpressionRange = (filter, fields, min, max) => {
  const normalizedFields = Array.isArray(fields) ? fields : [fields];
  const comparisons = [];

  if (min !== undefined && Number.isFinite(Number(min))) comparisons.push(["$gte", Number(min)]);
  if (max !== undefined && Number.isFinite(Number(max))) comparisons.push(["$lte", Number(max)]);
  if (!comparisons.length) return;

  const toNumericExpression = (field) => ({
    $convert: {
      input: {
        $let: {
          vars: {
            rawValue: `$${field}`,
            regexValue: {
              $regexFind: {
                input: { $toString: { $ifNull: [`$${field}`, ""] } },
                regex: /-?\d+(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?/,
              },
            },
          },
          in: {
            $cond: [
              { $in: [{ $type: "$$rawValue" }, ["int", "long", "double", "decimal"]] },
              "$$rawValue",
              {
                $replaceAll: {
                  input: { $ifNull: ["$$regexValue.match", ""] },
                  find: ",",
                  replacement: "",
                },
              },
            ],
          },
        },
      },
      to: "double",
      onError: null,
      onNull: null,
    },
  });

  const resolvedNumericExpression = normalizedFields.reduceRight(
    (fallback, field) => ({
      $let: {
        vars: {
          numericValue: toNumericExpression(field),
        },
        in: {
          $cond: [{ $ne: ["$$numericValue", null] }, "$$numericValue", fallback],
        },
      },
    }),
    null,
  );

  filter.$and = [
    ...(filter.$and || []),
    {
      $expr: {
        $let: {
          vars: {
            numericValue: resolvedNumericExpression,
          },
          in: {
            $and: [
              { $ne: ["$$numericValue", null] },
              ...comparisons.map(([operator, value]) => ({
                [operator]: ["$$numericValue", value],
              })),
            ],
          },
        },
      },
    },
  ];
};

const getPowerFilterFields = (categoryKey) => {
  switch (categoryKey) {
    case "heavy-equipments":
      return ["specs.enginePowerHp", "specs.enginePower", "vehicleInfo.enginePower", "specs.horsepower"];
    case "commercial-vehicles":
      return ["specs.enginePower", "vehicleInfo.enginePower", "specs.enginePowerHp", "specs.horsepower"];
    case "motorcycles":
      return ["specs.horsepower", "specs.enginePowerHp", "specs.enginePower", "vehicleInfo.enginePower"];
    default:
      return ["specs.horsepower", "specs.enginePowerHp", "specs.enginePower", "vehicleInfo.enginePower"];
  }
};

const getWeightFilterFields = (categoryKey) => {
  switch (categoryKey) {
    case "heavy-equipments":
      return ["specs.operatingWeight", "specs.weight", "specs.grossVehicleWeight"];
    case "commercial-vehicles":
      return ["specs.grossVehicleWeight", "specs.weight", "specs.operatingWeight"];
    default:
      return ["specs.grossVehicleWeight", "specs.weight", "specs.operatingWeight"];
  }
};

const FEATURE_VALUE_ALIASES = {
  "abs": ["ABS (Anti-lock Braking System)"],
  "diff-lock": ["Differential Lock"],
  "rear-camera": ["Reverse Camera", "Reversing Camera", "Rear View Camera", "Backup Camera"],
  "tyre-pressure-monitor": [
    "Tyre Pressure Monitoring System (TPMS)",
    "Tire Pressure Monitoring System (TPMS)",
    "TPMS (Tyre Pressure Monitoring System)",
  ],
  "tire-pressure-monitor": [
    "Tyre Pressure Monitoring System (TPMS)",
    "Tire Pressure Monitoring System (TPMS)",
    "TPMS (Tyre Pressure Monitoring System)",
  ],
  "rops-fops-cert": ["ROPS Certified Cabin", "FOPS Certified Cabin", "ROPS/FOPS Certified Cabin"],
  "rops-cabin": ["ROPS Certified Cabin"],
  "fops-cabin": ["FOPS Certified Cabin"],
  "auto-greasing": ["Auto Greasing System"],
  "work-lamp": ["Work Lights", "LED Work Lights"],
};

const getFeatureValueRegexes = (value) => {
  const normalized = normalizeToken(value);
  const values = new Set([value, ...(FEATURE_VALUE_ALIASES[normalized] || [])]);

  return Array.from(values).flatMap(createNormalizedValueRegexes);
};

const getVisitorKey = ({ userId, ip } = {}) => {
  if (userId) return "";

  return String(ip || "").trim();
};

export const mapPublicListing = (listing) => {

  const vehicleInfo = listing.vehicleInfo || {};
  const specs = listing.specs || {};
  const location = listing.location || {};
  const pricing = listing.pricing || {};
  const owner = listing.owner || {};
  const brandName = vehicleInfo.brand?.name || "";
  const modelName = vehicleInfo.catalogModel?.name || "";
  const title = vehicleInfo.title || [brandName, modelName].filter(Boolean).join(" ") || "Listing";
  const featuredMedia = listing.media?.featuredImage?.url
    ? listing.media.featuredImage
    : listing.media?.images?.[0] || null;
  const featuredImage = featuredMedia?.url || null;
  const expiresAt = listing.expiresAt ? new Date(listing.expiresAt) : null;
  const isExpired =
    listing.status === "EXPIRED" ||
    Boolean(expiresAt && Number.isFinite(expiresAt.getTime()) && expiresAt <= new Date());
  const isSold = Boolean(listing.isSold);
  const unavailableReason = isSold ? "sold" : isExpired ? "expired" : "";
  const isDealerBusinessListing = listing.listingSource === LISTING_SOURCES.DEALER_BUSINESS;
  const isDirectAdminListing =
    listing.createdByAdmin && listing.filledByAdmin?.isFilled !== true;
  const sellerType = isDirectAdminListing ? "admin" : isDealerBusinessListing ? "dealer" : "owner";
  const dealerProfile = owner.dealerProfile || {};
  const sellerDisplayName =
    sellerType === "admin"
      ? "GulfInCart"
      : sellerType === "dealer"
        ? dealerProfile.businessName ||
          vehicleInfo.companyName ||
          vehicleInfo.sellerName ||
          owner.fullName ||
          "Verified dealer"
        : vehicleInfo.sellerName || owner.fullName || "Private seller";

  return {
    id: String(listing._id),
    listingId: listing.listingId,
    listingSource: listing.listingSource || "",
    status: listing.status,
    isActive: Boolean(listing.isActive),
    isSold,
    isExpired,
    expiresAt: listing.expiresAt || null,
    availabilityStatus: unavailableReason || "available",
    unavailableReason,
    title,
    brand: brandName,
    model: modelName,
    category: listing.category,
    vehicleFormType: listing.category?.vehicleFormType || "",
    listingType: listing.listingType,
    condition: listing.condition,
    type:
      vehicleInfo.bodyType ||
      vehicleInfo.vehicleType ||
      vehicleInfo.equipmentType ||
      vehicleInfo.bikeType ||
      vehicleInfo.bikeCategory ||
      specs.vehicleClass ||
      specs.sampleEquipment ||
      "",
    vehicleType: vehicleInfo.vehicleType || "",
    equipmentType: vehicleInfo.equipmentType || "",
    bikeCategory: vehicleInfo.bikeCategory || "",
    year: vehicleInfo.manufacturingYear,
    mileage: vehicleInfo.mileage,
    mileageMetric: vehicleInfo.mileageMetric || "KM",
    fuelType: vehicleInfo.fuelType || specs.fuelType || "",
    transmission: vehicleInfo.transmission || specs.transmission || "",
    exteriorColor: vehicleInfo.exteriorColor || "",
    bodyType: vehicleInfo.bodyType || "",
    engineCapacity: vehicleInfo.engineCapacity || specs.engineCapacity || "",
    driveType: specs.driveType || "",
    driveConfiguration: specs.driveConfiguration || "",
    operatingHours: vehicleInfo.operatingHours || specs.operatingHours || "",
    enginePower: specs.enginePower || "",
    enginePowerHp: specs.enginePowerHp || "",
    seats: specs.seats || specs.seatingCapacity,
    seatingCapacity: specs.seatingCapacity || specs.seats,
    sleepingCapacity: specs.sleepingCapacity || "",
    grossWeight: specs.grossWeight || "",
    grossVehicleWeight: specs.grossVehicleWeight || "",
    payloadCapacity: specs.payloadCapacity || "",
    operatingWeight: specs.operatingWeight || "",
    numberOfAxles: specs.numberOfAxles || "",
    axleType: specs.axleType || "",
    weight: specs.weight || "",
    plateNumber: vehicleInfo.plateNumber || "",
    plateType: vehicleInfo.plateType || "",
    plateCategory: vehicleInfo.plateCategory || "",
    numberPattern: vehicleInfo.numberPattern || "",
    numberOfDigits: vehicleInfo.numberOfDigits || "",
    price: pricing.price,
    rentalPrices: pricing.rentalPrices || {},
    currency: pricing.currency || getCurrencyForListingCountry(location.country),
    isNegotiable: pricing.isNegotiable,
    location: [location.city, location.governorate, location.country].filter(Boolean).join(", "),
    country: location.country || "",
    sellerType,
    sellerId: isDirectAdminListing ? "gulfincart" : owner._id ? String(owner._id) : null,
    dealer: sellerDisplayName,
    image: featuredImage,
    imageVariants: featuredMedia?.variants || [],
    views: listing.viewCount || 0,
    viewCount: listing.viewCount || 0,
    isSaved: Boolean(listing.isSaved),
    isFeatured: Boolean(listing.promotions?.isFeatured || listing.isFeatured),
    isBumpedToTop: Boolean(
      listing.promotions?.isBumpedToTop || listing.isBumpedToTop || listing.bumpToTop?.isActive
    ),
    publishedAt: listing.publishedAt || listing.createdAt,
  };
};

const getSavedLookupStages = (userId) => {
  if (!userId) {
    return [{ $addFields: { isSaved: false } }];
  }

  const savedUserId = new mongoose.Types.ObjectId(userId);

  return [
    {
      $lookup: {
        from: "savedvehicles",
        let: { listingObjectId: "$_id" },
        as: "savedVehicleMatches",
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$listing", "$$listingObjectId"] },
                  { $eq: ["$user", savedUserId] },
                ],
              },
            },
          },
          { $project: { _id: 1 } },
        ],
      },
    },
    {
      $addFields: {
        isSaved: { $gt: [{ $size: "$savedVehicleMatches" }, 0] },
      },
    },
    { $project: { savedVehicleMatches: 0 } },
  ];
};

const getComparableValue = (listing, paths) => {
  const pathList = Array.isArray(paths) ? paths : [paths];

  for (const path of pathList) {
    const value = String(path)
      .split(".")
      .reduce((current, key) => (current == null ? undefined : current[key]), listing);

    if (value !== undefined && value !== null && value !== "") {
      return value;
    }
  }

  return null;
};

const normalizeComparableValue = (value) => {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (value instanceof Date) return value.toISOString().split("T")[0];
  if (Array.isArray(value)) return value.length ? value.join(", ") : null;
  if (typeof value === "object") return value.name || value.title || value.url || String(value._id || "");
  return value;
};

const hasDifferentValues = (values) => {
  const normalized = values.map((value) =>
    value === null || value === undefined ? "" : String(value).trim().toLowerCase(),
  );

  return new Set(normalized).size > 1;
};

const field = (key, label, paths) => ({ key, label, paths });

const COMMON_COMPARE_SECTIONS = [
  {
    key: "ownership",
    title: "Ownership & Registration",
    fields: [
      field("warranty", "Warranty", ["specs.warranty", "specs.hasWarrantyAvailable"]),
      field("insuranceValid", "Insurance Covered", ["specs.insuranceValid", "specs.insuranceIncluded"]),
      field("serviceHistory", "Service History", "specs.serviceHistory"),
      field("registrationCountry", "Registration", [
        "vehicleInfo.registrationCountry",
        "specs.registrationCountry",
        "location.country",
      ]),
      field("registrationExpiry", "Reg. Expiry", "vehicleInfo.registrationExpiry"),
      field("importStatus", "Import Status", "specs.isImported"),
      field("accidentHistory", "Accident History", "specs.accidentHistory"),
      field("previousOwners", "Previous Owners", ["specs.previousOwners", "specs.numberOfOwners"]),
      field("gccSpec", "GCC Spec", "specs.isGccSpecs"),
      field("numberOfKeys", "Number of Keys", "specs.numberOfKeys"),
    ],
  },
];

const COMPARE_SECTION_CONFIG = {
  CAR: [
    {
      key: "general",
      title: "General",
      fields: [
        field("year", "Year", "vehicleInfo.manufacturingYear"),
        field("condition", "Condition", "condition"),
        field("bodyType", "Body Type", ["vehicleInfo.bodyType", "specs.vehicleClass"]),
        field("color", "Color", "vehicleInfo.exteriorColor"),
        field("doors", "Doors", "specs.doors"),
        field("seats", "Seats", "specs.seats"),
      ],
    },
    {
      key: "enginePerformance",
      title: "Engine & Performance",
      fields: [
        field("engine", "Engine", ["specs.engineType", "vehicleInfo.engineCapacity", "specs.engineCapacity"]),
        field("cylinders", "Cylinders", "specs.numberOfCylinders"),
        field("horsepower", "Horsepower", "specs.horsepower"),
        field("torque", "Torque", "specs.torque"),
        field("driveType", "Drivetrain", "specs.driveType"),
        field("topSpeed", "Top Speed", "specs.topSpeed"),
      ],
    },
    {
      key: "transmissionFuel",
      title: "Transmission & Fuel",
      fields: [
        field("transmission", "Transmission", ["vehicleInfo.transmission", "specs.transmission"]),
        field("fuelType", "Fuel Type", ["vehicleInfo.fuelType", "specs.fuelType"]),
        field("fuelTank", "Fuel Tank", "specs.fuelTankCapacity"),
        field("consumption", "Consumption", ["specs.fuelConsumption", "vehicleInfo.fuelConsumption"]),
      ],
    },
    {
      key: "dimensionsWeight",
      title: "Dimensions & Weight",
      fields: [
        field("length", "Length", ["specs.length", "vehicleInfo.length"]),
        field("width", "Width", ["specs.width", "vehicleInfo.width"]),
        field("height", "Height", ["specs.height", "vehicleInfo.height"]),
        field("wheelbase", "Wheelbase", ["specs.wheelbase", "vehicleInfo.wheelbase"]),
        field("kerbWeight", "Kerb Weight", ["specs.kerbWeight", "specs.weight"]),
      ],
    },
    ...COMMON_COMPARE_SECTIONS,
  ],
  COMMERCIAL: [
    {
      key: "general",
      title: "General",
      fields: [
        field("year", "Year", "vehicleInfo.manufacturingYear"),
        field("condition", "Condition", "condition"),
        field("vehicleType", "Vehicle Type", [
          "vehicleInfo.vehicleType",
          "vehicleInfo.bodyType",
          "specs.vehicleClass",
        ]),
        field("color", "Color", "vehicleInfo.exteriorColor"),
        field("doors", "Doors", "specs.doors"),
        field("seats", "Seats", ["specs.seatingCapacity", "specs.seats"]),
      ],
    },
    {
      key: "enginePerformance",
      title: "Engine & Performance",
      fields: [
        field("engine", "Engine", ["specs.engineCapacity", "vehicleInfo.engineCapacity"]),
        field("enginePower", "Engine Power", ["specs.enginePower", "specs.enginePowerHp", "specs.horsepower"]),
        field("torque", "Torque", "specs.torque"),
        field("driveConfiguration", "Drive Configuration", ["specs.driveConfiguration", "specs.driveType"]),
        field("payloadCapacity", "Payload Capacity", "specs.payloadCapacity"),
        field("grossVehicleWeight", "Gross Vehicle Weight (kg)", "specs.grossVehicleWeight"),
      ],
    },
    {
      key: "transmissionFuel",
      title: "Transmission & Fuel",
      fields: [
        field("transmission", "Transmission", ["specs.transmission", "vehicleInfo.transmission"]),
        field("fuelType", "Fuel Type", ["specs.fuelType", "vehicleInfo.fuelType"]),
        field("fuelTank", "Fuel Tank", "specs.fuelTankCapacity"),
        field("emissionStandard", "Emission Standard", "specs.emissionStandard"),
      ],
    },
    ...COMMON_COMPARE_SECTIONS,
  ],
  HEAVY_EQUIPMENT: [
    {
      key: "general",
      title: "General",
      fields: [
        field("year", "Year", "vehicleInfo.manufacturingYear"),
        field("condition", "Condition", "condition"),
        field("equipmentType", "Equipment Type", [
          "vehicleInfo.equipmentType",
          "vehicleInfo.bodyType",
          "specs.sampleEquipment",
        ]),
        field("operatingHours", "Operating Hours", ["vehicleInfo.operatingHours", "specs.operatingHours"]),
        field("weight", "Weight", ["specs.operatingWeight", "specs.weight"]),
      ],
    },
    {
      key: "enginePerformance",
      title: "Engine & Performance",
      fields: [
        field("engineCapacity", "Engine Capacity (cc)", ["specs.engineCapacity", "vehicleInfo.engineCapacity"]),
        field("enginePower", "Engine Power", ["specs.enginePowerHp", "specs.enginePower", "specs.horsepower"]),
        field("fuelType", "Fuel Type", ["specs.fuelType", "vehicleInfo.fuelType"]),
        field("driveType", "Drive Type", ["specs.driveType", "specs.driveConfiguration"]),
        field("bucketCapacity", "Bucket Capacity", "specs.bucketCapacity"),
        field("liftCapacity", "Lift Capacity", "specs.liftCapacity"),
      ],
    },
    {
      key: "dimensionsReach",
      title: "Dimensions & Reach",
      fields: [
        field("boomLength", "Boom Length", "specs.boomLength"),
        field("maxDiggingDepth", "Max Digging Depth", "specs.maxDiggingDepth"),
        field("maxReach", "Max Reach", "specs.maxReach"),
        field("maxLiftingHeight", "Max Lifting Height", "specs.maxLiftingHeight"),
      ],
    },
    ...COMMON_COMPARE_SECTIONS,
  ],
  MOTORBIKE: [
    {
      key: "general",
      title: "General",
      fields: [
        field("year", "Year", "vehicleInfo.manufacturingYear"),
        field("condition", "Condition", "condition"),
        field("bikeCategory", "Motorcycle Category", [
          "vehicleInfo.bikeCategory",
          "vehicleInfo.bikeType",
          "vehicleInfo.bodyType",
          "specs.vehicleClass",
        ]),
        field("color", "Color", "vehicleInfo.exteriorColor"),
        field("mileage", "Mileage", "vehicleInfo.mileage"),
      ],
    },
    {
      key: "enginePerformance",
      title: "Engine & Performance",
      fields: [
        field("engineCapacity", "Engine Capacity (cc)", ["vehicleInfo.engineCapacity", "specs.engineCapacity"]),
        field("engineType", "Engine Type", "specs.engineType"),
        field("horsepower", "Horsepower", ["specs.horsepower", "specs.enginePowerHp"]),
        field("torque", "Torque", "specs.torque"),
        field("topSpeed", "Top Speed", "specs.topSpeed"),
      ],
    },
    {
      key: "transmissionFuel",
      title: "Transmission & Fuel",
      fields: [
        field("transmission", "Transmission", ["vehicleInfo.transmission", "specs.transmission"]),
        field("fuelType", "Fuel Type", ["vehicleInfo.fuelType", "specs.fuelType"]),
        field("fuelTank", "Fuel Tank", "specs.fuelTankCapacity"),
        field("coolingSystem", "Cooling System", "specs.coolingSystem"),
      ],
    },
    {
      key: "dimensionsWeight",
      title: "Dimensions & Weight",
      fields: [
        field("seatHeight", "Seat Height", "specs.seatHeight"),
        field("weight", "Weight", "specs.weight"),
      ],
    },
    ...COMMON_COMPARE_SECTIONS,
  ],
  BUGGY: [
    {
      key: "general",
      title: "General",
      fields: [
        field("year", "Year", "vehicleInfo.manufacturingYear"),
        field("condition", "Condition", "condition"),
        field("vehicleType", "Vehicle Type", "vehicleInfo.bodyType"),
        field("mileage", "Odometer", "vehicleInfo.mileage"),
        field("mileageMetric", "Mileage Metric", "vehicleInfo.mileageMetric"),
        field("color", "Color", "vehicleInfo.exteriorColor"),
        field("interiorColor", "Interior Color", "vehicleInfo.interiorColor"),
      ],
    },
    {
      key: "enginePerformance",
      title: "Engine & Performance",
      fields: [
        field("engineCapacity", "Engine Capacity (cc)", ["specs.engineCapacity", "vehicleInfo.engineCapacity"]),
        field("engineType", "Engine Type", "specs.engineType"),
        field("horsepower", "Horsepower", ["specs.horsepower", "specs.enginePowerHp"]),
        field("topSpeed", "Top Speed", "specs.topSpeed"),
        field("driveType", "Drive Type", "specs.driveType"),
        field("fuelType", "Fuel Type", ["specs.fuelType", "vehicleInfo.fuelType"]),
        field("transmission", "Transmission", ["specs.transmission", "vehicleInfo.transmission"]),
      ],
    },
    {
      key: "dimensionsCapacity",
      title: "Dimensions & Capacity",
      fields: [
        field("seatingCapacity", "Seating Capacity", "specs.seatingCapacity"),
        field("fuelTankCapacity", "Fuel Tank", "specs.fuelTankCapacity"),
        field("groundClearance", "Ground Clearance", "specs.groundClearance"),
        field("weight", "Weight", "specs.weight"),
      ],
    },
    ...COMMON_COMPARE_SECTIONS,
  ],
  CARAVAN: [
    {
      key: "general",
      title: "General",
      fields: [
        field("year", "Year", "vehicleInfo.manufacturingYear"),
        field("condition", "Condition", "condition"),
        field("caravanType", "Caravan Type", ["vehicleInfo.caravanTypeOther", "vehicleInfo.bodyType"]),
        field("mileage", "Mileage", "vehicleInfo.mileage"),
        field("mileageNotApplicable", "Mileage N/A", "vehicleInfo.mileageNotApplicable"),
        field("exteriorColor", "Exterior Colour", "vehicleInfo.exteriorColor"),
        field("interiorColor", "Interior Colour", "vehicleInfo.interiorColor"),
      ],
    },
    {
      key: "layoutCapacity",
      title: "Layout & Capacity",
      fields: [
        field("sleepingCapacity", "Sleeping Capacity", "specs.sleepingCapacity"),
        field("seatingCapacity", "Seating Capacity", "specs.seatingCapacity"),
        field("numberOfAxles", "Number of Axles", "specs.numberOfAxles"),
        field("slideOuts", "Slide-Outs", "specs.slideOuts"),
      ],
    },
    {
      key: "dimensionsTanks",
      title: "Dimensions & Tanks",
      fields: [
        field("length", "Length", "specs.length"),
        field("width", "Width", "specs.width"),
        field("height", "Height", "specs.height"),
        field("grossWeight", "Gross Weight", "specs.grossWeight"),
        field("freshWaterTank", "Fresh Water Tank", "specs.freshWaterTank"),
        field("greyWaterTank", "Grey Water Tank", "specs.greyWaterTank"),
        field("blackWaterTank", "Black Water Tank", "specs.blackWaterTank"),
      ],
    },
    ...COMMON_COMPARE_SECTIONS,
  ],
  SPECIAL_NUMBER: [
    {
      key: "numberInformation",
      title: "Number Information",
      fields: [
        field("registrationCountry", "Registration Country", [
          "vehicleInfo.registrationCountry",
          "location.country",
        ]),
        field("plateNumber", "Plate Number", "vehicleInfo.plateNumber"),
        field("plateType", "Plate Type", "vehicleInfo.plateType"),
        field("plateCategory", "Plate Category", "vehicleInfo.plateCategory"),
        field("platePrefix", "Plate Prefix / Code", "vehicleInfo.platePrefix"),
        field("numberPattern", "Number Pattern", "vehicleInfo.numberPattern"),
        field("numberOfDigits", "Number of Digits", "vehicleInfo.numberOfDigits"),
        field("listingType", "Listing Type", "listingType"),
      ],
    },
  ],
};

const FEATURE_COMPARE_SECTIONS = [
  { key: "features", title: "Features", group: "features" },
  { key: "comfortFeatures", title: "Interior & Comfort", group: "comfort" },
  { key: "safetyFeatures", title: "Safety", group: "safety" },
  { key: "exteriorFeatures", title: "Exterior Features", group: "exterior" },
  { key: "performanceFeatures", title: "Performance Features", group: "performance" },
  { key: "interiorFeatures", title: "Interior Features", group: "interior" },
  { key: "kitchenFeatures", title: "Kitchen Features", group: "kitchen" },
  { key: "bathroomFeatures", title: "Bathroom Features", group: "bathroom" },
  { key: "plateBenefits", title: "Plate Benefits", group: "plateBenefits" },
  { key: "registrationFeatures", title: "Registration Features", group: "registrationFeatures" },
];

const getCategoryFormType = (category = {}) => {
  if (category.vehicleFormType) return category.vehicleFormType;

  const key = normalizeToken(category.name);
  if (key.includes("special-number") || key.includes("number")) return "SPECIAL_NUMBER";
  if (key.includes("caravan") || key.includes("carvaan")) return "CARAVAN";
  if (key.includes("buggy")) return "BUGGY";
  if (key.includes("commercial")) return "COMMERCIAL";
  if (key.includes("equipment")) return "HEAVY_EQUIPMENT";
  if (key.includes("motercycle") || key.includes("motorcycle")) return "MOTORBIKE";
  return "CAR";
};

const buildCompareSections = (listings, formType) => {
  const baseSections = COMPARE_SECTION_CONFIG[formType] || COMPARE_SECTION_CONFIG.CAR;
  const fieldSections = baseSections.map((section) => ({
    key: section.key,
    title: section.title,
    rows: section.fields.map((item) => {
      const values = listings.map((listing) =>
        normalizeComparableValue(getComparableValue(listing, item.paths)),
      );

      return {
        key: item.key,
        label: item.label,
        values,
        isDifferent: hasDifferentValues(values),
      };
    }),
  }));

  const featureSections = FEATURE_COMPARE_SECTIONS.map((section) => {
    const featureLabels = [
      ...new Set(
        listings.flatMap((listing) => listing.features?.[section.group] || []),
      ),
    ].sort((a, b) => String(a).localeCompare(String(b)));

    return {
      key: section.key,
      title: section.title,
      rows: featureLabels.map((label) => {
        const values = listings.map((listing) =>
          (listing.features?.[section.group] || []).includes(label) ? "Yes" : "No",
        );

        return {
          key: normalizeToken(label) || label,
          label,
          values,
          isDifferent: hasDifferentValues(values),
        };
      }),
    };
  }).filter((section) => section.rows.length);

  return [...fieldSections, ...featureSections];
};

const mapCompareVehicle = (listing) => {
  const summary = mapPublicListing(listing);
  const vehicleInfo = listing.vehicleInfo || {};
  const specs = listing.specs || {};
  const owner = listing.owner || {};
  const dealerProfile = owner.dealerProfile || {};
  const sellerDisplayName =
    summary.sellerType === "admin"
      ? "GulfInCart"
      : summary.sellerType === "dealer"
        ? dealerProfile.businessName ||
          vehicleInfo.companyName ||
          vehicleInfo.sellerName ||
          owner.fullName ||
          "Verified dealer"
        : vehicleInfo.sellerName || owner.fullName || "Private seller";

  return {
    ...summary,
    variant: vehicleInfo.variantTrim || "",
    priceLabel:
      listing.listingType === "RENT"
        ? formatRentalPriceLabel(listing.pricing, summary.currency)
        : summary.price == null
          ? null
          : `${summary.currency} ${summary.price}`,
    locationParts: {
      country: listing.location?.country || "",
      governorate: listing.location?.governorate || "",
      city: listing.location?.city || "",
    },
    seller: {
      id: owner._id ? String(owner._id) : null,
      name: sellerDisplayName,
      type: summary.sellerType,
      isVerified: summary.sellerType === "dealer",
    },
    quickSpecs: {
      year: vehicleInfo.manufacturingYear,
      mileage: vehicleInfo.mileage,
      fuelType: vehicleInfo.fuelType || specs.fuelType || "",
      transmission: vehicleInfo.transmission || specs.transmission || "",
      bodyType:
        vehicleInfo.bodyType ||
        vehicleInfo.vehicleType ||
        vehicleInfo.equipmentType ||
        vehicleInfo.bikeType ||
        vehicleInfo.bikeCategory ||
        specs.vehicleClass ||
        specs.sampleEquipment ||
        "",
    },
    media: {
      featuredImage: listing.media?.featuredImage || null,
      images: listing.media?.images || [],
      video: listing.media?.video || null,
    },
  };
};

const hasPromotionAddOn = (promotionType, planNameRegex) => ({
  $gt: [
    {
      $size: {
        $filter: {
          input: { $ifNull: ["$addOns", []] },
          as: "addOn",
          cond: {
            $or: [
              { $eq: ["$$addOn.promotionTypeSnapshot", promotionType] },
              {
                $regexMatch: {
                  input: { $ifNull: ["$$addOn.planNameSnapshot", ""] },
                  regex: planNameRegex,
                },
              },
            ],
          },
        },
      },
    },
    0,
  ],
});

const listingFeaturedExpression = hasPromotionAddOn(
  PROMOTION_TYPES.HOMEPAGE_FEATURED,
  homepageFeaturedAddOnRegex,
);
const listingBumpedExpression = {
  $or: [
    { $eq: ["$bumpToTop.isActive", true] },
    hasPromotionAddOn(PROMOTION_TYPES.BUMP_TO_TOP, bumpAddOnRegex),
  ],
};

/*
|--------------------------------------------------------------------------
| Public marketplace search
|--------------------------------------------------------------------------
*/
export const searchPublicListingsService = async (query, userId = null, language = "en") => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 12;
  const skip = (page - 1) * limit;
  const resolvedCategoryKey = resolveCategoryKey(query.category);
  const categoryIds = await getCategoryIdsForSearch(query);
  const searchText = getSearchText(query);

  const filter = getPublicVisibleListingMatch();
  const selectedCountryFilter = getSelectedCountryFilter(query);

  if (selectedCountryFilter) {
    Object.assign(filter, selectedCountryFilter);
  }

  if (categoryIds.length) {
    filter.category = { $in: categoryIds };
  } else if (resolvedCategoryKey) {
    filter.category = { $in: [] };
  }

  const brandValues = parseCsv(query.brand);
  const hasOtherBrandFilter = brandValues.some(isOtherFilterValue);
  const brandIds = brandValues
    .filter((item) => !isOtherFilterValue(item) && mongoose.Types.ObjectId.isValid(item))
    .map((item) => new mongoose.Types.ObjectId(item));
  const brandNameValues = [
    ...brandValues.filter((item) => !isOtherFilterValue(item) && !mongoose.Types.ObjectId.isValid(item)),
    query.brandName,
  ].filter(Boolean);

  if (brandNameValues.length) {
    const brandNameFilters = brandNameValues.map(createLooseRegex);
    const matchedBrands = await Brand.find({
      isDeleted: false,
      status: "ACTIVE",
      ...(categoryIds.length ? { category: { $in: categoryIds } } : {}),
      $or: brandNameFilters.map((regex) => ({ name: regex })),
    }).select("_id");

    brandIds.push(...matchedBrands.map((item) => item._id));
  }

  if (brandIds.length || hasOtherBrandFilter) {
    const brandOr = [];
    if (brandIds.length) {
      brandOr.push({ "vehicleInfo.brand": { $in: brandIds } });
    }
    if (hasOtherBrandFilter) {
      brandOr.push({ "vehicleInfo.brandOther": { $nin: [null, ""] } });
    }
    filter.$and = [...(filter.$and || []), { $or: brandOr }];
  }

  const modelValues = parseCsv(query.model);
  const hasOtherModelFilter = modelValues.some(isOtherFilterValue);
  const modelIds = modelValues
    .filter((item) => !isOtherFilterValue(item) && mongoose.Types.ObjectId.isValid(item))
    .map((item) => new mongoose.Types.ObjectId(item));
  const modelNameValues = [
    ...modelValues.filter((item) => !isOtherFilterValue(item) && !mongoose.Types.ObjectId.isValid(item)),
    query.modelName,
  ].filter(Boolean);

  if (modelNameValues.length) {
    const modelNameFilters = modelNameValues.map(createLooseRegex);
    const matchedModels = await CatalogModel.find({
      isDeleted: false,
      status: "ACTIVE",
      ...(categoryIds.length ? { category: { $in: categoryIds } } : {}),
      $or: modelNameFilters.map((regex) => ({ name: regex })),
    }).select("_id");

    modelIds.push(...matchedModels.map((item) => item._id));
  }

  if (modelIds.length || hasOtherModelFilter) {
    const modelOr = [];
    if (modelIds.length) {
      modelOr.push({ "vehicleInfo.catalogModel": { $in: modelIds } });
    }
    if (hasOtherModelFilter) {
      modelOr.push({ "vehicleInfo.catalogModelOther": { $nin: [null, ""] } });
    }
    filter.$and = [...(filter.$and || []), { $or: modelOr }];
  }

  const variantValues = [
    ...parseCsv(query.variant),
    query.variantName,
  ].filter(Boolean);

  if (variantValues.length) {
    const hasOtherVariantFilter = variantValues.some(isOtherFilterValue);
    const variantRegexes = variantValues
      .filter((item) => !isOtherFilterValue(item))
      .flatMap(createNormalizedValueRegexes);
    const variantOr = [];

    if (variantRegexes.length) {
      variantOr.push({ "vehicleInfo.variantTrim": { $in: variantRegexes } });
    }
    if (hasOtherVariantFilter) {
      variantOr.push({ "vehicleInfo.variantIsOther": true });
    }

    if (variantOr.length) {
      filter.$and = [...(filter.$and || []), { $or: variantOr }];
    }
  }

  const typeValues = [
    ...parseCsv(query.type),
    ...parseCsv(query.equipmentType),
    ...parseCsv(query.bodyType),
  ];

  if (typeValues.length) {
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: typeValues.flatMap((value) => {
          return getTypeSearchRegexes(value).flatMap((regex) => [
            { "vehicleInfo.bodyType": regex },
            { "vehicleInfo.vehicleType": regex },
            { "vehicleInfo.equipmentType": regex },
            { "vehicleInfo.bikeCategory": regex },
            { "vehicleInfo.bikeType": regex },
            { "specs.vehicleClass": regex },
            { "specs.sampleEquipment": regex },
          ]);
        }),
      },
    ];
  }

  const { conditions, listingTypes } = mapListingTypeFilters(
    query.listingType,
    query.condition,
  );

  if (conditions.length) {
    filter.condition = { $in: conditions };
  }

  if (listingTypes.length) {
    filter.listingType = { $in: listingTypes };
  }

  const fuelValues = parseCsv(query.fuelType);
  if (fuelValues.length) {
    addMultiPathRegexFilter(filter, ["vehicleInfo.fuelType", "specs.fuelType"], fuelValues);
  }

  const transmissionValues = parseCsv(query.transmission);
  if (transmissionValues.length) {
    addMultiPathRegexFilter(
      filter,
      ["vehicleInfo.transmission", "specs.transmission"],
      transmissionValues,
    );
  }

  const colorValues = parseCsv(query.color);
  if (colorValues.length) {
    addMultiPathRegexFilter(
      filter,
      ["vehicleInfo.exteriorColor", "specs.exteriorColor"],
      colorValues,
    );
  }

  const locationValues = parseCsv(query.location);
  if (locationValues.length) {
    const locationRegexes = locationValues.map(createLooseRegex);
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { "location.country": { $in: locationRegexes } },
          { "location.governorate": { $in: locationRegexes } },
          { "location.city": { $in: locationRegexes } },
        ],
      },
    ];
  }

  const driveValues = [
    ...parseCsv(query.driveType),
    ...parseCsv(query.driveConfiguration),
  ];
  if (driveValues.length) {
    addMultiPathRegexFilter(
      filter,
      ["specs.driveType", "specs.driveConfiguration", "vehicleInfo.driveType"],
      driveValues,
    );
  }

  const axleValues = [...parseCsv(query.axle), ...parseCsv(query.axleType)];
  if (axleValues.length) {
    const axleRegexes = axleValues.flatMap(createNormalizedValueRegexes);
    filter.$and = [
      ...(filter.$and || []),
      {
        $or: [
          { "specs.driveConfiguration": { $in: axleRegexes } },
          { "specs.driveType": { $in: axleRegexes } },
          { "vehicleInfo.driveType": { $in: axleRegexes } },
          { "specs.vehicleClass": { $in: axleRegexes } },
          { "specs.axleType": { $in: axleRegexes } },
          { "specs.numberOfAxles": { $in: axleRegexes } },
        ],
      },
    ];
  }

  addSeatCapacityFilter(filter, [
    ...parseCsv(query.seats),
    ...parseCsv(query.seatingCapacity),
  ]);

  const sleepingValues = parseCsv(query.sleepingCapacity)
    .map((item) => String(item).match(/\d\+?/)?.[0])
    .filter(Boolean);

  if (sleepingValues.length) {
    filter["specs.sleepingCapacity"] = {
      $in: sleepingValues.map(createLooseRegex),
    };
  }

  const plateTypeValues = parseCsv(query.plateType);
  if (plateTypeValues.length) {
    filter["vehicleInfo.plateType"] = {
      $in: plateTypeValues.map(createLooseRegex),
    };
  }

  const plateCategoryValues = parseCsv(query.plateCategory);
  if (plateCategoryValues.length) {
    filter["vehicleInfo.plateCategory"] = {
      $in: plateCategoryValues.map(createLooseRegex),
    };
  }

  const numberLengthValues = parseCsv(query.numberLength)
    .map((item) => String(item).match(/\d+/)?.[0])
    .filter(Boolean);

  if (numberLengthValues.length) {
    filter["vehicleInfo.numberOfDigits"] = {
      $in: numberLengthValues.map(createLooseRegex),
    };
  }

  const numberPatternValues = parseCsv(query.numberPattern);
  if (numberPatternValues.length) {
    filter["vehicleInfo.numberPattern"] = {
      $in: numberPatternValues.map(createLooseRegex),
    };
  }

  const featureValues = parseCsv(query.features);
  if (featureValues.length) {
    filter.$and = [
      ...(filter.$and || []),
      ...featureValues.map((value) => {
        const regexes = getFeatureValueRegexes(value);

        return {
          $or: [
            { "features.comfort": { $in: regexes } },
            { "features.safety": { $in: regexes } },
            { "features.exterior": { $in: regexes } },
            { "features.performance": { $in: regexes } },
            { "features.interior": { $in: regexes } },
            { "features.kitchen": { $in: regexes } },
            { "features.bathroom": { $in: regexes } },
            { "features.features": { $in: regexes } },
            { "features.plateBenefits": { $in: regexes } },
            { "features.registrationFeatures": { $in: regexes } },
          ],
        };
      }),
    ];
  }

  addRangeFilter(filter, "pricing.price", query.minPrice, query.maxPrice);
  addRangeFilter(filter, "vehicleInfo.manufacturingYear", query.minYear, query.maxYear);
  addRangeFilter(filter, "vehicleInfo.mileage", query.minMileage, query.maxMileage);
  addNumericExpressionRange(
    filter,
    getPowerFilterFields(resolvedCategoryKey),
    query.minHp,
    query.maxHp,
  );
  addNumericExpressionRange(
    filter,
    ["vehicleInfo.operatingHours", "specs.operatingHours"],
    query.minHours,
    query.maxHours,
  );
  addNumericExpressionRange(
    filter,
    getWeightFilterFields(resolvedCategoryKey),
    query.minGvw,
    query.maxGvw,
  );
  addNumericExpressionRange(
    filter,
    ["vehicleInfo.engineCapacity", "specs.engineCapacity"],
    query.minEngine,
    query.maxEngine,
  );

  const isFeaturedFilterRequested = String(query.featured || "").toLowerCase() === "true";
  const sort = isFeaturedFilterRequested
    ? { isBumpedToTop: -1, isFeatured: -1, publishedAt: -1, createdAt: -1, _id: -1 }
    : getSortForSearch(query.sort);
  const sortUsesBumpFlag = Object.hasOwn(sort, "isBumpedToTop");
  const sellerValues = parseCsv(query.sellerType).map(normalizeToken);
  const postLookupMatches = [];
  const needsOwnerLookup = Boolean(searchText || sellerValues.includes("owner"));

  if (sellerValues.length) {
    const sellerOr = [];

    if (sellerValues.includes("dealer")) {
      sellerOr.push({ listingSource: LISTING_SOURCES.DEALER_BUSINESS });
      sellerOr.push({ createdByAdmin: true });
    }

    if (sellerValues.includes("owner")) {
      sellerOr.push({
        createdByAdmin: { $ne: true },
        listingSource: { $ne: LISTING_SOURCES.DEALER_BUSINESS },
        "owner._id": { $exists: true, $ne: null },
      });
    }

    if (sellerOr.length) {
      const sellerMatch = { $or: sellerOr };
      if (sellerValues.includes("owner")) {
        postLookupMatches.push(sellerMatch);
      } else {
        (filter.$and ??= []).push(sellerMatch);
      }
    }
  }

  if (searchText) {
    const searchableFields = [
      "vehicleInfo.title",
      "vehicleInfo.variantTrim",
      "vehicleInfo.vinNumber",
      "vehicleInfo.bodyType",
      "vehicleInfo.vehicleType",
      "vehicleInfo.equipmentType",
      "vehicleInfo.bikeCategory",
      "vehicleInfo.bikeType",
      "vehicleInfo.fuelType",
      "vehicleInfo.transmission",
      "vehicleInfo.sellerName",
      "vehicleInfo.companyName",
      "condition",
      "listingType",
      "specs.vehicleClass",
      "specs.sampleEquipment",
      "location.country",
      "location.governorate",
      "location.city",
      "category.name",
      "vehicleInfo.brand.name",
      "vehicleInfo.brandOther",
      "vehicleInfo.catalogModel.name",
      "vehicleInfo.catalogModelOther",
      "owner.fullName",
      "owner.dealerProfile.businessName",
      "listingId",
    ];

    postLookupMatches.push({
      $and: createSearchTokenRegexes(searchText).map((searchRegex) => ({
        $or: searchableFields.map((field) => ({ [field]: searchRegex })),
      })),
    });
  }

  const catalogLookupStages = [
    {
      $lookup: {
        from: "categories",
        let: { categoryId: "$category" },
        as: "categoryDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$categoryId"] } } },
          { $project: { name: 1, parentCategory: 1, categoryImage: 1, vehicleFormType: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "brands",
        let: { brandId: "$vehicleInfo.brand" },
        as: "brandDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$brandId"] } } },
          { $project: { name: 1, brandLogo: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "catalogmodels",
        let: { modelId: "$vehicleInfo.catalogModel" },
        as: "modelDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$modelId"] } } },
          { $project: { name: 1 } },
        ],
      },
    },
    { $unwind: { path: "$categoryDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$brandDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$modelDetails", preserveNullAndEmptyArrays: true } },
    {
      $set: {
        category: "$categoryDetails",
        "vehicleInfo.brand": "$brandDetails",
        "vehicleInfo.catalogModel": "$modelDetails",
      },
    },
  ];
  const ownerLookupStages = [
    {
      $lookup: {
        from: "users",
        let: { ownerId: "$owner" },
        as: "ownerDetails",
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$_id", "$$ownerId"] },
              isActive: true,
            },
          },
          { $project: { fullName: 1, accountType: 1, dealerProfile: 1 } },
        ],
      },
    },
    { $unwind: { path: "$ownerDetails", preserveNullAndEmptyArrays: true } },
    { $set: { owner: "$ownerDetails" } },
  ];

  // Join only the fields needed for matching before pagination. Sort and
  // card-only calculations belong in the result branch, outside the count.
  const basePipeline = [
  { $match: filter },
  ...(isFeaturedFilterRequested ? [
    { $set: { isFeatured: listingFeaturedExpression } },
    { $match: { isFeatured: true } },
  ] : []),
  ...(searchText ? catalogLookupStages : []),
  ...(needsOwnerLookup ? ownerLookupStages : []),
  ...(postLookupMatches.length ? [{ $match: { $and: postLookupMatches } }] : []),
];

const itemStages = [
  ...(sortUsesBumpFlag ? [{ $set: { isBumpedToTop: listingBumpedExpression } }] : []),
  { $sort: sort },
  { $skip: skip },
  { $limit: limit },
  ...(isFeaturedFilterRequested ? [] : [{ $set: { isFeatured: listingFeaturedExpression } }]),
  ...(sortUsesBumpFlag ? [] : [{ $set: { isBumpedToTop: listingBumpedExpression } }]),
  ...(searchText ? [] : catalogLookupStages),
  ...(needsOwnerLookup ? [] : ownerLookupStages),
  getApprovedDealerLookupStage("$ownerDetails._id"),
  { $set: { owner: ownerWithApprovedDealerExpression } },
  ...getSavedLookupStages(userId),
  { $project: publicListingCardProject },
];

  const [items, countResult] = await Promise.all([
  VehicleListing.aggregate([...basePipeline, ...itemStages]),
  VehicleListing.aggregate([...basePipeline, { $count: "total" }]),
]);
const totalItems = countResult[0]?.total || 0;
  // const items = aggregateResult.items || [];
  // const totalItems = aggregateResult.metadata?.[0]?.total || 0;
  items.forEach(decoratePublicListingSeo);
  await translateDocuments({
    documents: items,
    model: VehicleListing,
    language,
    paths: PUBLIC_LISTING_CARD_TRANSLATION_PATHS,
  });

  return {
    items,
    filters: {
      categoryIds: categoryIds.map(String),
    },
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
      hasNextPage: page * limit < totalItems,
      hasPreviousPage: page > 1,
    },
  };
};

export const getPublicListingByIdService = async (listingId, viewContext = {}, language = "en") => {
  const userId = viewContext?.userId || null;
  const canViewContacts = viewContext.canViewContacts === true;
  const [listing] = await VehicleListing.aggregate([
    {
      $match: {
        _id: new mongoose.Types.ObjectId(listingId),
        ...getPublicVisibleListingMatch(),
      },
    },
    { $unset: ["savedDraftInputs", ...(!canViewContacts ? LISTING_CONTACT_FIELDS : [])] },
    {
      $lookup: {
        from: "categories",
        let: { categoryId: "$category" },
        as: "categoryDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$categoryId"] } } },
          { $project: { name: 1, parentCategory: 1, vehicleFormType: 1, categoryImage: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "brands",
        let: { brandId: "$vehicleInfo.brand" },
        as: "brandDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$brandId"] } } },
          { $project: { name: 1, brandLogo: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "catalogmodels",
        let: { modelId: "$vehicleInfo.catalogModel" },
        as: "modelDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$modelId"] } } },
          { $project: { name: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "users",
        let: { ownerId: "$owner" },
        as: "ownerDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$ownerId"] }, isActive: true } },
          {
            $project: {
              fullName: 1, accountType: 1,
              "dealerProfile.businessName": 1, "dealerProfile.legalName": 1, "dealerProfile.dealer": 1,
              ...(canViewContacts ? { email: 1, phone: 1 } : {}),
            },
          },
        ],
      },
    },
    { $unwind: { path: "$categoryDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$brandDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$modelDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$ownerDetails", preserveNullAndEmptyArrays: true } },
    getApprovedDealerLookupStage("$ownerDetails._id"),
    {
      $set: {
        category: "$categoryDetails",
        "vehicleInfo.brand": "$brandDetails",
        "vehicleInfo.catalogModel": "$modelDetails",
        owner: ownerWithApprovedDealerExpression,
      },
    },
    ...getSavedLookupStages(userId),
  ]);

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  const viewResult = await recordListingView(listing, viewContext);

  if (viewResult?.counted) {
    listing.viewCount = Number(listing.viewCount || 0) + 1;
  }

  sanitizeListingCopy(listing);
  decoratePublicListingSeo(listing);

  await translateDocument({
    document: listing,
    model: VehicleListing,
    language,
    paths: PUBLIC_LISTING_DETAIL_TRANSLATION_PATHS,
  });

  // The cache may contain the original, unredacted text from older requests.
  delete listing.translations;
  sanitizeListingCopy(listing);
  return canViewContacts ? listing : omitListingContactFields(listing);
};

function sanitizeListingCopy(listing) {
  for (const path of [
    ...PUBLIC_LISTING_DETAIL_TRANSLATION_PATHS,
    "vehicleInfo.sellerName", "vehicleInfo.brandOther", "vehicleInfo.catalogModelOther",
    "owner.fullName", "owner.dealerProfile.businessName", "owner.dealerProfile.legalName",
    "ownerDetails.fullName", "ownerDetails.dealerProfile.businessName", "ownerDetails.dealerProfile.legalName",
  ]) {
    const parts = path.split(".");
    const key = parts.pop();
    const section = parts.reduce((value, part) => value?.[part], listing);
    const plateNumber = path === "vehicleInfo.title" ? listing.vehicleInfo?.plateNumber : undefined;
    if (typeof section?.[key] === "string") section[key] = stripListingContactText(section[key], plateNumber);
  }
}

export const getPublicListingMapService = async (listingId) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    ...getPublicVisibleListingMatch(),
  }).select("location").lean();
  if (!listing) throw ApiError(404, "Listing not found");
  const location = listing.location;
  if (hasListingCoordinates(location)) {
    return { latitude: location.latitude, longitude: location.longitude };
  }
  const mapsLink = location?.mapsLink || location?.googleMapsUrl;
  return mapsLink
    ? resolveListingMapLink(mapsLink, location.country)
    : null;
};

export const createListingReportService = async (listingId, payload = {}, userId = null) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    ...getPublicVisibleListingMatch(),
  }).select("_id");

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  const report = await ListingReport.create({
    listing: listing._id,
    reporter: userId || null,
    reason: payload.reason,
    message: payload.message || "",
    contactEmail: payload.contactEmail || "",
  });

  return {
    id: String(report._id),
    status: report.status,
    createdAt: report.createdAt,
  };
};

export const comparePublicListingsService = async (vehicleIds, userId = null, language = "en") => {
  const objectIds = vehicleIds.map((id) => new mongoose.Types.ObjectId(id));
  const requestedOrder = vehicleIds.map(String);

  const listings = await VehicleListing.aggregate([
    {
      $match: {
        _id: { $in: objectIds },
        ...getPublicVisibleListingMatch(),
      },
    },
    {
      $lookup: {
        from: "categories",
        let: { categoryId: "$category" },
        as: "categoryDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$categoryId"] } } },
          { $project: { name: 1, parentCategory: 1, vehicleFormType: 1, categoryImage: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "brands",
        let: { brandId: "$vehicleInfo.brand" },
        as: "brandDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$brandId"] } } },
          { $project: { name: 1, brandLogo: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "catalogmodels",
        let: { modelId: "$vehicleInfo.catalogModel" },
        as: "modelDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$modelId"] } } },
          { $project: { name: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "users",
        let: { ownerId: "$owner" },
        as: "ownerDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$ownerId"] }, isActive: true } },
          { $project: { fullName: 1, email: 1, phone: 1, accountType: 1, dealerProfile: 1 } },
        ],
      },
    },
    { $unwind: { path: "$categoryDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$brandDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$modelDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$ownerDetails", preserveNullAndEmptyArrays: true } },
    getApprovedDealerLookupStage("$ownerDetails._id"),
    {
      $set: {
        category: "$categoryDetails",
        "vehicleInfo.brand": "$brandDetails",
        "vehicleInfo.catalogModel": "$modelDetails",
        owner: ownerWithApprovedDealerExpression,
      },
    },
    ...getSavedLookupStages(userId),
  ]);

  if (listings.length !== objectIds.length) {
    throw ApiError(404, "One or more selected vehicles were not found");
  }

  const orderedListings = [...listings].sort(
    (a, b) =>
      requestedOrder.indexOf(String(a._id)) - requestedOrder.indexOf(String(b._id)),
  );

  const [firstListing] = orderedListings;
  const categoryId = String(firstListing.category?._id || firstListing.category || "");
  const hasDifferentCategory = orderedListings.some(
    (listing) => String(listing.category?._id || listing.category || "") !== categoryId,
  );

  if (hasDifferentCategory) {
    throw ApiError(400, "Only vehicles from the same category can be compared");
  }

  const formType = getCategoryFormType(firstListing.category);
  await translateDocuments({
    documents: orderedListings,
    model: VehicleListing,
    language,
    paths: PUBLIC_LISTING_DETAIL_TRANSLATION_PATHS,
  });

  return {
    count: orderedListings.length,
    category: {
      id: categoryId,
      name: firstListing.category?.name || "",
      parentCategory: firstListing.category?.parentCategory || "",
      vehicleFormType: formType,
      image: firstListing.category?.categoryImage || null,
    },
    columns: orderedListings.map((listing) => String(listing._id)),
    vehicles: orderedListings.map((listing) => decoratePublicListingSeo(mapCompareVehicle(listing))),
    sections: buildCompareSections(orderedListings, formType),
    comparedAt: new Date().toISOString(),
  };
};

const getSellerSort = () => ({ isBumpedToTop: -1, publishedAt: -1, createdAt: -1 });

const getDealerPlanTier = (planName = "") => {
  const normalized = normalizeToken(planName);

  if (normalized.includes("premium")) return "premium";
  if (normalized.includes("prestige") || normalized.includes("intermediate")) return "prestige";
  if (normalized.includes("pro") || normalized.includes("starter")) return "pro";

  return "";
};

const getDealerBusinessFeatureEntitlements = (subscription) => {
  const businessFeatures = subscription?.plan?.businessFeatures || {};

  return {
    websiteLink: Boolean(businessFeatures.websiteLink),
    socialMediaLinks: Boolean(businessFeatures.socialMediaLinks),
  };
};

const DEALER_HOUR_DAY_ORDER = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

const mapDealerHours = (hours = {}) =>
  DEALER_HOUR_DAY_ORDER.map((day) => {
    const value = hours?.[day] || {};
    return {
      day,
      open: Boolean(value?.open),
      open24Hours: Boolean(value?.open24Hours),
      opens: value?.opens || "",
      closes: value?.closes || "",
    };
  });

const getDealerProfileViews = (dealer) => {
  const seed = createHash("sha256").update(String(dealer._id)).digest().readUInt32BE();
  return 100 + (seed % 101) + (dealer.profileVisitCount ?? 0);
};

export const recordPublicDealerProfileViewService = async (sellerId, viewContext) => {
  const ownerId = toObjectId(extractObjectIdFromSlug(sellerId));
  const dealerMatch = { user: ownerId, ...getPublishedDealerMatch() };
  const [owner, dealer] = ownerId
    ? await Promise.all([
        User.exists({ _id: ownerId, isActive: true }),
        Dealer.findOne(dealerMatch)
          .sort({ updatedAt: -1, createdAt: -1 })
          .select("_id profileVisitCount")
          .lean(),
      ])
    : [];

  if (!owner || !dealer) {
    throw ApiError(404, "Dealer profile not found");
  }

  const userId = toObjectId(viewContext.userId);
  const visitor = userId ? `user:${userId}` : getVisitorKey(viewContext);
  if (viewContext.accountType === "ADMIN" || sameObjectId(userId, ownerId) || !visitor) {
    return { totalViews: getDealerProfileViews(dealer) };
  }

  const key = createHash("sha256").update(visitor).digest("hex");
  const viewedAt = new Date();
  const cutoff = new Date(viewedAt.getTime() - VIEW_DEDUPE_WINDOW_MS);
  const profileMatch = { _id: dealer._id, ...dealerMatch };

  // The duplicate check and increment run in a single update, even for simultaneous visits.
  const updatedDealer = await Dealer.findOneAndUpdate(
    {
      ...profileMatch,
      recentProfileVisitors: { $not: { $elemMatch: { key, viewedAt: { $gte: cutoff } } } },
    },
    [
      {
        $set: {
          profileVisitCount: { $add: [{ $ifNull: ["$profileVisitCount", 0] }, 1] },
          recentProfileVisitors: {
            $concatArrays: [
              {
                $filter: {
                  input: { $ifNull: ["$recentProfileVisitors", []] },
                  as: "visitor",
                  cond: { $gte: ["$$visitor.viewedAt", cutoff] },
                },
              },
              [{ key, viewedAt }],
            ],
          },
        },
      },
    ],
    { returnDocument: "after", timestamps: false, updatePipeline: true },
  ).select("_id profileVisitCount").lean();

  const currentDealer = updatedDealer || await Dealer.findOne(profileMatch)
    .select("_id profileVisitCount")
    .lean();
  if (!currentDealer) {
    throw ApiError(404, "Dealer profile not found");
  }

  return { totalViews: getDealerProfileViews(currentDealer) };
};

export const getPublicSellerProfileService = async ({
  sellerId,
  query = {},
  userId = null,
  language = "en",
}) => {
  const isPlatformSeller = String(sellerId).toLowerCase() === "gulfincart";
  const normalizedSellerId = isPlatformSeller ? sellerId : extractObjectIdFromSlug(sellerId);
  let sellerObjectId =
    !isPlatformSeller && mongoose.Types.ObjectId.isValid(normalizedSellerId)
      ? new mongoose.Types.ObjectId(normalizedSellerId)
      : null;
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) ;
  const skip = (page - 1) * limit;

  let seller = isPlatformSeller
    ? {
        _id: "gulfincart",
        fullName: "GulfInCart",
        email: "",
        phone: "",
        countryCode: "",
        accountType: "ADMIN",
        dealerProfile: {
          businessName: "GulfInCart Premium",
        },
        profileImage: null,
        locationCity: "GCC",
        currentCity: "GCC",
        currentCountryIso: "",
        countryIso: "",
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
      }
    : await User.findOne({
        _id: sellerObjectId,
        isActive: true,
      })
        .select(
          "fullName email phone countryCode accountType dealerProfile profileImage locationCity currentCity currentCountryIso countryIso createdAt",
        )
        .lean();

  let publicDealer = null;

  if (!isPlatformSeller && !seller) {
    publicDealer = await Dealer.findOne({
      _id: sellerObjectId,
      ...getPublishedDealerMatch(),
    }).select("+profileVisitCount").lean();

    if (publicDealer?.user) {
      sellerObjectId = publicDealer.user;
      seller = await User.findOne({
        _id: sellerObjectId,
        isActive: true,
      })
        .select(
          "fullName email phone countryCode accountType dealerProfile profileImage locationCity currentCity currentCountryIso countryIso createdAt",
        )
        .lean();
    }
  }

  if (!seller) {
    throw ApiError(404, "Seller not found");
  }

  publicDealer = publicDealer || (!isPlatformSeller
    ? await Dealer.findOne({
        user: sellerObjectId,
        ...getPublishedDealerMatch(),
      })
        .sort({ updatedAt: -1, createdAt: -1 })
        .select("+profileVisitCount")
        .lean()
    : null);

  if (!isPlatformSeller && !publicDealer) {
    throw ApiError(404, "Dealer profile not found");
  }

  const baseMatch = {
    ...(isPlatformSeller ? { createdByAdmin: true } : { owner: sellerObjectId }),
    ...getPublicVisibleListingMatch(),
  };

  // Dealers selling in several countries (e.g. AutoMax UAE + KSA) show only the
  // visitor's country. If the dealer has nothing there, show everything, so
  // single-country dealers look exactly as before.
  const selectedCountry = isPlatformSeller ? "" : getSelectedCountryValue(query);
  const selectedCountryFilter = selectedCountry ? createCountryLocationFilter(selectedCountry) : null;
  const hasListingsInSelectedCountry = selectedCountryFilter
    ? Boolean(await VehicleListing.exists({ ...baseMatch, ...selectedCountryFilter }))
    : false;

  if (hasListingsInSelectedCountry) {
    Object.assign(baseMatch, selectedCountryFilter);
  }

  const match = { ...baseMatch };

  if (query.condition && query.condition !== "all") {
    match.condition = query.condition;
  }

  const searchText = String(query.q || "").trim();
  const parentCategory = query.categoryGroup === "vehicles" ? "VEHICLE" :
    query.categoryGroup === "equipment" ? "EQUIPMENT" : null;
  const categoryLookupStages = (categoryId, projection) => [
    {
      $lookup: {
        from: "categories",
        let: { categoryId },
        as: "categoryDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$categoryId"] } } },
          { $project: projection },
        ],
      },
    },
    { $unwind: { path: "$categoryDetails", preserveNullAndEmptyArrays: true } },
  ];
  const cardCategoryStages = categoryLookupStages("$category", {
    name: 1, parentCategory: 1, vehicleFormType: 1, categoryImage: 1,
  });

  const searchMatch = [];
  if (searchText) {
    const searchRegex = createLooseRegex(searchText);

    searchMatch.push({
      $match: { $or: [
        { "vehicleInfo.title": searchRegex },
        { listingId: searchRegex },
        { "vehicleInfo.variantTrim": searchRegex },
        { "vehicleInfo.sellerName": searchRegex },
        { "vehicleInfo.companyName": searchRegex },
        { "vehicleInfo.brand.name": searchRegex },
        { "vehicleInfo.catalogModel.name": searchRegex },
        { "location.country": searchRegex },
        { "location.governorate": searchRegex },
        { "location.city": searchRegex },
      ] },
    });
  }

  const sellerForListings = {
    ...seller,
    publicDealerId: publicDealer?._id ? String(publicDealer._id) : null,
  };

  const brandAndModelStages = [
    {
      $lookup: {
        from: "brands",
        let: { brandId: "$vehicleInfo.brand" },
        as: "brandDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$brandId"] } } },
          { $project: { name: 1, brandLogo: 1 } },
        ],
      },
    },
    {
      $lookup: {
        from: "catalogmodels",
        let: { modelId: "$vehicleInfo.catalogModel" },
        as: "modelDetails",
        pipeline: [
          { $match: { $expr: { $eq: ["$_id", "$$modelId"] } } },
          { $project: { name: 1 } },
        ],
      },
    },
    { $unwind: { path: "$brandDetails", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$modelDetails", preserveNullAndEmptyArrays: true } },
    {
      $set: {
        "vehicleInfo.brand": "$brandDetails",
        "vehicleInfo.catalogModel": "$modelDetails",
      },
    },
  ];

  const pipeline = [
    { $match: match },
    ...(parentCategory ? [
      ...cardCategoryStages,
      { $match: { "categoryDetails.parentCategory": parentCategory } },
    ] : []),
    ...(searchText ? brandAndModelStages : []),
    ...searchMatch,
    {
      $facet: {
        metadata: [{ $count: "total" }],
        items: [
          { $set: { isBumpedToTop: listingBumpedExpression } },
          { $sort: getSellerSort(query.sort) },
          { $skip: skip },
          { $limit: limit },
          ...(parentCategory ? [] : cardCategoryStages),
          ...(searchText ? [] : brandAndModelStages),
          {
            $set: {
              category: "$categoryDetails",
              owner: { $literal: sellerForListings },
              isFeatured: listingFeaturedExpression,
            },
          },
          ...getSavedLookupStages(userId),
          { $project: publicListingCardProject },
        ],
      },
    },
  ];

  const statsPipeline = [
    { $match: baseMatch },
    // Classify each category once while retaining totals for uncategorized listings.
    {
      $group: {
        _id: "$category",
        totalListings: { $sum: 1 },
        ...(isPlatformSeller ? { totalViews: { $sum: "$viewCount" } } : {}),
      },
    },
    ...categoryLookupStages("$_id", { parentCategory: 1 }),
    {
      $group: {
        _id: null,
        totalListings: { $sum: "$totalListings" },
        ...(isPlatformSeller ? { totalViews: { $sum: "$totalViews" } } : {}),
        vehicleListings: {
          $sum: { $cond: [{ $eq: ["$categoryDetails.parentCategory", "VEHICLE"] }, "$totalListings", 0] },
        },
        equipmentListings: {
          $sum: { $cond: [{ $eq: ["$categoryDetails.parentCategory", "EQUIPMENT"] }, "$totalListings", 0] },
        },
      },
    },
  ];

  const [aggregateResult, statsResult, activeDealerSubscription, selectedDealerPlan, rating] = await Promise.all([
    VehicleListing.aggregate(pipeline).then((result) => result[0] || {}),
    VehicleListing.aggregate(statsPipeline).then((result) => result[0] || {}),
    publicDealer
      ? DealerSubscription.findOne({ dealer: publicDealer._id, status: "ACTIVE" })
          .populate({ path: "plan", select: "businessFeatures themeColor" })
          .sort({ endDate: -1, createdAt: -1 })
          .lean()
      : null,
    publicDealer?.selectedPlan?.plan
      ? SubscriptionPlan.findById(publicDealer.selectedPlan.plan).select("businessFeatures themeColor").lean()
      : null,
    userId && publicDealer?._id ? DealerRating.exists({ dealer: publicDealer._id, user: userId }) : null,
  ]);

  const activePlanSnapshot = activeDealerSubscription?.planNameSnapshot || "";
  const selectedPlanSnapshot = publicDealer?.selectedPlan?.planNameSnapshot || "";
  const activePlanTier = getDealerPlanTier(activePlanSnapshot);
  const selectedPlanTier = getDealerPlanTier(selectedPlanSnapshot);
  const dealerPlanSnapshot = activePlanTier ? activePlanSnapshot : selectedPlanSnapshot || activePlanSnapshot;
  const dealerPlanTier = activePlanTier || selectedPlanTier;
  const dealerBusinessFeatures = getDealerBusinessFeatureEntitlements(activeDealerSubscription);
  dealerBusinessFeatures.websiteLink ||= Boolean(selectedDealerPlan?.businessFeatures?.websiteLink);
  dealerBusinessFeatures.socialMediaLinks ||= Boolean(selectedDealerPlan?.businessFeatures?.socialMediaLinks);
  const canShowWebsite = Boolean(publicDealer && dealerBusinessFeatures.websiteLink);
  const canShowSocialMedia = Boolean(publicDealer && dealerBusinessFeatures.socialMediaLinks);

  const items = aggregateResult.items || [];
  const totalItems = aggregateResult.metadata?.[0]?.total || 0;
  items.forEach(decoratePublicListingSeo);
  await translateDocuments({
    documents: items,
    model: VehicleListing,
    language,
    paths: PUBLIC_LISTING_CARD_TRANSLATION_PATHS,
  });
  const selectedOffice = findOfficeForCountry(publicDealer?.offices || [], selectedCountry);
  const dealerBusiness = {
    ...(publicDealer?.business || {}),
    ...(selectedOffice?.phone && { phone: selectedOffice.phone, phone2: "", phone3: "" }),
    ...(selectedOffice?.whatsapp && { whatsapp: selectedOffice.whatsapp }),
    ...(selectedOffice?.email && { email: selectedOffice.email }),
  };
  // The office in the visitor's country replaces the main address; its own map
  // link is used and the main address pin is dropped.
  const dealerLocation = selectedOffice
    ? {
        address: selectedOffice.address || "",
        city: selectedOffice.city || "",
        country: selectedOffice.country || "",
        mapsLink: selectedOffice.mapsLink || "",
        lat: null,
        lng: null,
      }
    : publicDealer?.location || {};
  const listingSellerName = items.find((item) => item?.dealer)?.dealer || "";
  const sellerName =
    dealerBusiness.name ||
    (publicDealer ? seller.dealerProfile?.businessName : "") ||
    (!publicDealer ? listingSellerName : "") ||
    seller.fullName ||
    "Verified seller";
  const sellerCity = selectedOffice
    ? dealerLocation.city
    : dealerLocation.city || seller.currentCity || seller.locationCity || "";
  const sellerCountry = selectedOffice
    ? dealerLocation.country
    : dealerLocation.country || seller.currentCountryIso || seller.countryIso || "";
  const sellerLocation = [
    dealerLocation.address,
    sellerCity,
    sellerCountry,
  ]
    .filter(Boolean)
    .join(", ");

  const responseSeller = decoratePublicSellerSeo({
      id: String(seller._id),
      isPlatform: isPlatformSeller,
      name: sellerName,
      fullName: seller.fullName,
      businessCategory: publicDealer ? dealerBusiness.category || "" : "",
      companyName: publicDealer ? dealerBusiness.name || seller.dealerProfile?.businessName || "" : "",
      accountType: seller.accountType,
      profileImage: publicDealer?.branding?.logoUrl
        ? { url: publicDealer.branding.logoUrl }
        : seller.profileImage || null,
      coverImage: publicDealer?.branding?.coverBannerUrl || "",
      showroomGallery: publicDealer?.branding?.showroomGallery || [],
      showroomTourVideo: publicDealer?.branding?.showroomTourVideo || null,
      phone: dealerBusiness.phone || seller.phone || "",
      phone2: dealerBusiness.phone2 || "",
      phone3: dealerBusiness.phone3 || "",
      whatsapp: dealerBusiness.whatsapp || "",
      email: dealerBusiness.email || seller.email || "",
      countryCode: seller.countryCode || "",
      location: sellerLocation || [sellerCity, sellerCountry].filter(Boolean).join(", "),
      address: dealerLocation.address || "",
      city: sellerCity,
      countryIso: sellerCountry,
      memberSince: seller.createdAt,
      establishedYear: publicDealer?.business?.establishedYear || null,
      about:
        isPlatformSeller
          ? "GulfInCart Premium is the official marketplace profile for vehicles and equipment posted directly by GulfInCart."
          : publicDealer
          ? dealerBusiness.description || `${sellerName} offers verified vehicle listings on GulfInCart.`
          : `${sellerName} is a private seller on GulfInCart with active marketplace listings.`,
      website: canShowWebsite ? dealerBusiness.website || "" : "",
      instagram: canShowSocialMedia ? dealerBusiness.instagram || "" : "",
      twitter: canShowSocialMedia ? dealerBusiness.twitter || "" : "",
      facebook: canShowSocialMedia ? dealerBusiness.facebook || "" : "",
      mapsLink: dealerLocation.mapsLink || "",
      coordinates: {
        lat: dealerLocation.lat,
        lng: dealerLocation.lng,
      },
      hours: mapDealerHours(publicDealer?.hours),
      rating: {
        average: Number(publicDealer?.rating?.average || 0),
        count: Number(publicDealer?.rating?.count || 0),
      },
      hasRated: Boolean(rating),
      isDealer: Boolean(publicDealer && dealerPlanTier),
      dealerStatus: publicDealer?.status || "",
      dealerPlan: dealerPlanTier
        ? {
            name: dealerPlanSnapshot,
            tier: dealerPlanTier,
            themeColor: activeDealerSubscription?.plan?.themeColor || publicDealer?.selectedPlan?.themeColor || selectedDealerPlan?.themeColor || "",
            businessFeatures: dealerBusinessFeatures,
            startDate: activeDealerSubscription?.startDate || publicDealer?.submittedAt || publicDealer?.createdAt,
            endDate: activeDealerSubscription?.endDate || null,
          }
        : null,
    });

  if (selectedOffice) {
    // Keep one stable profile URL; the office shown must not change the slug.
    const { slug, canonicalPath } = decoratePublicSellerSeo({
      id: String(seller._id),
      name: sellerName,
      countryIso:
        publicDealer?.location?.country || seller.currentCountryIso || seller.countryIso || "",
    });
    responseSeller.slug = slug;
    responseSeller.canonicalPath = canonicalPath;
  }

  const response = {
    seller: responseSeller,
    selectedCountry: hasListingsInSelectedCountry ? selectedCountry : "",
    stats: {
      totalListings: statsResult.totalListings || 0,
      totalViews: publicDealer ? getDealerProfileViews(publicDealer) : statsResult.totalViews || 0,
      vehicleListings: statsResult.vehicleListings || 0,
      equipmentListings: statsResult.equipmentListings || 0,
    },
    items,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
      hasNextPage: page * limit < totalItems,
      hasPreviousPage: page > 1,
    },
    filters: {
      categoryGroup: query.categoryGroup,
      condition: query.condition,
      sort: query.sort,
      q: query.q || "",
    },
  };

  return response;
};

export const ratePublicDealerService = async ({ sellerId, userId, rating }) => {
  const normalizedSellerId = extractObjectIdFromSlug(sellerId);
  const sellerObjectId = mongoose.Types.ObjectId.isValid(normalizedSellerId)
    ? new mongoose.Types.ObjectId(normalizedSellerId)
    : null;

  if (!sellerObjectId) {
    throw ApiError(400, "Dealer id is invalid");
  }

  const dealer = await Dealer.findOne({
    $or: [{ _id: sellerObjectId }, { user: sellerObjectId }],
    status: "APPROVED",
    isPublished: true,
    isDeleted: { $ne: true },
  }).select("_id user rating");

  if (!dealer) {
    throw ApiError(404, "Dealer profile not found");
  }

  if (String(dealer.user) === String(userId)) {
    throw ApiError(400, "You cannot rate your own dealer profile");
  }

  try {
    await DealerRating.create({
      dealer: dealer._id,
      user: userId,
      rating: Number(rating),
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw ApiError(409, "You have already rated this dealer");
    }

    throw error;
  }

  const [stats = {}] = await DealerRating.aggregate([
    { $match: { dealer: dealer._id } },
    {
      $group: {
        _id: "$dealer",
        average: { $avg: "$rating" },
        count: { $sum: 1 },
      },
    },
  ]);

  dealer.rating = {
    average: Number((stats.average || 0).toFixed(1)),
    count: stats.count || 0,
  };
  await dealer.save();

  return {
    rating: dealer.rating,
    hasRated: true,
  };
};

const generateListingId = () => {
  const year = new Date().getFullYear();
  const randomPart = Math.floor(10000 + Math.random() * 90000);
  return `VL-${year}-${randomPart}`;
};

const findOwnedDraftOrFail = async (listingId, userId) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    owner: userId,
    isDeleted: false,
  });

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  return listing;
};

/*
|--------------------------------------------------------------------------
| Create a fresh draft (called once, before Step 1)
|--------------------------------------------------------------------------
*/
export const createDraftListingService = async (userId) => {
  let listingId = generateListingId();

  // Practically never collides, but guard anyway since it's user-facing/unique.
  let attempts = 0;
  while (await VehicleListing.exists({ listingId }) && attempts < 5) {
    listingId = generateListingId();
    attempts += 1;
  }

  const listing = await VehicleListing.create({
    owner: userId,
    listingId,
    status: "DRAFT",
    currentStep: 1,
    listingSource: LISTING_SOURCES.USER_INDIVIDUAL,
  });

  return listing;
};

/*
|--------------------------------------------------------------------------
| Get a single listing (must belong to the requesting user)
|--------------------------------------------------------------------------
*/
export const getListingByIdService = async (listingId, userId) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    owner: userId,
    isDeleted: false,
  })
    .select("+savedDraftInputs")
    .populate("category", "name parentCategory categoryImage vehicleFormType")
    .populate("vehicleInfo.brand", "name brandLogo")
    .populate("vehicleInfo.catalogModel", "name");

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  return listing;
};

export const saveDealerDraftInputsService = async (listingId, userId, inputs) => {
  const listing = await VehicleListing.findOneAndUpdate({
    _id: listingId, owner: userId, status: "DRAFT", isDeleted: false,
    listingSource: LISTING_SOURCES.DEALER_BUSINESS,
  }, { $set: { savedDraftInputs: inputs } }, { returnDocument: "after", runValidators: true }).select("_id status");
  if (!listing) throw ApiError(404, "Dealer draft listing not found");
  return { _id: listing._id, status: listing.status };
};

/*
|--------------------------------------------------------------------------
| Public single-listing fetch (buyer-facing, no auth) — increments viewCount
| and logs a ViewLog row so the dealer dashboard chart has real data.
|--------------------------------------------------------------------------
*/
const recordListingView = async (listing, viewContext = {}) => {
  if (!listing?._id || viewContext.accountType === "ADMIN") {
    return { counted: false, reason: "not_countable_actor" };
  }

  const listingObjectId = toObjectId(listing._id);
  const userObjectId = toObjectId(viewContext.userId);
  const ownerObjectId = toObjectId(listing.owner?._id || listing.owner);

  if (userObjectId && ownerObjectId && sameObjectId(userObjectId, ownerObjectId)) {
    return { counted: false, reason: "owner_view" };
  }

  const visitorKey = getVisitorKey(viewContext);

  if (!userObjectId && !visitorKey) {
    return { counted: false, reason: "missing_viewer" };
  }

  const oneHourAgo = new Date(Date.now() - VIEW_DEDUPE_WINDOW_MS);
  const duplicateMatch = {
    listingId: listingObjectId,
    counted: { $ne: false },
    viewedAt: { $gte: oneHourAgo },
  };

  if (userObjectId) {
    duplicateMatch.userId = userObjectId;
  } else {
    duplicateMatch.visitorKey = visitorKey;
  }

  const recentDuplicate = await ViewLog.exists(duplicateMatch);

  if (recentDuplicate) {
    return { counted: false, reason: "deduped" };
  }

  const dealer = ownerObjectId
    ? await Dealer.findOne({ user: ownerObjectId, isDeleted: { $ne: true } }).select("_id")
    : null;

  await Promise.all([
    VehicleListing.updateOne(
      { _id: listingObjectId },
      { $inc: { viewCount: 1 } }
    ),
    ViewLog.create({
      listingId: listingObjectId,
      dealerId: dealer?._id || null,
      userId: userObjectId,
      visitorKey,
      counted: true,
      viewedAt: new Date(),
    }),
  ]);

  return { counted: true };
};

export const getRecentViewedListingsService = async (userId, query = {}, language = "en") => {
  const limit = Number(query.limit) || 4;
  const countryFilter = getSelectedCountryFilter(query);
  const userObjectId = toObjectId(userId);

  if (!userObjectId) {
    throw ApiError(401, "User authentication is required");
  }

  const items = await ViewLog.aggregate([
    {
      $match: {
        userId: userObjectId,
        counted: { $ne: false },
      },
    },
    { $sort: { viewedAt: -1 } },
    {
      $group: {
        _id: "$listingId",
        viewedAt: { $first: "$viewedAt" },
      },
    },
    { $sort: { viewedAt: -1 } },
    ...(countryFilter ? [] : [{ $limit: limit }]),
    {
      $lookup: {
        from: "vehiclelistings",
        localField: "_id",
        foreignField: "_id",
        as: "listing",
        pipeline: [{ $match: { ...getPublicVisibleListingMatch(), ...countryFilter } }],
      },
    },
    { $unwind: "$listing" },
    ...(countryFilter ? [{ $limit: limit }] : []),
    {
      $lookup: {
        from: "categories",
        localField: "listing.category",
        foreignField: "_id",
        as: "category",
      },
    },
    {
      $lookup: {
        from: "brands",
        localField: "listing.vehicleInfo.brand",
        foreignField: "_id",
        as: "brand",
      },
    },
    {
      $lookup: {
        from: "catalogmodels",
        localField: "listing.vehicleInfo.catalogModel",
        foreignField: "_id",
        as: "model",
      },
    },
    {
      $lookup: {
        from: "users",
        localField: "listing.owner",
        foreignField: "_id",
        as: "owner",
      },
    },
    getApprovedDealerLookupStage("$listing.owner"),
    {
      $project: {
        _id: 0,
        id: { $toString: "$listing._id" },
        translations: "$listing.translations",
        listingId: "$listing.listingId",
        title: {
          $ifNull: [
            "$listing.vehicleInfo.title",
            {
              $trim: {
                input: {
                  $concat: [
                    { $ifNull: [{ $first: "$brand.name" }, ""] },
                    " ",
                    { $ifNull: [{ $first: "$model.name" }, ""] },
                  ],
                },
              },
            },
          ],
        },
        category: {
          _id: { $first: "$category._id" },
          name: { $first: "$category.name" },
          parentCategory: { $first: "$category.parentCategory" },
        },
        brand: { $first: "$brand.name" },
        model: { $first: "$model.name" },
        type: {
          $ifNull: ["$listing.vehicleInfo.bodyType", "$listing.specs.vehicleClass"],
        },
        year: "$listing.vehicleInfo.manufacturingYear",
        mileage: "$listing.vehicleInfo.mileage",
        fuelType: "$listing.vehicleInfo.fuelType",
        transmission: "$listing.vehicleInfo.transmission",
        price: "$listing.pricing.price",
        rentalPrices: "$listing.pricing.rentalPrices",
        isNegotiable: "$listing.pricing.isNegotiable",
        image: {
          $ifNull: [
            "$listing.media.featuredImage.url",
            { $first: "$listing.media.images.url" },
          ],
        },
        imageVariants: {
          $cond: [
            { $ne: [{ $ifNull: ["$listing.media.featuredImage.url", null] }, null] },
            { $ifNull: ["$listing.media.featuredImage.variants", []] },
            { $first: "$listing.media.images.variants" },
          ],
        },
        location: {
          $trim: {
            input: {
              $concat: [
                { $ifNull: ["$listing.location.city", ""] },
                {
                  $cond: [
                    { $and: ["$listing.location.city", "$listing.location.country"] },
                    ", ",
                    "",
                  ],
                },
                { $ifNull: ["$listing.location.country", ""] },
              ],
            },
          },
        },
        sellerId: {
          $cond: [
            isDirectAdminListingExpression({
              createdByAdminPath: "$listing.createdByAdmin",
              filledByAdminPath: "$listing.filledByAdmin.isFilled",
            }),
            "gulfincart",
            { $toString: "$listing.owner" },
          ],
        },
        sellerType: {
          $cond: [
            isDirectAdminListingExpression({
              createdByAdminPath: "$listing.createdByAdmin",
              filledByAdminPath: "$listing.filledByAdmin.isFilled",
            }),
            "admin",
            {
              $cond: [
                isDealerBusinessListingExpression("$listing.listingSource"),
                "dealer",
                "owner",
              ],
            },
          ],
        },
        dealer: recentViewedSellerNameExpression,
        views: { $ifNull: ["$listing.viewCount", 0] },
        viewCount: { $ifNull: ["$listing.viewCount", 0] },
        publishedAt: { $ifNull: ["$listing.publishedAt", "$listing.createdAt"] },
        viewedAt: "$viewedAt",
      },
    },
  ]);

  await translateDocuments({
    documents: items,
    model: VehicleListing,
    language,
    paths: PUBLIC_LISTING_CARD_TRANSLATION_PATHS,
  });

  return {
    items,
  };

  await translateDocument({
    document: response.seller,
    model: null,
    language,
    paths: ["name", "fullName", "companyName", "location", "address", "city", "about", "dealerPlan.name"],
  });

  return response;
};

export const getFeaturedDealersService = async (query = {}, language = "en") => {
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 4, 1), 48);
  const skip = (page - 1) * limit;
  const search = query.q?.trim();
  const businessCategoryValues = parseCsv(query.businessCategory);
  const featuredOnly =
    query.featuredOnly === true || String(query.featuredOnly || "").toLowerCase() === "true";
  const selectedCountryFilter = getSelectedCountryFilter(query);
  const selectedCountryDealerFilter = getSelectedCountryDealerFilter(query);
  const listingImageUrlsExpression = {
    $filter: {
      input: {
        $concatArrays: [
          {
            $cond: [
              {
                $and: [
                  { $ne: ["$media.featuredImage.url", null] },
                  { $ne: ["$media.featuredImage.url", ""] },
                ],
              },
              ["$media.featuredImage.url"],
              [],
            ],
          },
          {
            $map: {
              input: { $ifNull: ["$media.images", []] },
              as: "image",
              in: "$$image.url",
            },
          },
          {
            $map: {
              input: { $ifNull: ["$media.secondaryImages", []] },
              as: "image",
              in: "$$image.url",
            },
          },
        ],
      },
      as: "imageUrl",
      cond: {
        $and: [
          { $ne: ["$$imageUrl", null] },
          { $ne: ["$$imageUrl", ""] },
        ],
      },
    },
  };
  const dealerMatch = {
    ...getPublishedDealerMatch(),
  };
  const dealerConditions = [];

  if (selectedCountryDealerFilter) {
    dealerConditions.push(selectedCountryDealerFilter);
  }

  if (search) {
    const searchRegex = { $regex: escapeRegex(search), $options: "i" };

    dealerConditions.push({
      $or: [
        { "business.name": searchRegex },
        { "business.category": searchRegex },
        { "business.description": searchRegex },
        { "location.city": searchRegex },
        { "location.country": searchRegex },
        { "offices.city": searchRegex },
        { "offices.country": searchRegex },
      ],
    });
  }

  if (dealerConditions.length) {
    dealerMatch.$and = dealerConditions;
  }

  if (businessCategoryValues.length === 1) {
    dealerMatch["business.category"] = businessCategoryValues[0];
  } else if (businessCategoryValues.length > 1) {
    dealerMatch["business.category"] = { $in: businessCategoryValues };
  }

  const pipeline = [
    {
      $match: dealerMatch,
    },
    ...getPublicDealerEligibilityStages(),
    ...(featuredOnly
      ? [
          {
            $lookup: {
              from: "dealersubscriptions",
              let: { dealerId: "$_id" },
              as: "featuredDealerSubscriptions",
              pipeline: [
                {
                  $match: {
                    $expr: { $eq: ["$dealer", "$$dealerId"] },
                    isAddOn: true,
                    promotionTypeSnapshot: "FEATURED_DEALER",
                    status: "ACTIVE",
                    $or: [{ endDate: null }, { endDate: { $gt: new Date() } }],
                  },
                },
                { $limit: 1 },
              ],
            },
          },
          {
            $match: {
              "featuredDealerSubscriptions.0": { $exists: true },
            },
          },
        ]
      : []),
    {
      $lookup: {
        from: "vehiclelistings",
        let: { dealerUserId: "$user" },
        as: "listingStats",
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$owner", "$$dealerUserId"] },
              ...getPublicVisibleListingMatch(),
              ...(selectedCountryFilter || {}),
            },
          },
          {
            $group: {
              _id: null,
              totalListings: { $sum: 1 },
              totalViews: { $sum: "$viewCount" },
              totalPhotos: { $sum: { $size: listingImageUrlsExpression } },
            },
          },
        ],
      },
    },
    {
      $lookup: {
        from: "vehiclelistings",
        let: { dealerUserId: "$user" },
        as: "previewListings",
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$owner", "$$dealerUserId"] },
              ...getPublicVisibleListingMatch(),
              ...(selectedCountryFilter || {}),
            },
          },
          { $sort: { viewCount: -1, publishedAt: -1 } },
          {
            $project: {
              _id: 0,
              images: listingImageUrlsExpression,
            },
          },
          { $unwind: "$images" },
          { $limit: 5 },
        ],
      },
    },
    {
      $project: {
        _id: 0,
        id: { $toString: "$_id" },
        translations: 1,
        sellerId: { $toString: "$user" },
        name: "$business.name",
        dealerCountry: "$location.country",
        sellerCountry: "$seller.currentCountryIso",
        sellerCountryFallback: "$seller.countryIso",
        category: "$business.category",
        description: "$business.description",
        establishedYear: "$business.establishedYear",
        logoUrl: "$branding.logoUrl",
        coverBannerUrl: "$branding.coverBannerUrl",
        location: {
          $trim: {
            input: {
              $concat: [
                { $ifNull: ["$location.city", ""] },
                {
                  $cond: [
                    { $and: ["$location.city", "$location.country"] },
                    ", ",
                    "",
                  ],
                },
                { $ifNull: ["$location.country", ""] },
              ],
            },
          },
        },
        offices: { $ifNull: ["$offices", []] },
        listingsCount: { $ifNull: [{ $first: "$listingStats.totalListings" }, 0] },
        totalViews: { $ifNull: [{ $first: "$listingStats.totalViews" }, 0] },
        photoCount: { $ifNull: [{ $first: "$listingStats.totalPhotos" }, 0] },
        rating: {
          average: { $ifNull: ["$rating.average", 0] },
          count: { $ifNull: ["$rating.count", 0] },
        },
        previewImages: {
          $filter: {
            input: "$previewListings.images",
            as: "image",
            cond: { $ne: ["$$image", null] },
          },
        },
        memberSince: "$createdAt",
      },
    },
    { $sort: { listingsCount: -1, totalViews: -1, memberSince: -1, id: -1 } },
  ];

  const [result] = await Dealer.aggregate([
    ...pipeline,
    {
      $facet: {
        items: [{ $skip: skip }, { $limit: limit }],
        total: [{ $count: "count" }],
      },
    },
  ]);

  const selectedCountry = getSelectedCountryValue(query);
  const items = (result?.items || []).map(({ dealerCountry, sellerCountry, sellerCountryFallback, offices, ...item }) => {
    // The display location includes the city, which is not part of the profile URL.
    const { slug, canonicalPath } = decoratePublicSellerSeo({
      sellerId: item.sellerId,
      name: item.name,
      country: dealerCountry || sellerCountry || sellerCountryFallback,
    });
    // Show the office in the visitor's country when the dealer has one there.
    const office = findOfficeForCountry(offices, selectedCountry);
    const location = office
      ? [office.city, office.country].filter(Boolean).join(", ")
      : item.location;
    return { ...item, location, slug, canonicalPath, sellerPath: canonicalPath };
  });
  const totalItems = result?.total?.[0]?.count || 0;

  await translateDocuments({
    documents: items,
    model: Dealer,
    language,
    paths: ["name", "category", "description", "location"],
  });

  return {
    items,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  };
};



/*
|--------------------------------------------------------------------------
| Get all listings for a user (My Listings page)
|--------------------------------------------------------------------------
*/
const getListingDurationDaysFromSnapshot = (listing) => {
  const duration = listing?.planLimitsSnapshot?.listingDurationSnapshot;

  if (!duration) {
    return null;
  }

  const days = Number(String(duration).match(/\d+/)?.[0]);

  return Number.isFinite(days) && days > 0 ? days : null;
};

export const getListingDaysMeta = (listing) => {
  if (listing.status === "PENDING_REVIEW") {
    return {
      daysRemaining: null,
      daysLabel: "Pending approval",
    };
  }

  if (listing.status !== "PUBLISHED") {
    return {
      daysRemaining: null,
      daysLabel: null,
    };
  }

  const durationDays = getListingDurationDaysFromSnapshot(listing);
  const expiresAt =
    listing.expiresAt ||
    (listing.publishedAt && durationDays
      ? new Date(
          new Date(listing.publishedAt).getTime() +
            durationDays * 24 * 60 * 60 * 1000
        )
      : null);

  if (!expiresAt) {
    return {
      daysRemaining: null,
      daysLabel: null,
    };
  }

  const today = new Date();
  const expiryDate = new Date(expiresAt);

  today.setHours(0, 0, 0, 0);
  expiryDate.setHours(0, 0, 0, 0);

  const diff = Math.ceil((expiryDate - today) / (1000 * 60 * 60 * 24));

  return {
    daysRemaining: Math.max(diff, 0),
    daysLabel: diff > 0 ? `${diff} days remaining` : "Expired",
  };
};

export const getMyListingsService = async (userId, query) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 10;
  const skip = (page - 1) * limit;
  const search = query.search?.trim();
  const matchStage = {
    owner: new mongoose.Types.ObjectId(userId),
    isDeleted: false,
  };

  if (query.listingSource) {
    matchStage.listingSource = query.listingSource;
  } else if (query.sellerType === "dealer") {
    matchStage.listingSource = LISTING_SOURCES.DEALER_BUSINESS;
  } else if (query.sellerType === "individual") {
    matchStage.listingSource = {
      $in: [LISTING_SOURCES.USER_INDIVIDUAL, LISTING_SOURCES.USER_BULK],
    };
  }

  if (query.status === "SOLD") {
    matchStage.status = "PUBLISHED";
    matchStage.isSold = true;
  } else if (query.status === "PUBLISHED") {
    matchStage.status = "PUBLISHED";
    matchStage.isSold = { $ne: true };
  } else if (query.status) {
    matchStage.status = query.status;
  }

  if (query.activeOnly) {
    matchStage.isActive = true;
  }

  // Country switcher in the dealer portal: the countries this seller has cars in,
  // counted before the status/country filters so the switcher always lists them all.
  const countryCountsPromise = VehicleListing.aggregate([
    {
      $match: {
        owner: matchStage.owner,
        isDeleted: false,
        ...(matchStage.listingSource ? { listingSource: matchStage.listingSource } : {}),
        "location.country": { $nin: [null, ""] },
      },
    },
    { $group: { _id: "$location.country", count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]).catch((error) => {
    console.error("[getMyListingsService] country counts failed", error);
    return [];
  });

  if (query.country) {
    Object.assign(matchStage, createCountryLocationFilter(query.country));
  }

  if (query.excludeExpired) {
    const tomorrow = new Date();
    tomorrow.setHours(24, 0, 0, 0);

    // Older listings may only store their duration and publication date.
    const legacyListings = await VehicleListing.find({
      ...matchStage,
      status: "PUBLISHED",
      expiresAt: null,
      publishedAt: { $ne: null },
      "planLimitsSnapshot.listingDurationSnapshot": { $ne: null },
    })
      .select("_id status publishedAt planLimitsSnapshot.listingDurationSnapshot")
      .lean();
    const expiredLegacyIds = legacyListings
      .filter((listing) => getListingDaysMeta(listing).daysLabel === "Expired")
      .map((listing) => listing._id);

    matchStage.$or = [
      { status: { $ne: "PUBLISHED" } },
      { expiresAt: { $gte: tomorrow } },
      { expiresAt: null, _id: { $nin: expiredLegacyIds } },
    ];
  }

  const lookupStages = [
    {
      $lookup: {
        from: Brand.collection.name,
        localField: "vehicleInfo.brand",
        foreignField: "_id",
        as: "brandDetails",
        pipeline: [{ $project: { name: 1, brandLogo: 1 } }],
      },
    },
    {
      $lookup: {
        from: CatalogModel.collection.name,
        localField: "vehicleInfo.catalogModel",
        foreignField: "_id",
        as: "modelDetails",
        pipeline: [{ $project: { name: 1 } }],
      },
    },
    {
      $unwind: {
        path: "$brandDetails",
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $unwind: {
        path: "$modelDetails",
        preserveNullAndEmptyArrays: true,
      },
    },
  ];

  if (search) {
    const searchRegex = {
      $regex: escapeRegex(search),
      $options: "i",
    };

    lookupStages.push({
      $match: {
        $or: [
          { "vehicleInfo.title": searchRegex },
          { "brandDetails.name": searchRegex },
          { "modelDetails.name": searchRegex },
          { "vehicleInfo.variantTrim": searchRegex },
          { listingId: searchRegex },
        ],
      },
    });
  }

  const [result = {}] = await VehicleListing.aggregate([
    { $match: matchStage },
    ...lookupStages,
    {
      $facet: {
        items: [
          { $sort: { updatedAt: -1, _id: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: Lead.collection.name,
              localField: "_id",
              foreignField: "listingId",
              as: "leadStats",
              pipeline: [{ $count: "count" }],
            },
          },
          {
            $project: {
              listingId: 1,
              listingSource: 1,
              isBulkListing: 1,
              listingType: 1,
              condition: 1,
              currentStep: 1,
              subscriptionUsed: 1,
              source: 1,
              sourceName: 1,
              importSource: 1,
              createdByAdmin: 1,
              filledByAdmin: 1,
              status: 1,
              isActive: 1,
              isSold: 1,
              isFeatured: 1,
              isBumpedToTop: 1,
              bumpToTop: 1,
              promotions: {
                isFeatured: "$promotions.isFeatured",
                isBumpedToTop: "$promotions.isBumpedToTop",
              },
              rejectionReason: 1,
              rejectionReasonCategory: 1,
              viewCount: 1,
              views: { $ifNull: ["$viewCount", 0] },
              interactions: { $ifNull: ["$interactionCount", 0] },
              leadsCount: { $ifNull: [{ $first: "$leadStats.count" }, 0] },
              submittedAt: 1,
              publishedAt: 1,
              expiresAt: 1,
              createdAt: 1,
              updatedAt: 1,
              planLimitsSnapshot: {
                listingDurationSnapshot: "$planLimitsSnapshot.listingDurationSnapshot",
              },
              media: {
                featuredImage: "$media.featuredImage",
                images: "$media.images",
              },
              vehicleInfo: {
                title: "$vehicleInfo.title",
                manufacturingYear: "$vehicleInfo.manufacturingYear",
                mileage: "$vehicleInfo.mileage",
                fuelType: "$vehicleInfo.fuelType",
                variantTrim: "$vehicleInfo.variantTrim",
                brand: "$brandDetails",
                catalogModel: "$modelDetails",
              },
              specs: {
                fuelType: "$specs.fuelType",
              },
              location: {
                country: "$location.country",
                city: "$location.city",
                governorate: "$location.governorate",
              },
              pricing: {
                price: "$pricing.price",
                currency: "$pricing.currency",
                rentalPrices: "$pricing.rentalPrices",
              },
            },
          },
        ],
        metadata: [{ $count: "total" }],
      },
    },
  ]);
  const listings = result.items || [];
  const totalItems = result.metadata?.[0]?.total || 0;

  const items = listings.map((listing) => {
    const daysMeta = getListingDaysMeta(listing);

    return {
      ...listing,
      views: listing.views || 0,
      daysRemaining: daysMeta.daysRemaining,
      daysLabel: daysMeta.daysLabel,
    };
  });
  const countryCounts = await countryCountsPromise;

  return {
    items,
    countries: countryCounts.map((entry) => ({ country: entry._id, count: entry.count })),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  };
};

/*
|--------------------------------------------------------------------------
| Step save (steps 1, 2, 4, 5, 6, 8, 9 — plain field steps)
|--------------------------------------------------------------------------
*/
const stepFieldMap = {
  1: (listing, data) => {
    listing.category = data.category;
  },
  2: (listing, data) => {
    listing.listingType = data.listingType;
    listing.condition = data.condition;
  },
  4: (listing, data) => {
    const existing = listing.vehicleInfo ? listing.vehicleInfo.toObject() : {};
    const nextVehicleInfo = normalizeVehicleInfoOtherFields({ ...existing, ...data });
    delete nextVehicleInfo.availability;
    if (nextVehicleInfo.mileageMetric === "") {
      nextVehicleInfo.mileageMetric = "KM";
    }
    if (nextVehicleInfo.whatsappAvailable) {
      nextVehicleInfo.whatsappNumber = nextVehicleInfo.mobileNumber;
    }
    listing.vehicleInfo = nextVehicleInfo;
    listing.markModified("vehicleInfo");
  },
  5: (listing, data) => {
    const existing = listing.specs ? listing.specs.toObject() : {};
    const nextSpecs = { ...existing, ...data };
    if (nextSpecs.insuranceValid === undefined && nextSpecs.insuranceIncluded !== undefined) {
      nextSpecs.insuranceValid = nextSpecs.insuranceIncluded;
    }
    delete nextSpecs.insuranceIncluded;
    listing.specs = nextSpecs;
    listing.markModified("specs");
  },
  6: (listing, data) => {
    listing.features = { ...data };
  },
  8: (listing, data) => {
    const nextLocation = { ...data };
    if (String(listing.category?.vehicleFormType || "").toUpperCase() === "SPECIAL_NUMBER") {
      delete nextLocation.area;
    }
    listing.location = nextLocation;
    if (listing.pricing?.price !== null && listing.pricing?.price !== undefined) {
      listing.pricing = {
        ...(listing.pricing?.toObject?.() || listing.pricing || {}),
        currency: getCurrencyForListingCountry(nextLocation.country),
      };
    }
  },
  9: (listing, data) => {
    listing.pricing = getValidatedPricingPayload(listing, data);
  },
};

const RENTAL_PERIODS = ["daily", "weekly", "monthly"];

const normalizePositiveNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

const normalizeRentalPrices = (rentalPrices = {}) =>
  RENTAL_PERIODS.reduce((result, period) => {
    result[period] = normalizePositiveNumber(rentalPrices?.[period]);
    return result;
  }, {});

const getPrimaryRentalPrice = (rentalPrices = {}) =>
  RENTAL_PERIODS.map((period) => normalizePositiveNumber(rentalPrices?.[period])).find(Boolean) ||
  null;

const hasRentalPrice = (pricing = {}) =>
  Boolean(getPrimaryRentalPrice(pricing.rentalPrices));

const formatRentalPriceLabel = (pricing = {}, currency = "BHD") => {
  const rentalPrices = normalizeRentalPrices(pricing.rentalPrices);
  const labels = [
    rentalPrices.daily ? `${currency} ${rentalPrices.daily}/day` : null,
    rentalPrices.weekly ? `${currency} ${rentalPrices.weekly}/week` : null,
    rentalPrices.monthly ? `${currency} ${rentalPrices.monthly}/month` : null,
  ].filter(Boolean);

  if (labels.length) return labels.join(", ");

  const legacyPrice = normalizePositiveNumber(pricing.price);
  return legacyPrice ? `${currency} ${legacyPrice}/day` : null;
};

const getValidatedPricingPayload = (listing, data = {}) => {
  const currency = getCurrencyForListingCountry(listing.location?.country);

  if (listing.listingType === "RENT") {
    const rentalPrices = normalizeRentalPrices(data.rentalPrices);
    const primaryRentalPrice = getPrimaryRentalPrice(rentalPrices);

    if (!primaryRentalPrice) {
      throw ApiError(400, "Please enter at least one rental price");
    }

    return {
      price: primaryRentalPrice,
      rentalPrices,
      currency,
      isNegotiable: Boolean(data.isNegotiable),
    };
  }

  const price = normalizePositiveNumber(data.price);
  if (!price) {
    throw ApiError(400, "Price is required");
  }

  return {
    price,
    rentalPrices: {},
    currency,
    isNegotiable: Boolean(data.isNegotiable),
  };
};

const isListingPricingComplete = (listing) => {
  if (listing?.listingType === "RENT") {
    return hasRentalPrice(listing.pricing) || Boolean(normalizePositiveNumber(listing.pricing?.price));
  }

  return Boolean(normalizePositiveNumber(listing?.pricing?.price));
};

const isElectricFuelValue = (value) =>
  String(value || "").trim().toLowerCase() === "electric";

const isOtherOptionValue = (value) =>
  String(value || "").trim().toUpperCase() === OTHER_OPTION_VALUE;

const normalizeOtherText = (value) => {
  const text = String(value || "").trim();
  return text || null;
};

const normalizeVehicleInfoOtherFields = (vehicleInfo = {}) => {
  const next = { ...vehicleInfo };
  const brandOther = normalizeOtherText(next.brandOther);
  const modelOther = normalizeOtherText(next.catalogModelOther);

  if (isOtherOptionValue(next.brand) || brandOther) {
    next.brand = null;
    next.brandOther = brandOther;
  } else {
    next.brandOther = null;
  }

  if (isOtherOptionValue(next.catalogModel) || modelOther || next.brandOther) {
    next.catalogModel = null;
    next.catalogModelOther = modelOther;
  } else {
    next.catalogModelOther = null;
  }

  if (isOtherOptionValue(next.variantTrim)) {
    next.variantTrim = null;
  }

  next.variantTrim = normalizeOtherText(next.variantTrim);
  next.variantIsOther = Boolean(next.variantIsOther);

  return next;
};

export const saveListingStepService = async (listingId, userId, step, data) => {
  const listing = await findOwnedDraftOrFail(listingId, userId);
  const partialRequiredKeys = Array.isArray(data.__partialRequiredKeys)
    ? data.__partialRequiredKeys
    : null;
  delete data.__partialRequiredKeys;

  if (!["DRAFT", "PENDING_REVIEW", "REJECTED"].includes(listing.status)) {
    throw ApiError(400, "This listing can no longer be edited");
  }

  if (step === 1) {
    const category = await Category.findOne({
      _id: data.category,
      isDeleted: false,
      status: "ACTIVE",
    });

    if (!category) {
      throw ApiError(404, "Selected category is not available");
    }
  }

  if (step === 4 && data.vinNumber) {
    const duplicateVin = await VehicleListing.findOne({
      "vehicleInfo.vinNumber": data.vinNumber,
      status: { $ne: "DRAFT" },
      _id: { $ne: listingId },
    });

    if (duplicateVin) {
      throw ApiError(409, "This VIN number is already listed on another vehicle");
    }
  }

  if (step === 4) {
    delete data.availability;

    const seller = await User.findById(userId).select(
      "fullName dealerProfile.businessName dealerProfile.dealer",
    );
    const isDealerSeller = listing.listingSource === LISTING_SOURCES.DEALER_BUSINESS;
    const profileSellerName =
      isDealerSeller
        ? seller?.dealerProfile?.businessName || seller?.fullName || ""
        : seller?.fullName || "";

    if (profileSellerName) {
      data.sellerName = profileSellerName;
    }

    if (!isDealerSeller) {
      data.companyName = "";
    }

    const fuelType = data.fuelType || listing.vehicleInfo?.fuelType;

    if (isElectricFuelValue(fuelType)) {
      data.engineCapacity = null;
      const existingSpecs = listing.specs ? listing.specs.toObject() : {};
      listing.specs = {
        ...existingSpecs,
        engineCapacity: null,
        numberOfCylinders: null,
      };
      listing.markModified("specs");
    }
  }

  if (step === 5) {
    const fuelType = data.fuelType || listing.vehicleInfo?.fuelType;

    if (isElectricFuelValue(fuelType)) {
      data.engineCapacity = null;
      data.numberOfCylinders = null;
    }
  }

  if ([4, 5, 6].includes(step)) {
    const sectionByStep = {
      4: "vehicleInfo",
      5: "specs",
      6: "features",
    };

    await validateListingAttributeValues({
      categoryId: listing.category,
      data: {
        ...data,
        ...(step === 5 && listing.vehicleInfo?.fuelType && !data.fuelType
          ? { fuelType: listing.vehicleInfo.fuelType }
          : {}),
      },
      section: sectionByStep[step],
      requiredKeys: partialRequiredKeys,
    });
  }

  if (step === 8) {
    const user = await User.findById(userId).select("countryIso");
    const expectedCountry = getCountryName(user?.countryIso);

    if (!expectedCountry) {
      throw ApiError(400, "Your account country is required before saving location");
    }

    if (data.country !== expectedCountry) {
      throw ApiError(403, "Listing country must match your registered phone country");
    }

    if (data.mapsLink) {
      const current = listing.location;
      const coordinates = current?.mapsLink === data.mapsLink && hasListingCoordinates(current)
        ? { latitude: current.latitude, longitude: current.longitude }
        : await resolveListingMapLink(data.mapsLink, data.country);
      Object.assign(data, coordinates);
    }
  }

  const applyStep = stepFieldMap[step];

  if (!applyStep) {
    throw ApiError(400, "This step cannot be saved directly");
  }

  applyStep(listing, data);

  if (step >= listing.currentStep) {
    listing.currentStep = Math.min(step + 1, 11);
  }

  await listing.save();

  return listing.populate([
    { path: "category", select: "name parentCategory categoryImage vehicleFormType" },
    { path: "vehicleInfo.brand", select: "name brandLogo" },
    { path: "vehicleInfo.catalogModel", select: "name" },
  ]);
};

/*
|--------------------------------------------------------------------------
| Step 3 — Plan selection (locks in the snapshot, isolation anchor)
|--------------------------------------------------------------------------
*/
export const saveListingPlanStepService = async (
  listingId,
  userId,
  { subscriptionId, listingPlanPurchaseId, planId, addOnSubscriptionIds = [], addOnPlanIds = [] }
) => {
  const listing = await findOwnedDraftOrFail(listingId, userId);

  if (listing.status !== "DRAFT") {
    throw ApiError(400, "This listing can no longer be edited");
  }

  if (!listing.category) {
    throw ApiError(400, "Please select a category before choosing a plan");
  }

  if ((addOnSubscriptionIds.length || 0) + (addOnPlanIds.length || 0) > 1) {
    throw ApiError(400, "Only one add-on can be selected per listing");
  }

  const category = await Category.findById(listing.category);
  const user = await User.findById(userId).select(
    "countryIso countryCode phone isPhoneVerified",
  );

  if (!category) {
    throw ApiError(400, "Selected category is not available");
  }

  if (!user) {
    throw ApiError(404, "User not found");
  }

  const expectedSubscriptionCategory = mapListingCategoryToSubscriptionCategory(category);

  const getPlanPriceSnapshot = (plan) => {
    const tier = plan.pricingTiers?.[0] || {};
    const basePrice = Number(plan.basePrice ?? tier.basePrice ?? tier.price ?? 0);
    const vatEnabled = basePrice > 0 && Boolean(plan.vatEnabled ?? tier.vatEnabled);
    const vatPercentage = vatEnabled ? Number(plan.vatPercentage ?? tier.vatPercentage ?? 0) : 0;
    const taxName = String(plan.taxName ?? tier.taxName ?? "VAT").trim() || "VAT";
    const vatAmount = vatEnabled
      ? Number(plan.vatAmount ?? tier.vatAmount ?? basePrice * (vatPercentage / 100))
      : 0;
    const finalPrice = Number(
      plan.finalPrice ?? tier.finalPrice ?? tier.price ?? basePrice + vatAmount
    );

    return {
      basePrice,
      vatEnabled,
      vatPercentage,
      taxName,
      vatAmount,
      finalPrice,
    };
  };

  const buildPlanSnapshot = (plan) => {
    const price = getPlanPriceSnapshot(plan);

    return {
      planId: plan._id,
      planNameSnapshot: plan.planName,
      listingDurationSnapshot: plan.listingDuration,
      maxPhotosSnapshot: plan.maxPhotos,
      maxVideosSnapshot: plan.maxVideos,
      priceSnapshot: price.finalPrice,
      currencySnapshot: plan.currency || getCurrencyForListingCountry(listing.location?.country),
      basePriceSnapshot: price.basePrice,
      vatEnabledSnapshot: price.vatEnabled,
      vatPercentageSnapshot: price.vatPercentage,
      taxNameSnapshot: price.taxName,
      vatAmountSnapshot: price.vatAmount,
      finalPriceSnapshot: price.finalPrice,
      hasFeaturedListingSnapshot: Boolean(plan.hasFeaturedListing),
      promotionTypeSnapshot: plan.promotionType || PROMOTION_TYPES.NONE,
    };
  };

  const buildSubscriptionSnapshot = (subscription) => ({
    planId: subscription.plan || null,
    planNameSnapshot: subscription.planNameSnapshot,
    listingDurationSnapshot: subscription.listingDurationSnapshot,
    maxPhotosSnapshot: subscription.maxPhotosSnapshot,
    maxVideosSnapshot: subscription.maxVideosSnapshot,
    priceSnapshot: subscription.pricePaid,
    currencySnapshot: subscription.currency || getCurrencyForListingCountry(listing.location?.country),
    finalPriceSnapshot: subscription.pricePaid,
    hasFeaturedListingSnapshot: false,
    promotionTypeSnapshot: subscription.promotionTypeSnapshot || PROMOTION_TYPES.NONE,
  });

  const buildPaidPurchaseSnapshot = (purchase) => ({
    planId: purchase.plan?._id || purchase.plan || null,
    planNameSnapshot: purchase.planNameSnapshot,
    listingDurationSnapshot: purchase.listingDurationSnapshot,
    maxPhotosSnapshot: purchase.maxPhotosSnapshot,
    maxVideosSnapshot: purchase.maxVideosSnapshot,
    priceSnapshot: purchase.finalPrice,
    currencySnapshot: purchase.currency || getCurrencyForListingCountry(listing.location?.country),
    basePriceSnapshot: purchase.basePrice,
    vatEnabledSnapshot: Boolean(purchase.vatEnabled),
    vatPercentageSnapshot: purchase.vatPercentage,
    taxNameSnapshot: purchase.taxName || "VAT",
    vatAmountSnapshot: purchase.vatAmount,
    finalPriceSnapshot: purchase.finalPrice,
    hasFeaturedListingSnapshot: Boolean(purchase.hasFeaturedListingSnapshot),
    promotionTypeSnapshot: inferPromotionType(
      purchase.planNameSnapshot,
      purchase.plan?.promotionType
    ),
  });

  const existingPaidPurchase = await ListingPlanPurchase.findOne({
    listing: listing._id,
    user: userId,
    status: "PAID",
  }).populate("plan");

  if (existingPaidPurchase) {
    listing.subscriptionUsed = null;
    listing.listingPlanPurchase = existingPaidPurchase._id;
    listing.listingSource = LISTING_SOURCES.USER_INDIVIDUAL;
    listing.planLimitsSnapshot = buildPaidPurchaseSnapshot(existingPaidPurchase);
    syncListingPromotions(listing);

    const isConfirmingPaidPurchase =
      listingPlanPurchaseId &&
      String(listingPlanPurchaseId) === String(existingPaidPurchase._id);

    if (!isConfirmingPaidPurchase) {
      await listing.save();
      throw ApiError(
        409,
        "This listing already has a paid plan. Continue with the purchased plan.",
      );
    }
  }

  if (listingPlanPurchaseId) {
    const purchase = await ListingPlanPurchase.findOne({
      _id: listingPlanPurchaseId,
      user: userId,
      listing: listing._id,
      category: expectedSubscriptionCategory,
      status: "PAID",
    }).populate("plan");

    if (!purchase) {
      throw ApiError(404, "Selected listing plan payment was not completed");
    }

    const addOnDocs = [];

    for (const addOnId of addOnSubscriptionIds) {
      const addOnSubscription = await UserSubscription.findOne({
        _id: addOnId,
        user: userId,
        category: expectedSubscriptionCategory,
        status: "ACTIVE",
        isAddOn: true,
      });

      if (!addOnSubscription) {
        throw ApiError(404, `Add-on plan not found or inactive: ${addOnId}`);
      }

      addOnDocs.push({
        subscriptionId: addOnSubscription._id,
        planId: addOnSubscription.plan || null,
        planNameSnapshot: addOnSubscription.planNameSnapshot,
        priceSnapshot: addOnSubscription.pricePaid,
        currencySnapshot: addOnSubscription.currency || getCurrencyForListingCountry(listing.location?.country),
        promotionTypeSnapshot: inferPromotionType(
          addOnSubscription.planNameSnapshot,
          addOnSubscription.promotionTypeSnapshot
        ),
      });
    }

    for (const addOnPlanId of addOnPlanIds) {
      const addOnPlan = await SubscriptionPlan.findOne({
        _id: addOnPlanId,
        category: expectedSubscriptionCategory,
        status: "ACTIVE",
        isAddOn: true,
      });

      if (!addOnPlan) {
        throw ApiError(404, `Add-on plan not found or inactive: ${addOnPlanId}`);
      }

      const resolvedAddOnPlan = assertPlanCountryActiveForUser({
        plan: addOnPlan,
        user,
      });
      const addOnPrice = getPlanPriceSnapshot(resolvedAddOnPlan);

      addOnDocs.push({
        planId: resolvedAddOnPlan._id,
        planNameSnapshot: resolvedAddOnPlan.planName,
        priceSnapshot: addOnPrice.finalPrice,
        currencySnapshot: resolvedAddOnPlan.currency || getCurrencyForListingCountry(listing.location?.country),
        basePriceSnapshot: addOnPrice.basePrice,
        vatEnabledSnapshot: addOnPrice.vatEnabled,
        vatPercentageSnapshot: addOnPrice.vatPercentage,
        taxNameSnapshot: addOnPrice.taxName,
        vatAmountSnapshot: addOnPrice.vatAmount,
        finalPriceSnapshot: addOnPrice.finalPrice,
        promotionTypeSnapshot: inferPromotionType(
          resolvedAddOnPlan.planName,
          resolvedAddOnPlan.promotionType
        ),
      });
    }

    listing.subscriptionUsed = null;
    listing.listingPlanPurchase = purchase._id;
    listing.listingSource = LISTING_SOURCES.USER_INDIVIDUAL;
    listing.planLimitsSnapshot = {
      planId: purchase.plan?._id || purchase.plan || null,
      planNameSnapshot: purchase.planNameSnapshot,
      listingDurationSnapshot: purchase.listingDurationSnapshot,
      maxPhotosSnapshot: purchase.maxPhotosSnapshot,
      maxVideosSnapshot: purchase.maxVideosSnapshot,
      priceSnapshot: purchase.finalPrice,
      currencySnapshot: purchase.currency || getCurrencyForListingCountry(listing.location?.country),
      basePriceSnapshot: purchase.basePrice,
      vatEnabledSnapshot: Boolean(purchase.vatEnabled),
      vatPercentageSnapshot: purchase.vatPercentage,
      taxNameSnapshot: purchase.taxName || "VAT",
      vatAmountSnapshot: purchase.vatAmount,
      finalPriceSnapshot: purchase.finalPrice,
      hasFeaturedListingSnapshot: Boolean(purchase.hasFeaturedListingSnapshot),
      promotionTypeSnapshot: inferPromotionType(
        purchase.planNameSnapshot,
        purchase.plan?.promotionType
      ),
    };
    listing.addOns = addOnDocs;
  } else if (subscriptionId) {
    const subscription = await UserSubscription.findOne({
      _id: subscriptionId,
      user: userId,
      category: expectedSubscriptionCategory,
      status: "ACTIVE",
      isAddOn: { $ne: true },
    });

    if (!subscription) {
      throw ApiError(404, "Selected plan is not active or not found");
    }

    const hasQuota =
      subscription.activeListingCountSnapshot === null ||
      subscription.activeListingCountSnapshot === undefined ||
      subscription.listingsUsed < subscription.activeListingCountSnapshot;

    if (!hasQuota) {
      throw ApiError(403, "Selected plan has no remaining listing quota");
    }

    const addOnDocs = [];

    for (const addOnId of addOnSubscriptionIds) {
      const addOnSubscription = await UserSubscription.findOne({
        _id: addOnId,
        user: userId,
        category: expectedSubscriptionCategory,
        status: "ACTIVE",
        isAddOn: true,
      });

      if (!addOnSubscription) {
        throw ApiError(404, `Add-on plan not found or inactive: ${addOnId}`);
      }

      addOnDocs.push({
        subscriptionId: addOnSubscription._id,
        planId: addOnSubscription.plan || null,
        planNameSnapshot: addOnSubscription.planNameSnapshot,
        priceSnapshot: addOnSubscription.pricePaid,
        currencySnapshot: addOnSubscription.currency || getCurrencyForListingCountry(listing.location?.country),
        promotionTypeSnapshot: inferPromotionType(
          addOnSubscription.planNameSnapshot,
          addOnSubscription.promotionTypeSnapshot
        ),
      });
    }

    for (const addOnPlanId of addOnPlanIds) {
      const addOnPlan = await SubscriptionPlan.findOne({
        _id: addOnPlanId,
        category: expectedSubscriptionCategory,
        status: "ACTIVE",
        isAddOn: true,
      });

      if (!addOnPlan) {
        throw ApiError(404, `Add-on plan not found or inactive: ${addOnPlanId}`);
      }

      const resolvedAddOnPlan = assertPlanCountryActiveForUser({
        plan: addOnPlan,
        user,
      });
      const addOnPrice = getPlanPriceSnapshot(resolvedAddOnPlan);

      addOnDocs.push({
        planId: resolvedAddOnPlan._id,
        planNameSnapshot: resolvedAddOnPlan.planName,
        priceSnapshot: addOnPrice.finalPrice,
        currencySnapshot: resolvedAddOnPlan.currency || getCurrencyForListingCountry(listing.location?.country),
        basePriceSnapshot: addOnPrice.basePrice,
        vatEnabledSnapshot: addOnPrice.vatEnabled,
        vatPercentageSnapshot: addOnPrice.vatPercentage,
        taxNameSnapshot: addOnPrice.taxName,
        vatAmountSnapshot: addOnPrice.vatAmount,
        finalPriceSnapshot: addOnPrice.finalPrice,
        promotionTypeSnapshot: inferPromotionType(
          resolvedAddOnPlan.planName,
          resolvedAddOnPlan.promotionType
        ),
      });
    }

    listing.subscriptionUsed = subscription._id;
    listing.listingPlanPurchase = null;
    listing.listingSource = LISTING_SOURCES.USER_INDIVIDUAL;
    listing.planLimitsSnapshot = buildSubscriptionSnapshot(subscription);
    listing.addOns = addOnDocs;
  } else {
    const selectedPlan = await SubscriptionPlan.findOne({
      _id: planId,
      category: expectedSubscriptionCategory,
      status: "ACTIVE",
      isAddOn: { $ne: true },
    });

    if (!selectedPlan) {
      throw ApiError(404, "Selected plan is not active or not found");
    }

    const resolvedSelectedPlan = assertPlanCountryActiveForUser({
      plan: selectedPlan,
      user,
      allowNonBahrainFreeIndividual: true,
    });

    const addOnDocs = [];

    for (const addOnPlanId of addOnPlanIds) {
      const addOnPlan = await SubscriptionPlan.findOne({
        _id: addOnPlanId,
        category: selectedPlan.category,
        status: "ACTIVE",
        isAddOn: true,
      });

      if (!addOnPlan) {
        throw ApiError(404, `Add-on plan not found or inactive: ${addOnPlanId}`);
      }

      const resolvedAddOnPlan = assertPlanCountryActiveForUser({
        plan: addOnPlan,
        user,
      });
      const addOnPrice = getPlanPriceSnapshot(resolvedAddOnPlan);

      addOnDocs.push({
        planId: resolvedAddOnPlan._id,
        planNameSnapshot: resolvedAddOnPlan.planName,
        priceSnapshot: addOnPrice.finalPrice,
        currencySnapshot: resolvedAddOnPlan.currency || getCurrencyForListingCountry(listing.location?.country),
        basePriceSnapshot: addOnPrice.basePrice,
        vatEnabledSnapshot: addOnPrice.vatEnabled,
        vatPercentageSnapshot: addOnPrice.vatPercentage,
        taxNameSnapshot: addOnPrice.taxName,
        vatAmountSnapshot: addOnPrice.vatAmount,
        finalPriceSnapshot: addOnPrice.finalPrice,
        promotionTypeSnapshot: inferPromotionType(
          resolvedAddOnPlan.planName,
          resolvedAddOnPlan.promotionType
        ),
      });
    }

    listing.subscriptionUsed = null;
    listing.listingPlanPurchase = null;
    listing.listingSource = LISTING_SOURCES.USER_INDIVIDUAL;
    listing.planLimitsSnapshot = buildPlanSnapshot(resolvedSelectedPlan);
    listing.addOns = addOnDocs;
  }

  if (listing.currentStep <= 3) {
    listing.currentStep = 4;
  }

  syncListingPromotions(listing);

  await listing.save();

  return VehicleListing.findById(listing._id)
    .populate("category", "name parentCategory categoryImage vehicleFormType")
    .populate("vehicleInfo.brand", "name brandLogo")
    .populate("vehicleInfo.catalogModel", "name");
};

/*
|--------------------------------------------------------------------------
| Step 7 — Media (enforces the plan's photo/video snapshot limits)
|--------------------------------------------------------------------------
*/
export const saveListingMediaStepService = async (
  listingId,
  userId,
  { featuredImage, images = [], secondaryImages = [], video, brochure, removedImageKeys = [] }
) => {
  const listing = await findOwnedDraftOrFail(listingId, userId);

   if (!["DRAFT", "PENDING_REVIEW", "REJECTED"].includes(listing.status)) {
    throw ApiError(400, "This listing can no longer be edited");
  }

  if (!listing.planLimitsSnapshot) {
    throw ApiError(400, "Please select a plan before uploading media");
  }

  const maxPhotos = listing.planLimitsSnapshot.maxPhotosSnapshot;
  const maxVideos = listing.planLimitsSnapshot.maxVideosSnapshot;
  const formType = await getMediaCategoryFormType(listing.category);
  const isSpecialNumber = formType === "SPECIAL_NUMBER";
  const primaryPhotoLimit = getPrimaryGalleryLimit(maxPhotos, formType);
  const secondaryPhotoLimit = formType === "CARAVAN" ? CARAVAN_GALLERY_IMAGE_LIMIT : null;

  const remainingExistingImages = (listing.media.images || []).filter(
    (image) => !removedImageKeys.includes(image.key)
  );

  const totalImagesAfterSave = remainingExistingImages.length + images.length;

  enforceGalleryLimit({
    total: totalImagesAfterSave,
    limit: primaryPhotoLimit,
    label: "photos",
    planName: listing.planLimitsSnapshot.planNameSnapshot,
  });

  enforceGalleryLimit({
    total: (listing.media.secondaryImages || []).length + secondaryImages.length,
    limit: secondaryPhotoLimit,
    label: "interior photos",
  });

  if (video && (maxVideos === null || maxVideos === undefined || maxVideos === 0)) {
    throw ApiError(
      403,
      `Your plan (${listing.planLimitsSnapshot.planNameSnapshot}) does not include video uploads`
    );
  }

  if (featuredImage) {
    listing.media.featuredImage = featuredImage;
  }

  listing.media.images = [...remainingExistingImages, ...images];
  listing.media.secondaryImages = [...(listing.media.secondaryImages || []), ...secondaryImages];

  if (video !== undefined) {
    listing.media.video = video;
  }

  if (isSpecialNumber) {
    listing.media.brochure = undefined;
  } else if (brochure !== undefined) {
    listing.media.brochure = brochure;
  }

  listing.markModified("media");

    if (listing.currentStep <= 7) {
    listing.currentStep = 8;
  }

  await listing.save();
  

  return listing.populate([
    { path: "category", select: "name parentCategory categoryImage vehicleFormType" },
    { path: "vehicleInfo.brand", select: "name brandLogo" },
    { path: "vehicleInfo.catalogModel", select: "name" },
  ]);
};

const findVideoUploadListingOrFail = async (listingId, userId) => {
  const listing = await findOwnedDraftOrFail(listingId, userId);

  if (!["DRAFT", "PENDING_REVIEW", "REJECTED"].includes(listing.status)) {
    throw ApiError(400, "This listing can no longer be edited");
  }

  if (!listing.planLimitsSnapshot) {
    throw ApiError(400, "Please select a plan before uploading media");
  }

  const maxVideos = listing.planLimitsSnapshot.maxVideosSnapshot;

  if (maxVideos === null || maxVideos === undefined || maxVideos === 0) {
    throw ApiError(
      403,
      `Your plan (${listing.planLimitsSnapshot.planNameSnapshot}) does not include video uploads`
    );
  }

  return listing;
};

const findImageUploadListingOrFail = async (listingId, userId) => {
  const listing = await findOwnedDraftOrFail(listingId, userId);

  if (!["DRAFT", "PENDING_REVIEW", "REJECTED"].includes(listing.status)) {
    throw ApiError(400, "This listing can no longer be edited");
  }

  if (!listing.planLimitsSnapshot) {
    throw ApiError(400, "Please select a plan before uploading media");
  }

  return listing;
};

const validateImageUploadRequest = ({ contentType, fileSize }) => {
  if (!ALLOWED_IMAGE_TYPES.includes(contentType)) {
    throw ApiError(400, "Only JPG, JPEG, PNG and WEBP images are allowed");
  }

  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw ApiError(400, "Image file size is required");
  }

  if (fileSize > MAX_IMAGE_UPLOAD_SIZE_BYTES) {
    throw ApiError(400, "Each image must be 5MB or smaller");
  }
};

const buildImageUploadKey = ({ listingId, fileName }) => {
  const extension = getFileExtension(fileName || "image.jpg");
  return `${VEHICLE_IMAGE_UPLOAD_FOLDER}/${listingId}/${Date.now()}-${new mongoose.Types.ObjectId().toString()}.${extension}`;
};

const buildBrochureUploadKey = ({ listingId, fileName }) => {
  const extension = getFileExtension(fileName || "brochure.pdf");
  return `${VEHICLE_BROCHURE_UPLOAD_FOLDER}/${listingId}/${Date.now()}-${new mongoose.Types.ObjectId().toString()}.${extension}`;
};

const normalizeDirectImage = (image, listingId) => {
  if (!image?.key || !String(image.key).startsWith(`${VEHICLE_IMAGE_UPLOAD_FOLDER}/${listingId}/`)) {
    throw ApiError(400, "Invalid image upload key");
  }

  return {
    key: image.key,
    url: buildStoragePublicUrl(image.key),
  };
};

const validateBrochureUploadRequest = ({ contentType, fileSize }) => {
  if (!ALLOWED_BROCHURE_TYPES.includes(contentType)) {
    throw ApiError(400, "Only PDF brochures are allowed");
  }

  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw ApiError(400, "Brochure file size is required");
  }

  if (fileSize > MAX_BROCHURE_UPLOAD_SIZE_BYTES) {
    throw ApiError(400, "Brochure must be 20MB or smaller");
  }
};

const normalizeDirectBrochure = (brochure, listingId) => {
  if (
    !brochure?.key ||
    !String(brochure.key).startsWith(`${VEHICLE_BROCHURE_UPLOAD_FOLDER}/${listingId}/`)
  ) {
    throw ApiError(400, "Invalid brochure upload key");
  }

  return {
    key: brochure.key,
    url: buildStoragePublicUrl(brochure.key),
  };
};

export const startListingImageDirectUploadService = async (
  listingId,
  userId,
  { fileName, contentType, fileSize }
) => {
  await findImageUploadListingOrFail(listingId, userId);
  validateImageUploadRequest({ contentType, fileSize });

  const key = buildImageUploadKey({ listingId, fileName });
  const uploadUrl = await getDirectPutUploadUrl({
    key,
    contentType,
  });

  return {
    uploadUrl,
    key,
    url: buildStoragePublicUrl(key),
    expiresIn: 900,
  };
};

export const startListingBrochureDirectUploadService = async (
  listingId,
  userId,
  { fileName, contentType, fileSize }
) => {
  const listing = await findImageUploadListingOrFail(listingId, userId);
  const isSpecialNumber = await isSpecialNumberCategory(listing.category);

  if (isSpecialNumber) {
    throw ApiError(400, "Brochure is not available for this category");
  }

  validateBrochureUploadRequest({ contentType, fileSize });

  const key = buildBrochureUploadKey({ listingId, fileName });
  const uploadUrl = await getDirectPutUploadUrl({
    key,
    contentType,
  });

  return {
    uploadUrl,
    key,
    url: buildStoragePublicUrl(key),
    expiresIn: 900,
  };
};

export const completeListingImageDirectUploadService = async (
  listingId,
  userId,
  { featuredImage, images = [], secondaryImages = [], brochure, removedImageKeys = [] }
) => {
  const listing = await findImageUploadListingOrFail(listingId, userId);
  const maxPhotos = listing.planLimitsSnapshot.maxPhotosSnapshot;
  const formType = await getMediaCategoryFormType(listing.category);
  const isSpecialNumber = formType === "SPECIAL_NUMBER";
  const primaryPhotoLimit = getPrimaryGalleryLimit(maxPhotos, formType);
  const secondaryPhotoLimit = formType === "CARAVAN" ? CARAVAN_GALLERY_IMAGE_LIMIT : null;

  const remainingExistingImages = (listing.media.images || []).filter(
    (image) => !removedImageKeys.includes(image.key)
  );
  const newImagesOnly = (incoming, existing) => {
    const keys = new Set(existing.map((image) => image.key));
    return incoming.map((image) => normalizeDirectImage(image, listingId)).filter((image) => {
      if (keys.has(image.key)) return false;
      keys.add(image.key);
      return true;
    });
  };
  // Completing an already-uploaded batch after a lost response must not append
  // the same S3 keys again or consume gallery capacity twice.
  const uploadedImages = await optimizeListingImagesBestEffort(
    newImagesOnly(images, remainingExistingImages)
  );
  const uploadedSecondaryImages = await optimizeListingImagesBestEffort(
    newImagesOnly(secondaryImages, listing.media.secondaryImages || [])
  );
  const totalImagesAfterSave = remainingExistingImages.length + uploadedImages.length;

  enforceGalleryLimit({
    total: totalImagesAfterSave,
    limit: primaryPhotoLimit,
    label: "photos",
    planName: listing.planLimitsSnapshot.planNameSnapshot,
  });

  enforceGalleryLimit({
    total: (listing.media.secondaryImages || []).length + uploadedSecondaryImages.length,
    limit: secondaryPhotoLimit,
    label: "interior photos",
  });

  if (featuredImage) {
    const normalizedFeatured = normalizeDirectImage(featuredImage, listingId);
    const existingFeaturedKey = listing.media.featuredImage?.key;
    const uploadedFeatured = [...uploadedImages, ...uploadedSecondaryImages]
      .find((image) => image.key === normalizedFeatured.key);
    listing.media.featuredImage = existingFeaturedKey === normalizedFeatured.key
      ? listing.media.featuredImage
      : uploadedFeatured || await optimizeListingImageBestEffort(normalizedFeatured);
  }

  listing.media.images = [...remainingExistingImages, ...uploadedImages];
  listing.media.secondaryImages = [
    ...(listing.media.secondaryImages || []),
    ...uploadedSecondaryImages,
  ];

  if (isSpecialNumber) {
    listing.media.brochure = undefined;
  } else if (brochure) {
    listing.media.brochure = normalizeDirectBrochure(brochure, listingId);
  }

  listing.markModified("media");

  if (listing.currentStep <= 7) {
    listing.currentStep = 8;
  }

  await listing.save();

  return listing.populate([
    { path: "category", select: "name parentCategory categoryImage vehicleFormType" },
    { path: "vehicleInfo.brand", select: "name brandLogo" },
    { path: "vehicleInfo.catalogModel", select: "name" },
  ]);
};

const validateVideoUploadRequest = ({ contentType, fileSize }) => {
  if (!ALLOWED_VIDEO_TYPES.includes(contentType)) {
    throw ApiError(400, "Only MP4, MOV or WEBM videos are allowed");
  }

  if (!Number.isFinite(fileSize) || fileSize <= 0) {
    throw ApiError(400, "Video file size is required");
  }

  if (fileSize > MAX_VIDEO_UPLOAD_SIZE_BYTES) {
    throw ApiError(400, "Video must be 100MB or smaller");
  }
};

export const startListingVideoMultipartUploadService = async (
  listingId,
  userId,
  { fileName, contentType, fileSize }
) => {
  await findVideoUploadListingOrFail(listingId, userId);
  validateVideoUploadRequest({ contentType, fileSize });

  const key = buildVideoUploadKey({ listingId, fileName });
  const upload = await createMultipartUpload({
    key,
    contentType,
  });

  return {
    ...upload,
    partSize: 8 * 1024 * 1024,
    expiresIn: 900,
  };
};

export const getListingVideoMultipartPartUrlService = async (
  listingId,
  userId,
  { key, uploadId, partNumber }
) => {
  await findVideoUploadListingOrFail(listingId, userId);

  if (!String(key || "").startsWith(`${VEHICLE_VIDEO_UPLOAD_FOLDER}/${listingId}/`)) {
    throw ApiError(400, "Invalid video upload key");
  }

  const uploadUrl = await getMultipartPartUploadUrl({
    key,
    uploadId,
    partNumber,
  });

  return {
    uploadUrl,
    expiresIn: 900,
  };
};

export const completeListingVideoMultipartUploadService = async (
  listingId,
  userId,
  { key, uploadId, parts, fileName, contentType, fileSize }
) => {
  const listing = await findVideoUploadListingOrFail(listingId, userId);
  validateVideoUploadRequest({ contentType, fileSize });

  if (!String(key || "").startsWith(`${VEHICLE_VIDEO_UPLOAD_FOLDER}/${listingId}/`)) {
    throw ApiError(400, "Invalid video upload key");
  }

  if (!Array.isArray(parts) || parts.length === 0) {
    throw ApiError(400, "Uploaded video parts are required");
  }

  const uploadedVideo = await completeMultipartUpload({
    key,
    uploadId,
    parts: [...parts].sort((a, b) => a.partNumber - b.partNumber),
  });

  if (listing.media?.video?.key && listing.media.video.key !== key) {
    await deleteFile(listing.media.video.key).catch((error) => {
      console.error("[completeListingVideoMultipartUploadService: old video cleanup]", error);
    });
  }

  listing.media.video = {
    key: uploadedVideo.key,
    url: uploadedVideo.url || buildStoragePublicUrl(uploadedVideo.key),
    fileName,
  };
  listing.markModified("media");

  await listing.save();

  return listing.populate([
    { path: "category", select: "name parentCategory categoryImage vehicleFormType" },
    { path: "vehicleInfo.brand", select: "name brandLogo" },
    { path: "vehicleInfo.catalogModel", select: "name" },
  ]);
};

export const abortListingVideoMultipartUploadService = async (
  listingId,
  userId,
  { key, uploadId }
) => {
  await findVideoUploadListingOrFail(listingId, userId);

  if (!String(key || "").startsWith(`${VEHICLE_VIDEO_UPLOAD_FOLDER}/${listingId}/`)) {
    throw ApiError(400, "Invalid video upload key");
  }

  await abortMultipartUpload({ key, uploadId });

  return { key };
};

/*
|--------------------------------------------------------------------------
| Save as Draft (explicit button — just persists current progress)
|--------------------------------------------------------------------------
*/
export const saveAsDraftService = async (listingId, userId) => {
  const listing = await findOwnedDraftOrFail(listingId, userId);
  return listing; // Data is already saved per-step; this just confirms/returns state.
};

/*
|--------------------------------------------------------------------------
| Final Submit — validates completeness, consumes quota, transitions status
|--------------------------------------------------------------------------
*/
export const submitListingService = async (listingId, userId) => {
  const session = await mongoose.startSession();
  let submittedListingId = null;
  let exhaustedSubscriptionId = null;

  try {
    session.startTransaction();

    const listing = await VehicleListing.findOne({
      _id: listingId,
      owner: userId,
      isDeleted: false,
    })
      .populate("category", "vehicleFormType")
      .session(session);

    if (!listing) {
      throw ApiError(404, "Listing not found");
    }

    if (listing.status !== "DRAFT") {
      throw ApiError(400, "This listing has already been submitted");
    }

    if (!listing.listingPlanPurchase) {
      const existingPaidPurchase = await ListingPlanPurchase.findOne({
        listing: listing._id,
        user: userId,
        status: "PAID",
      }).session(session);

      if (existingPaidPurchase) {
        listing.subscriptionUsed = null;
        listing.listingPlanPurchase = existingPaidPurchase._id;
        listing.listingSource = LISTING_SOURCES.USER_INDIVIDUAL;
        listing.planLimitsSnapshot = {
          planId: existingPaidPurchase.plan || null,
          planNameSnapshot: existingPaidPurchase.planNameSnapshot,
          listingDurationSnapshot: existingPaidPurchase.listingDurationSnapshot,
          maxPhotosSnapshot: existingPaidPurchase.maxPhotosSnapshot,
          maxVideosSnapshot: existingPaidPurchase.maxVideosSnapshot,
          priceSnapshot: existingPaidPurchase.finalPrice,
          currencySnapshot: existingPaidPurchase.currency || getCurrencyForListingCountry(listing.location?.country),
          basePriceSnapshot: existingPaidPurchase.basePrice,
          vatEnabledSnapshot: Boolean(existingPaidPurchase.vatEnabled),
          vatPercentageSnapshot: existingPaidPurchase.vatPercentage,
          taxNameSnapshot: existingPaidPurchase.taxName || "VAT",
          vatAmountSnapshot: existingPaidPurchase.vatAmount,
          finalPriceSnapshot: existingPaidPurchase.finalPrice,
          hasFeaturedListingSnapshot: Boolean(existingPaidPurchase.hasFeaturedListingSnapshot),
          promotionTypeSnapshot: inferPromotionType(existingPaidPurchase.planNameSnapshot),
        };
        syncListingPromotions(listing);
      }
    }

    // Brand/Model aren't a meaningful concept for every category
    // (e.g. a Special Number plate has no manufacturer) — so this
    // check is skipped for categories whose config doesn't require it.
    const skipsBrandRequirement = listing.category?.vehicleFormType === "SPECIAL_NUMBER";

    const requiredChecks = [
      [listing.category, "Category is required"],
      [listing.listingType, "Listing type is required"],
      [
        listing.subscriptionUsed || listing.listingPlanPurchase || listing.planLimitsSnapshot?.planId,
        "A plan must be selected",
      ],
      [listing.vehicleInfo?.title, "Listing title is required"],
      ...(skipsBrandRequirement
        ? []
        : [[listing.vehicleInfo?.brand || listing.vehicleInfo?.brandOther, "Brand is required"]]),
      [listing.vehicleInfo?.sellerName, "Seller name is required"],
      [listing.vehicleInfo?.mobileNumber, "Mobile number is required"],
      [listing.vehicleInfo?.whatsappNumber, "WhatsApp number is required"],
      [listing.vehicleInfo?.contactEmail, "Contact email is required"],
      [isListingPricingComplete(listing), "Price is required"],
      [listing.location?.country, "Location is required"],
      [listing.media?.featuredImage, "Featured image is required"],
    ];

    for (const [value, message] of requiredChecks) {
      if (!value) {
        throw ApiError(400, message);
      }
    }

    if (listing.listingPlanPurchase) {
      const purchase = await ListingPlanPurchase.findOne({
        _id: listing.listingPlanPurchase,
        user: userId,
        listing: listing._id,
        status: "PAID",
      }).session(session);

      if (!purchase) {
        throw ApiError(400, "Selected listing plan payment was not completed");
      }
    } else if (listing.subscriptionUsed) {
      const subscription = await UserSubscription.findOne({
        _id: listing.subscriptionUsed,
        user: userId,
      }).session(session);

      if (!subscription || subscription.status !== "ACTIVE") {
        throw ApiError(400, "Selected plan is no longer active. Please choose a different plan.");
      }

      const hasQuota =
        subscription.activeListingCountSnapshot === null ||
        subscription.activeListingCountSnapshot === undefined ||
        subscription.listingsUsed < subscription.activeListingCountSnapshot;

      if (!hasQuota) {
        throw ApiError(403, "Selected plan has no remaining listing quota");
      }

      subscription.listingsUsed += 1;

      if (
        subscription.activeListingCountSnapshot !== null &&
        subscription.activeListingCountSnapshot !== undefined &&
        subscription.listingsUsed >= subscription.activeListingCountSnapshot
      ) {
        subscription.status = "EXHAUSTED";
        exhaustedSubscriptionId = subscription._id;
      }

      await subscription.save({ session });
    } else if (listing.planLimitsSnapshot?.planId) {
      const selectedPlan = await SubscriptionPlan.findOne({
        _id: listing.planLimitsSnapshot.planId,
        status: "ACTIVE",
      }).session(session);

      if (!selectedPlan) {
        throw ApiError(400, "Selected plan is no longer active. Please choose a different plan.");
      }

      const user = await assertFreeListingAvailableForSubmit({ userId, session });
      const resolvedSelectedPlan = assertPlanCountryActiveForUser({
        plan: selectedPlan,
        user,
        allowNonBahrainFreeIndividual: true,
      });
      const price = getSubscriptionPlanPriceSnapshot(resolvedSelectedPlan);

      if (price.finalPrice > 0) {
        throw ApiError(400, "Selected listing plan payment was not completed");
      }

      await assertFreeListingLimitAvailable({
        userId,
        user,
        plan: resolvedSelectedPlan,
        session,
      });

      const [freePurchase] = await ListingPlanPurchase.create(
        [
          buildFreeListingPlanPurchasePayload({
            userId,
            listing,
            plan: resolvedSelectedPlan,
            user,
          }),
        ],
        { session },
      );

      listing.listingPlanPurchase = freePurchase._id;
      listing.subscriptionUsed = null;
      listing.listingSource = LISTING_SOURCES.USER_INDIVIDUAL;
    } else {
      throw ApiError(400, "A plan must be selected");
    }

    for (const addOn of listing.addOns) {
      const addOnSubscription = await UserSubscription.findOne({
        _id: addOn.subscriptionId,
        user: userId,
        status: "ACTIVE",
      }).session(session);

      if (addOnSubscription) {
        addOnSubscription.status = "EXHAUSTED";
        await addOnSubscription.save({ session });
      }
    }

    listing.status = "PENDING_REVIEW";
    listing.submittedAt = new Date();
    listing.currentStep = 11;
    syncListingPromotions(listing);

    await listing.save({ session });

    await session.commitTransaction();

    submittedListingId = listing._id;

    await notifySafely(
      () => sendListingSubmittedNotification({ listingId: submittedListingId }),
      "notification:listings:submitted"
    );

    if (exhaustedSubscriptionId) {
      await notifySafely(
        () =>
          sendListingLimitReachedNotification({
            subscriptionId: exhaustedSubscriptionId,
          }),
        "notification:subscriptions:listing-limit"
      );
    }

    return listing;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const resubmitListingService = async (listingId, userId) => {
  const session = await mongoose.startSession();
  let submittedListingId = null;
  let exhaustedSubscriptionId = null;

  try {
    session.startTransaction();

    const listing = await VehicleListing.findOne({
      _id: listingId,
      owner: userId,
      isDeleted: false,
    })
      .populate("category", "vehicleFormType")
      .session(session);

    if (!listing) {
      throw ApiError(404, "Listing not found");
    }

    if (listing.status !== "REJECTED") {
      throw ApiError(400, "Only rejected listings can be resubmitted");
    }

    const skipsBrandRequirement = listing.category?.vehicleFormType === "SPECIAL_NUMBER";
    const requiredChecks = [
      [listing.category, "Category is required"],
      [listing.listingType, "Listing type is required"],
      [
        listing.subscriptionUsed || listing.listingPlanPurchase || listing.planLimitsSnapshot?.planId,
        "A plan must be selected",
      ],
      [listing.vehicleInfo?.title, "Listing title is required"],
      ...(skipsBrandRequirement
        ? []
        : [[listing.vehicleInfo?.brand || listing.vehicleInfo?.brandOther, "Brand is required"]]),
      [listing.vehicleInfo?.sellerName, "Seller name is required"],
      [listing.vehicleInfo?.mobileNumber, "Mobile number is required"],
      [listing.vehicleInfo?.whatsappNumber, "WhatsApp number is required"],
      [listing.vehicleInfo?.contactEmail, "Contact email is required"],
      [isListingPricingComplete(listing), "Price is required"],
      [listing.location?.country, "Location is required"],
      [listing.media?.featuredImage, "Featured image is required"],
    ];

    for (const [value, message] of requiredChecks) {
      if (!value) {
        throw ApiError(400, message);
      }
    }

    const requiredPaymentAmount = Number(
      listing.planLimitsSnapshot?.finalPriceSnapshot ??
        listing.planLimitsSnapshot?.priceSnapshot ??
        0
    );

    if (listing.listingPlanPurchase) {
      const purchase = await ListingPlanPurchase.findOne({
        _id: listing.listingPlanPurchase,
        user: userId,
        listing: listing._id,
        status: "PAID",
      }).session(session);

      if (!purchase && (listing.resubmissionPaymentRequired || requiredPaymentAmount > 0)) {
        throw ApiError(400, "Please complete payment before resubmitting this listing");
      }
    } else if (listing.subscriptionUsed) {
      const subscription = await UserSubscription.findOne({
        _id: listing.subscriptionUsed,
        user: userId,
      }).session(session);

      if (!subscription || subscription.status !== "ACTIVE") {
        throw ApiError(400, "Selected plan is no longer active. Please choose a different plan.");
      }

      if (listing.isBulkListing) {
        if (subscription.expiresAt && new Date(subscription.expiresAt) <= new Date()) {
          throw ApiError(400, "Your bulk package has expired");
        }

        const sourceContext = await getBulkListingSourceContext(userId, subscription._id, subscription);
        const maxListings = subscription.activeListingCountSnapshot;
        const pendingCount = await VehicleListing.countDocuments({
          owner: userId,
          subscriptionUsed: subscription._id,
          isBulkListing: true,
          listingSource: sourceContext.listingSource,
          status: "PENDING_REVIEW",
          isDeleted: false,
        }).session(session);
        const hasQuota =
          maxListings === null ||
          maxListings === undefined ||
          subscription.listingsUsed + pendingCount < maxListings;

        if (!hasQuota) {
          throw ApiError(403, "Selected plan has no remaining listing quota");
        }

        listing.listingSource = sourceContext.listingSource;
        listing.dealer = sourceContext.dealerId;
        listing.dealerSubscriptionUsed = sourceContext.dealerSubscriptionId;
      } else {
        const hasQuota =
          subscription.activeListingCountSnapshot === null ||
          subscription.activeListingCountSnapshot === undefined ||
          subscription.listingsUsed < subscription.activeListingCountSnapshot;

        if (!hasQuota) {
          throw ApiError(403, "Selected plan has no remaining listing quota");
        }

        subscription.listingsUsed += 1;

        if (
          subscription.activeListingCountSnapshot !== null &&
          subscription.activeListingCountSnapshot !== undefined &&
          subscription.listingsUsed >= subscription.activeListingCountSnapshot
        ) {
          subscription.status = "EXHAUSTED";
          exhaustedSubscriptionId = subscription._id;
        }

        await subscription.save({ session });
      }
    } else if (listing.planLimitsSnapshot?.planId) {
      if (listing.resubmissionPaymentRequired || requiredPaymentAmount > 0) {
        throw ApiError(400, "Please complete payment before resubmitting this listing");
      }
    } else {
      throw ApiError(400, "A plan must be selected");
    }

    await consumeListingAddOns({ listing, userId, session });

    listing.status = "PENDING_REVIEW";
    listing.rejectionReason = null;
    listing.rejectionReasonCategory = null;
    listing.resubmissionPaymentRequired = false;
    listing.submittedAt = new Date();
    listing.currentStep = 11;
    syncListingPromotions(listing);

    await listing.save({ session });
    await session.commitTransaction();

    submittedListingId = listing._id;

    await notifySafely(
      () => sendListingSubmittedNotification({ listingId: submittedListingId }),
      "notification:listings:resubmitted"
    );

    if (exhaustedSubscriptionId) {
      await notifySafely(
        () =>
          sendListingLimitReachedNotification({
            subscriptionId: exhaustedSubscriptionId,
          }),
        "notification:subscriptions:listing-limit"
      );
    }

    return VehicleListing.findById(listing._id)
      .populate("category", "name parentCategory categoryImage vehicleFormType")
      .populate("vehicleInfo.brand", "name brandLogo")
      .populate("vehicleInfo.catalogModel", "name");
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const renewDealerExpiredListingService = async (listingId, userId) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();
    const listing = await VehicleListing.findOne({
      _id: listingId,
      owner: userId,
      isDeleted: false,
      listingSource: LISTING_SOURCES.DEALER_BUSINESS,
      status: "EXPIRED",
    }).session(session);

    if (!listing) {
      throw ApiError(404, "Expired dealer listing not found");
    }

    const dealer = await Dealer.findOne({
      user: userId,
      status: "APPROVED",
      isDeleted: { $ne: true },
    }).select("_id subscription business.businessSubscriptionRef").session(session);

    if (!dealer?.subscription || !dealer?.business?.businessSubscriptionRef) {
      throw ApiError(400, "Active dealer package is required to renew this listing");
    }

    const dealerSubscription = await DealerSubscription.findOne({
      _id: dealer.subscription,
      dealer: dealer._id,
      status: "ACTIVE",
      $or: [{ endDate: null }, { endDate: { $gt: new Date() } }],
    }).session(session);

    if (!dealerSubscription) {
      throw ApiError(400, "Dealer package is not active");
    }

    const cycleEndDate = getDealerSubscriptionCycleEndDate(dealerSubscription);

    const now = new Date();
    if (!cycleEndDate || cycleEndDate <= now) {
      throw ApiError(400, "Current dealer package cycle has ended");
    }

    const subscription = await UserSubscription.findOne({
      _id: dealer.business.businessSubscriptionRef,
      user: userId,
      dealer: dealer._id,
      dealerSubscription: dealerSubscription._id,
      subscriptionSource: USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS,
      category: "BULK_LISTING",
      status: "ACTIVE",
    }).session(session);

    if (!subscription) {
      throw ApiError(400, "Dealer listing quota is not active");
    }

    const maxListings = subscription.activeListingCountSnapshot;
    const pendingCount = await VehicleListing.countDocuments({
      owner: userId,
      dealer: dealer._id,
      dealerSubscriptionUsed: dealerSubscription._id,
      listingSource: LISTING_SOURCES.DEALER_BUSINESS,
      status: "PENDING_REVIEW",
      isDeleted: false,
    }).session(session);

    const hasQuota =
      maxListings === null ||
      maxListings === undefined ||
      subscription.listingsUsed + pendingCount < maxListings;

    if (!hasQuota) {
      throw ApiError(403, "Your current dealer cycle has no remaining listing quota");
    }

    listing.dealer = dealer._id;
    listing.subscriptionUsed = subscription._id;
    listing.dealerSubscriptionUsed = dealerSubscription._id;
    listing.isActive = true;
    listing.submittedAt = now;
    listing.currentStep = 11;
    await publishDealerBusinessListing(listing, subscription, cycleEndDate, now, session);
    syncListingPromotions(listing);

    await listing.save({ session });
    await session.commitTransaction();
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    await session.endSession();
  }

  return VehicleListing.findById(listingId)
    .populate("category", "name parentCategory categoryImage vehicleFormType")
    .populate("vehicleInfo.brand", "name brandLogo")
    .populate("vehicleInfo.catalogModel", "name")
    .populate("owner", "fullName email phone countryCode accountType dealerProfile");
};

/*
|--------------------------------------------------------------------------
| Delete a draft (before submission only)
|--------------------------------------------------------------------------
*/
export const deleteDraftListingService = async (listingId, userId) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    owner: userId,
    isDeleted: false,
  });

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  if (!["DRAFT", "PENDING_REVIEW", "PUBLISHED", "REJECTED"].includes(listing.status)) {
    throw ApiError(400, "This listing cannot be deleted");
  }

  if (listing.status === "PENDING_REVIEW" && listing.subscriptionUsed && !listing.isBulkListing) {
    const subscription = await UserSubscription.findById(listing.subscriptionUsed);

    if (subscription && subscription.listingsUsed > 0) {
      subscription.listingsUsed -= 1;

      if (subscription.status === "EXHAUSTED") {
        subscription.status = "ACTIVE";
      }

      await subscription.save();
    }
  }

  listing.isDeleted = true;
  await listing.save();

  return null;
};

export const toggleListingActiveService = async (listingId, userId) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    owner: userId,
    isDeleted: false,
  });

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  if (listing.status !== "PUBLISHED") {
    throw ApiError(400, "Only published listings can be activated or deactivated");
  }

  listing.isActive = !listing.isActive;

  await listing.save();

  return listing;
};

export const toggleListingSoldService = async (listingId, userId) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    owner: userId,
    isDeleted: false,
  });

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  if (listing.status !== "PUBLISHED") {
    throw ApiError(400, "Only published listings can be marked as sold");
  }

  listing.isSold = !listing.isSold;
  listing.soldAt = listing.isSold ? new Date() : null;

  await listing.save();

  if (listing.isSold) {
    await notifySafely(
      () =>
        sendNotificationToUser({
          userId,
          type: "LISTING_MARKED_SOLD",
          title: "Listing marked as sold",
          body: `${
            listing.vehicleInfo?.title || "Your listing"
          } has been marked as sold.`,
          link: "/profile/my-listings",
          data: {
            listingId: listing._id,
            publicListingId: listing.listingId,
          },
        }),
      "notification:listings:sold"
    );
  }

  return listing;
};

/*
|--------------------------------------------------------------------------
| Bulk Listing Session
|--------------------------------------------------------------------------
*/

const getBulkListingSourceContext = async (userId, subscriptionId, subscription = null) => {
  const dealer = await Dealer.findOne({
    user: userId,
    status: "APPROVED",
    isDeleted: { $ne: true },
    "business.businessSubscriptionRef": subscriptionId,
  }).select("_id subscription business.businessSubscriptionRef");

  const isDealerBusiness =
    Boolean(dealer) ||
    subscription?.subscriptionSource === USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS;

  return {
    listingSource: isDealerBusiness
      ? LISTING_SOURCES.DEALER_BUSINESS
      : LISTING_SOURCES.USER_BULK,
    dealerId: dealer?._id || subscription?.dealer || null,
    dealerSubscriptionId: dealer?.subscription || subscription?.dealerSubscription || null,
  };
};

// Eligibility comes from the saved business listing and server-owned profile /
// subscription relationships, never a client-supplied role or origin header.
const publishDealerBusinessDraft = async (listing, userId, subscription, session) => {
  if (
    listing.listingSource !== LISTING_SOURCES.DEALER_BUSINESS ||
    subscription.subscriptionSource !== USER_SUBSCRIPTION_SOURCES.DEALER_BUSINESS
  ) return false;

  const dealer = await Dealer.findOne({
    _id: listing.dealer,
    user: userId,
    status: "APPROVED",
    isDeleted: { $ne: true },
    "business.businessSubscriptionRef": subscription._id,
    subscription: listing.dealerSubscriptionUsed,
  }).session(session);
  if (!dealer || String(subscription.user) !== String(userId) ||
      String(subscription.dealer) !== String(dealer._id) ||
      String(subscription.dealerSubscription) !== String(dealer.subscription)) {
    throw ApiError(403, "An approved dealer business profile and its linked plan are required to publish");
  }
  const dealerSubscription = await DealerSubscription.findOne({
    _id: dealer.subscription,
    dealer: dealer._id,
    status: "ACTIVE",
  }).session(session);
  const now = new Date();
  const cycleEnd = getDealerSubscriptionCycleEndDate(dealerSubscription);
  if (!dealerSubscription || !cycleEnd || cycleEnd <= now) {
    throw ApiError(400, "Your dealer package cycle is no longer active");
  }

  await publishDealerBusinessListing(listing, subscription, cycleEnd, now, session);
  return true;
};

const publishDealerBusinessListing = async (listing, subscription, cycleEnd, now, session) => {
  // Same activation, usage and expiry rules as admin approval. Both writes are
  // in the submission transaction, including concurrent attempts at the last slot.
  const durationDays = getListingDurationDaysFromSnapshot(listing);
  if (!subscription.activatedAt) {
    const validityDays = subscription.validityDaysSnapshot || durationDays || 30;
    subscription.activatedAt = now;
    subscription.expiresAt = new Date(now.getTime() + validityDays * 86400000);
    subscription.firstApprovedListing = listing._id;
  }
  subscription.listingsUsed += 1;
  const max = subscription.activeListingCountSnapshot;
  if (max !== null && max !== undefined && subscription.listingsUsed >= max) subscription.status = "EXHAUSTED";
  await subscription.save({ session });
  listing.status = "PUBLISHED";
  listing.publishedAt = now;
  listing.savedDraftInputs = undefined;
  listing.expiresAt = cycleEnd;
  listing.rejectionReason = null;
  listing.rejectionReasonCategory = null;
  listing.resubmissionPaymentRequired = false;
};

const getBulkBumpAddOnUsage = async ({ userId, subscription, subscriptionId, listingSource }) => {
  const addOnQuery = {
    user: userId,
    category: "BULK_LISTING",
    isAddOn: true,
    status: { $in: ["ACTIVE", "EXHAUSTED"] },
    $or: [
      { promotionTypeSnapshot: PROMOTION_TYPES.BUMP_TO_TOP },
      { planNameSnapshot: bumpAddOnRegex },
    ],
  };

  if (subscription?.paymentIntent) {
    addOnQuery.paymentIntent = subscription.paymentIntent;
  }

  const [addOnSubscription, selectedDraftCount] = await Promise.all([
    subscription
      ? UserSubscription.findOne(addOnQuery)
          .sort({ purchasedAt: -1 })
          .select("_id status activeListingCountSnapshot listingsUsed planNameSnapshot promotionTypeSnapshot")
          .lean()
      : null,
    VehicleListing.countDocuments({
      owner: userId,
      subscriptionUsed: subscriptionId,
      isBulkListing: true,
      listingSource,
      "bumpToTop.isActive": true,
      status: "DRAFT",
      isDeleted: false,
    }),
  ]);

  const limit = addOnSubscription?.activeListingCountSnapshot ?? null;
  const used = addOnSubscription?.listingsUsed || 0;
  const selected = selectedDraftCount || 0;
  const totalChosen = used + selected;

  return {
    subscriptionId: addOnSubscription?._id || null,
    status: addOnSubscription?.status || null,
    limit,
    used,
    selected,
    totalChosen,
    remaining:
      limit === null || limit === undefined
        ? null
        : Math.max(limit - totalChosen, 0),
  };
};

const getBulkQuotaInfo = async (userId, subscriptionId) => {
  let subscription = await UserSubscription.findOne({
    _id: subscriptionId,
    user: userId,
    status: { $in: ["ACTIVE", "EXHAUSTED"] },
  });
  let pendingPlan = null;

  if (!subscription) {
    pendingPlan = await SubscriptionPlan.findOne({
      _id: subscriptionId,
      category: "BULK_LISTING",
      status: "ACTIVE",
      isAddOn: { $ne: true },
    });

    if (!pendingPlan) {
      throw ApiError(404, "Selected bulk plan is not active or not found");
    }
  }

  const sourceContext = await getBulkListingSourceContext(userId, subscriptionId, subscription);
  const isExpired = subscription?.expiresAt && new Date(subscription.expiresAt) <= new Date();

  const [draftCount, pendingReviewCount, selectedBumpCount, bumpToTopUsage] = await Promise.all([
    VehicleListing.countDocuments({
      owner: userId,
      subscriptionUsed: subscriptionId,
      isBulkListing: true,
      listingSource: sourceContext.listingSource,
      status: "DRAFT",
      isDeleted: false,
    }),
    VehicleListing.countDocuments({
      owner: userId,
      subscriptionUsed: subscriptionId,
      isBulkListing: true,
      listingSource: sourceContext.listingSource,
      status: "PENDING_REVIEW",
      isDeleted: false,
    }),
    VehicleListing.countDocuments({
      owner: userId,
      subscriptionUsed: subscriptionId,
      isBulkListing: true,
      listingSource: sourceContext.listingSource,
      "bumpToTop.isActive": true,
      status: { $in: ["DRAFT", "PENDING_REVIEW"] },
      isDeleted: false,
    }),
    getBulkBumpAddOnUsage({
      userId,
      subscription,
      subscriptionId,
      listingSource: sourceContext.listingSource,
    }),
  ]);
  const reservedCount = draftCount + pendingReviewCount;

  const maxListings = subscription
    ? subscription.activeListingCountSnapshot
    : pendingPlan.activeListingCount;
  const alreadyUsed = subscription ? subscription.listingsUsed : 0;
  const planName = subscription
    ? subscription.planNameSnapshot
    : pendingPlan.planName;

  const remaining =
    isExpired || subscription?.status === "EXHAUSTED"
      ? 0
      : maxListings === null || maxListings === undefined
        ? null
        : Math.max(maxListings - alreadyUsed - reservedCount, 0);

  return {
    subscription,
    pendingPlan,
    maxListings,
    planName,
    alreadyUsed,
    draftCount,
    pendingReviewCount,
    reservedCount,
    selectedBumpCount,
    remaining,
    activatedAt: subscription?.activatedAt || null,
    expiresAt: subscription?.expiresAt || null,
    ...sourceContext,
  };
};

const findDraftByRequestKey = (userId, draftRequestKey) => {
  const key = String(draftRequestKey || "").trim();

  if (!key) return null;

  return VehicleListing.findOne({
    owner: userId,
    draftRequestKey: key,
    status: "DRAFT",
    isDeleted: false,
  });
};

const isDuplicateKeyError = (error) => error?.code === 11000;

const getBulkDraftPlanSnapshot = (subscription, pendingPlan) => {
  const planSource = subscription || pendingPlan;
  return {
    planId: subscription?.plan || pendingPlan._id,
    planNameSnapshot: planSource.planNameSnapshot || planSource.planName,
    listingDurationSnapshot: planSource.listingDurationSnapshot || planSource.listingDuration,
    maxPhotosSnapshot: planSource.maxPhotosSnapshot ?? planSource.maxPhotos,
    maxVideosSnapshot: planSource.maxVideosSnapshot ?? planSource.maxVideos,
    priceSnapshot: subscription?.pricePaid ?? getSubscriptionPlanPriceSnapshot(pendingPlan).finalPrice,
    promotionTypeSnapshot: planSource.promotionTypeSnapshot || planSource.promotionType || PROMOTION_TYPES.NONE,
  };
};

// Read-only initialization: opening or refreshing the form reserves no slot and
// creates no listing. Creation still rechecks the same quota when the user saves.
export const getBulkListingFormService = async (userId, subscriptionId) => {
  const quota = await getBulkQuotaInfo(userId, subscriptionId);
  if (quota.remaining !== null && quota.remaining <= 0) {
    throw ApiError(403, "No remaining listing slots on this plan. Continue as an individual listing or upgrade your plan.");
  }
  return {
    status: "DRAFT",
    currentStep: 1,
    isBulkListing: true,
    listingSource: quota.listingSource,
    subscriptionUsed: subscriptionId,
    planLimitsSnapshot: getBulkDraftPlanSnapshot(quota.subscription, quota.pendingPlan),
    vehicleInfo: {}, specs: {}, features: {}, location: {}, pricing: {}, media: {},
  };
};

export const createBulkDraftListingService = async (userId, subscriptionId, draftRequestKey = "") => {
  const normalizedDraftRequestKey = String(draftRequestKey || "").trim();
  const existingDraft = await findDraftByRequestKey(userId, normalizedDraftRequestKey);

  if (existingDraft) {
    return existingDraft;
  }

  const {
    subscription,
    pendingPlan,
    remaining,
    listingSource,
    dealerId,
    dealerSubscriptionId,
  } = await getBulkQuotaInfo(userId, subscriptionId);

  if (remaining !== null && remaining <= 0) {
    throw ApiError(
      403,
      "No remaining listing slots on this plan. Continue as an individual listing or upgrade your plan."
    );
  }

  let listingId = generateListingId();
  let attempts = 0;
  while ((await VehicleListing.exists({ listingId })) && attempts < 5) {
    listingId = generateListingId();
    attempts += 1;
  }

  let listing;

  try {
    listing = await VehicleListing.create({
      owner: userId,
      listingId,
      status: "DRAFT",
      currentStep: 4,
      draftRequestKey: normalizedDraftRequestKey,
      isBulkListing: true,
      listingSource,
      dealer: dealerId,
      dealerSubscriptionUsed: dealerSubscriptionId,
      subscriptionUsed: subscription?._id || pendingPlan._id,
      planLimitsSnapshot: getBulkDraftPlanSnapshot(subscription, pendingPlan),
    });
  } catch (error) {
    const draft = await findDraftByRequestKey(userId, normalizedDraftRequestKey);

    if (isDuplicateKeyError(error) && draft) {
      return draft;
    }

    throw error;
  }

  return listing;
};

export const getBulkSessionListingsService = async (userId, subscriptionId) => {
  const quotaInfo = await getBulkQuotaInfo(userId, subscriptionId);

  const listings = await VehicleListing.aggregate([
    {
      $match: {
        owner: new mongoose.Types.ObjectId(userId),
        subscriptionUsed: new mongoose.Types.ObjectId(subscriptionId),
        isBulkListing: true,
        listingSource: quotaInfo.listingSource,
        status: "DRAFT",
        isDeleted: false,
      },
    },
    { $sort: { createdAt: -1 } },
    {
      $lookup: {
        from: Category.collection.name,
        localField: "category",
        foreignField: "_id",
        as: "category",
        pipeline: [
          {
            $project: {
              name: 1,
              parentCategory: 1,
              categoryImage: 1,
              vehicleFormType: 1,
            },
          },
        ],
      },
    },
    {
      $lookup: {
        from: Brand.collection.name,
        localField: "vehicleInfo.brand",
        foreignField: "_id",
        as: "brand",
        pipeline: [{ $project: { name: 1, brandLogo: 1 } }],
      },
    },
    {
      $lookup: {
        from: CatalogModel.collection.name,
        localField: "vehicleInfo.catalogModel",
        foreignField: "_id",
        as: "catalogModel",
        pipeline: [{ $project: { name: 1 } }],
      },
    },
    { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$brand", preserveNullAndEmptyArrays: true } },
    { $unwind: { path: "$catalogModel", preserveNullAndEmptyArrays: true } },
    {
      $set: {
        "vehicleInfo.brand": "$brand",
        "vehicleInfo.catalogModel": "$catalogModel",
      },
    },
    {
      $project: {
        listingId: 1,
        category: 1,
        listingType: 1,
        condition: 1,
        vehicleInfo: 1,
        specs: 1,
        features: 1,
        pricing: 1,
        location: 1,
        media: 1,
        status: 1,
        isActive: 1,
        isBulkListing: 1,
        listingSource: 1,
        dealer: 1,
        dealerSubscriptionUsed: 1,
        currentStep: 1,
        subscriptionUsed: 1,
        bumpToTop: 1,
        promotions: 1,
        rejectionReason: 1,
        createdAt: 1,
        updatedAt: 1,
      },
    },
  ]);

  return {
    listings,
    maxListings: quotaInfo.maxListings,
    planName: quotaInfo.planName,
    alreadyUsed: quotaInfo.alreadyUsed,
    draftCount: quotaInfo.draftCount,
    pendingReviewCount: quotaInfo.pendingReviewCount,
    reservedCount: quotaInfo.reservedCount,
    selectedBumpCount: quotaInfo.selectedBumpCount,
    remaining: quotaInfo.remaining,
    activatedAt: quotaInfo.activatedAt,
    expiresAt: quotaInfo.expiresAt,
  };
};

const validateBulkDraftForSubmit = (draft) => {
  if (!draft.vehicleInfo?.title) {
    throw ApiError(
      400,
      `Draft listing #${draft.listingId} is missing a listing title. Please complete or delete it before submitting.`
    );
  }
  if (!isListingPricingComplete(draft)) {
    throw ApiError(400, `"${draft.vehicleInfo.title}" is missing a price`);
  }
  if (!draft.media?.featuredImage) {
    throw ApiError(400, `"${draft.vehicleInfo.title}" is missing a featured image`);
  }
  if (!draft.location?.country) {
    throw ApiError(400, `"${draft.vehicleInfo.title}" is missing a location`);
  }
};

const resolveBulkBumpAddOnSubscription = async ({ userId, subscription, session }) => {
  const query = {
    user: userId,
    status: "ACTIVE",
    isAddOn: true,
    category: "BULK_LISTING",
    promotionTypeSnapshot: PROMOTION_TYPES.BUMP_TO_TOP,
  };

  if (subscription.paymentIntent) {
    query.paymentIntent = subscription.paymentIntent;
  }

  return UserSubscription.findOne(query).session(session);
};

const consumeBulkBumpSelections = async ({ userId, subscription, drafts, session }) => {
  const selectedDrafts = drafts.filter((draft) => draft.bumpToTop?.isActive);

  if (!selectedDrafts.length) {
    return null;
  }

  const addOnSubscription = await resolveBulkBumpAddOnSubscription({
    userId,
    subscription,
    session,
  });

  if (!addOnSubscription || !isBumpToTopPromotionType(addOnSubscription)) {
    throw ApiError(400, "Bump to Top add-on is not active for this bulk package");
  }

  const maxUses = addOnSubscription.activeListingCountSnapshot;
  const remaining =
    maxUses === null || maxUses === undefined
      ? selectedDrafts.length
      : maxUses - addOnSubscription.listingsUsed;

  if (remaining < selectedDrafts.length) {
    throw ApiError(403, "This Bump to Top add-on has already been used on its allowed number of listings");
  }

  addOnSubscription.listingsUsed += selectedDrafts.length;
  if (maxUses !== null && maxUses !== undefined && addOnSubscription.listingsUsed >= maxUses) {
    addOnSubscription.status = "EXHAUSTED";
  }
  await addOnSubscription.save({ session });

  selectedDrafts.forEach((draft) => {
    draft.bumpToTop = {
      isActive: true,
      subscriptionId: addOnSubscription._id,
      activatedAt: new Date(),
    };
  });

  return addOnSubscription;
};

export const submitBulkSessionService = async (userId, subscriptionId) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const subscription = await UserSubscription.findOne({
      _id: subscriptionId,
      user: userId,
    }).session(session);

    if (!subscription || subscription.status !== "ACTIVE") {
      throw ApiError(400, "Selected plan is no longer active");
    }

    if (subscription.expiresAt && new Date(subscription.expiresAt) <= new Date()) {
      throw ApiError(400, "Selected bulk package has expired");
    }

    const sourceContext = await getBulkListingSourceContext(userId, subscriptionId, subscription);
    const drafts = await VehicleListing.find({
      owner: userId,
      subscriptionUsed: subscription._id,
      isBulkListing: true,
      listingSource: sourceContext.listingSource,
      status: "DRAFT",
      isDeleted: false,
    }).session(session);

    if (drafts.length === 0) {
      throw ApiError(400, "No draft listings to submit");
    }

    const maxListings = subscription.activeListingCountSnapshot;
    const pendingCount = await VehicleListing.countDocuments({
      owner: userId,
      subscriptionUsed: subscription._id,
      isBulkListing: true,
      listingSource: sourceContext.listingSource,
      status: "PENDING_REVIEW",
      isDeleted: false,
    }).session(session);
    const projectedUsage = subscription.listingsUsed + pendingCount + drafts.length;

    if (maxListings !== null && maxListings !== undefined && projectedUsage > maxListings) {
      throw ApiError(
        403,
        `Your plan allows ${maxListings} listings. You currently have ${subscription.listingsUsed} approved, ${pendingCount} pending and ${drafts.length} drafts, which exceeds the limit.`
      );
    }

    drafts.forEach(validateBulkDraftForSubmit);
    await consumeBulkBumpSelections({
      userId,
      subscription,
      drafts,
      session,
    });

    for (const draft of drafts) {
      draft.status = "PENDING_REVIEW";
      draft.subscriptionUsed = subscription._id;
      draft.listingSource = sourceContext.listingSource;
      draft.dealer = sourceContext.dealerId;
      draft.dealerSubscriptionUsed = sourceContext.dealerSubscriptionId;
      draft.submittedAt = new Date();
      draft.currentStep = 11;
      await publishDealerBusinessDraft(draft, userId, subscription, session);
      syncListingPromotions(draft);

      await draft.save({ session });
    }

    await session.commitTransaction();

    return { submittedCount: drafts.length };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};
export const toggleBumpToTopService = async (
  listingId,
  userId,
  { addOnSubscriptionId = null, addOnPlanId = null } = {}
) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    owner: userId,
    isDeleted: false,
  });

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  if (listing.bumpToTop?.isActive || listing.promotions?.isBumpedToTop) {
    listing.bumpToTop = { isActive: false, subscriptionId: null, activatedAt: null };
    syncListingPromotions(listing);
    await listing.save();
    return listing;
  }

  if (listing.isBulkListing && listing.status === "DRAFT") {
    let maxUses = 2;
    let usedUses = 0;
    let subscriptionForSelection = null;

    if (addOnSubscriptionId) {
      subscriptionForSelection = await UserSubscription.findOne({
        _id: addOnSubscriptionId,
        user: userId,
        status: { $in: ["ACTIVE", "EXHAUSTED"] },
        isAddOn: true,
      });

      if (!subscriptionForSelection || !isBumpToTopPromotionType(subscriptionForSelection)) {
        throw ApiError(404, "Bump to Top add-on not found or not active");
      }

      maxUses = subscriptionForSelection.activeListingCountSnapshot;
      usedUses = subscriptionForSelection.listingsUsed || 0;
    } else {
      const addOnPlan = await SubscriptionPlan.findOne({
        _id: addOnPlanId,
        category: "BULK_LISTING",
        status: "ACTIVE",
        isAddOn: true,
      });

      if (!addOnPlan || !isBumpToTopPromotionType(addOnPlan)) {
        throw ApiError(404, "Bump to Top add-on not found or not active");
      }

      maxUses = addOnPlan.activeListingCount;
    }

    const selectedDraftCount = await VehicleListing.countDocuments({
      _id: { $ne: listing._id },
      owner: userId,
      subscriptionUsed: listing.subscriptionUsed,
      isBulkListing: true,
      status: "DRAFT",
      "bumpToTop.isActive": true,
      isDeleted: false,
    });
    const hasQuota =
      maxUses === null ||
      maxUses === undefined ||
      usedUses + selectedDraftCount < maxUses;

    if (!hasQuota) {
      throw ApiError(403, "This Bump to Top add-on has already been used on its allowed number of listings");
    }

    listing.bumpToTop = {
      isActive: true,
      subscriptionId: subscriptionForSelection?._id || null,
      activatedAt: null,
    };
    syncListingPromotions(listing);
    await listing.save();
    return listing;
  }

  const addOnSubscription = await UserSubscription.findOne({
    _id: addOnSubscriptionId,
    user: userId,
    status: "ACTIVE",
    isAddOn: true,
  });

  if (!addOnSubscription) {
    throw ApiError(404, "Bump to Top add-on not found or not active");
  }

  if (
    inferPromotionType(addOnSubscription.planNameSnapshot, addOnSubscription.promotionTypeSnapshot) !==
    PROMOTION_TYPES.BUMP_TO_TOP
  ) {
    throw ApiError(400, "Selected add-on is not a Bump to Top add-on");
  }

  const maxUses = addOnSubscription.activeListingCountSnapshot;
  const hasQuota =
    maxUses === null || maxUses === undefined || addOnSubscription.listingsUsed < maxUses;

  if (!hasQuota) {
    throw ApiError(403, "This Bump to Top add-on has already been used on its allowed number of listings");
  }

  addOnSubscription.listingsUsed += 1;
  if (maxUses !== null && maxUses !== undefined && addOnSubscription.listingsUsed >= maxUses) {
    addOnSubscription.status = "EXHAUSTED";
  }
  await addOnSubscription.save();

  listing.bumpToTop = {
    isActive: true,
    subscriptionId: addOnSubscription._id,
    activatedAt: new Date(),
  };
  syncListingPromotions(listing);

  await listing.save();

  return listing;
};

export const submitSingleBulkListingService = async (listingId, userId) => {
  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    const listing = await VehicleListing.findOne({
      _id: listingId,
      owner: userId,
      isBulkListing: true,
      status: "DRAFT",
      isDeleted: false,
    }).session(session);

    if (!listing) {
      throw ApiError(404, "Draft listing not found");
    }

    if (!listing.vehicleInfo?.title) {
      throw ApiError(400, "Listing title is required before submitting");
    }
    if (!isListingPricingComplete(listing)) {
      throw ApiError(400, "Price is required before submitting");
    }
    if (!listing.media?.featuredImage) {
      throw ApiError(400, "Featured image is required before submitting");
    }
    if (!listing.location?.country) {
      throw ApiError(400, "Location is required before submitting");
    }

    const subscription = await UserSubscription.findById(listing.subscriptionUsed).session(session);

    if (!subscription || subscription.status !== "ACTIVE") {
      throw ApiError(400, "Your plan is no longer active");
    }

    if (subscription.expiresAt && new Date(subscription.expiresAt) <= new Date()) {
      throw ApiError(400, "Your bulk package has expired");
    }

    const sourceContext = await getBulkListingSourceContext(userId, subscription._id, subscription);
    const maxListings = subscription.activeListingCountSnapshot;
    const pendingCount = await VehicleListing.countDocuments({
      owner: userId,
      subscriptionUsed: subscription._id,
      isBulkListing: true,
      listingSource: sourceContext.listingSource,
      status: "PENDING_REVIEW",
      isDeleted: false,
    }).session(session);
    const hasQuota =
      maxListings === null ||
      maxListings === undefined ||
      subscription.listingsUsed + pendingCount < maxListings;

    if (!hasQuota) {
      throw ApiError(403, "Your plan has no remaining listing quota");
    }

    listing.status = "PENDING_REVIEW";
    listing.listingSource = sourceContext.listingSource;
    listing.dealer = sourceContext.dealerId;
    listing.dealerSubscriptionUsed = sourceContext.dealerSubscriptionId;
    listing.submittedAt = new Date();
    listing.currentStep = 11;
    await publishDealerBusinessDraft(listing, userId, subscription, session);
    syncListingPromotions(listing);

    await listing.save({ session });

    await session.commitTransaction();

    return listing;
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

