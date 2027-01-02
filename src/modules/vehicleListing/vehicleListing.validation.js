import Joi from "joi";
import mongoose from "mongoose";
import { extractObjectIdFromSlug } from "../../utils/seoSlug.js";

const objectId = Joi.string()
  .trim()
  .custom((value, helpers) => {
    if (!mongoose.Types.ObjectId.isValid(value)) {
      return helpers.error("objectId.invalid");
    }
    return value;
  })
  .messages({ "objectId.invalid": "{{#label}} is invalid" });

export const listingMapPreviewSchema = Joi.object({
  mapsLink: Joi.string().trim().max(2048).required(),
  country: Joi.string().trim().max(80).allow(""),
});

export const bulkListingFormParamSchema = Joi.object({ subscriptionId: objectId.required() });

export const savedDraftInputsSchema = Joi.object({
  categoryId: objectId.required(),
  fields: Joi.object().pattern(/^[A-Za-z0-9_]+$/, Joi.any()).required(),
});

const publicSlugObjectId = Joi.string()
  .trim()
  .custom((value, helpers) => {
    const objectIdValue = extractObjectIdFromSlug(value);

    if (!mongoose.Types.ObjectId.isValid(objectIdValue)) {
      return helpers.error("objectId.invalid");
    }

    return objectIdValue;
  })
  .messages({ "objectId.invalid": "{{#label}} is invalid" });

const objectIdValue = (label) =>
  Joi.any()
    .custom((value, helpers) => {
      if (value === undefined || value === null || value === "") {
        return value;
      }

      const candidate =
        typeof value === "object" && value !== null ? value._id || value.id : value;
      const candidateText =
        typeof candidate === "string" ? candidate.trim() : candidate?.toString?.().trim();

      if (
        typeof candidateText !== "string" ||
        !mongoose.Types.ObjectId.isValid(candidateText)
      ) {
        return helpers.message(`${label} must be selected from the list`);
      }

      return candidateText;
    })
    .allow(null, "");

const CAR_FUEL_TYPES = ["Petrol", "Diesel", "Hybrid", "Plug-in Hybrid", "Electric"];
const CAR_TRANSMISSIONS = ["Automatic", "Manual", "CVT", "DCT"];
const CAR_VEHICLE_CLASSES = [
  "Economy", "Compact", "Mid-Size", "Full-Size", "Luxury",
  "Sports", "Supercar", "Muscle", "Classic",
];
const CAR_DOORS = ["2", "4"];
const CAR_SEATS = ["2", "3", "4", "5", "6", "7", "8"];
const CAR_CYLINDERS = ["2", "3", "4", "5", "6", "8", "10", "12", "16"];
const CAR_KEYS = ["1", "2", "3+"];
const CAR_OWNERS = ["single", "multiple"];
const CAR_ACCIDENT_HISTORY = ["No Accident", "Minor", "Major"];
const CAR_SERVICE_HISTORY = ["Full", "Partial", "None"];
const CAR_WARRANTY = ["Manufacturer", "Dealer", "Extended", "None"];
const CAR_PAINT_CONDITION = ["Yes", "Partial", "No"];
const MILEAGE_METRICS = ["KM", "ENGINE_HOURS", "Engine Hours"];
const STEERING_SIDES = ["LEFT", "RIGHT", "Left", "Right"];
const SERVICE_HISTORY_VALUES = [
  ...CAR_SERVICE_HISTORY,
  "Full Service History",
  "Partial Service History",
  "No Service History",
];
const ACCIDENT_HISTORY_VALUES = [
  ...CAR_ACCIDENT_HISTORY,
  "Minor Damage",
  "Major Damage",
];
const PHONE_LENGTH_RULES = {
  "+973": { exact: 8 },
  "+966": { exact: 9 },
  "+971": { exact: 9 },
  "+965": { exact: 8 },
  "+974": { exact: 8 },
  "+968": { exact: 8 },
};

const normalizePhoneContact = (value) => {
  const match = String(value || "").trim().match(/^(\+\d{1,4})\s*(\d{0,15})$/);
  if (!match) return String(value || "").trim();
  return `${match[1]} ${match[2]}`.trim();
};

const phoneContact = (label) =>
  Joi.string()
    .trim()
    .max(40)
    .custom((value, helpers) => {
      const normalized = normalizePhoneContact(value);
      const match = normalized.match(/^(\+\d{1,4})\s+(\d+)$/);

      if (!match) return helpers.message(`${label} must include a valid country code`);

      const [, dialCode, phone] = match;
      const rule = PHONE_LENGTH_RULES[dialCode];

      if (!rule) {
        return helpers.message(`${label} country code must be one of the GCC countries`);
      }
      if (rule?.exact && phone.length !== rule.exact) {
        return helpers.message(`${label} must be ${rule.exact} digits for ${dialCode}`);
      }
      if (rule?.min && (phone.length < rule.min || phone.length > rule.max)) {
        return helpers.message(`${label} must be ${rule.min} to ${rule.max} digits for ${dialCode}`);
      }

      return normalized;
    });

export const vehicleListingIdParamSchema = Joi.object({
  listingId: objectId.required().messages({
    "any.required": "Listing id is required",
  }),
});

export const publicVehicleListingIdParamSchema = Joi.object({
  listingId: publicSlugObjectId.required().messages({
    "any.required": "Listing id is required",
  }),
});

export const dealerRatingSchema = Joi.object({
  rating: Joi.number().min(1).max(5).required().messages({
    "number.min": "Rating must be at least 1",
    "number.max": "Rating cannot be more than 5",
    "any.required": "Rating is required",
  }),
});

export const sellerIdParamSchema = Joi.object({
  sellerId: Joi.alternatives()
    .try(publicSlugObjectId, Joi.string().trim().lowercase().valid("gulfincart"))
    .required()
    .messages({
      "any.required": "Seller id is required",
      "alternatives.match": "Seller id is invalid",
    }),
});

export const stepParamSchema = Joi.object({
  step: Joi.number().integer().min(1).max(11).required().messages({
    "any.required": "Step number is required",
    "number.min": "Invalid step number",
    "number.max": "Invalid step number",
  }),
});

export const listingIdWithStepParamSchema = Joi.object({
  listingId: objectId.required().messages({
    "any.required": "Listing id is required",
  }),
  step: Joi.number().integer().min(1).max(11).required().messages({
    "any.required": "Step number is required",
    "number.min": "Invalid step number",
    "number.max": "Invalid step number",
  }),
});

// Step 1 — Category
export const step1Schema = Joi.object({
  category: objectId.required().messages({
    "any.required": "Category is required",
  }),
});

// Step 2 — Listing Type
export const step2Schema = Joi.object({
  listingType: Joi.string().valid("SALE", "RENT", "AUCTION").required().messages({
    "any.required": "Listing type is required",
    "any.only": "Listing type must be SALE, RENT or AUCTION",
  }),
  // Condition is optional at the schema level — categories without
  // a meaningful "condition" concept (e.g. Special Number plates)
  // simply never send it. Frontend config decides per-category
  // whether the field is shown/required in the UI.
  condition: Joi.string().valid("NEW", "USED", "CERTIFIED").allow(null, ""),
});

// Step 3 — Plan selection
export const step3Schema = Joi.object({
  subscriptionId: objectId,
  listingPlanPurchaseId: objectId,
  planId: objectId,
  addOnSubscriptionIds: Joi.array().items(objectId).max(1).default([]),
  addOnPlanIds: Joi.array().items(objectId).max(1).default([]),
})
  .or("subscriptionId", "listingPlanPurchaseId", "planId")
  .custom((value, helpers) => {
    const totalAddOns =
      (value.addOnSubscriptionIds?.length || 0) + (value.addOnPlanIds?.length || 0);

    if (totalAddOns > 1) {
      return helpers.message("Only one add-on can be selected per listing");
    }

    return value;
  })
  .messages({
    "object.missing": "Please select a plan to continue",
  });

// Step 4 — Vehicle Info
// Category-aware: fields common to every category are validated
// strictly (correct type, no negative numbers, valid enum values).
// .unknown(true) still allows other categories' own fields through
// without rejecting the request — only fields explicitly listed
// below get real validation.
export const step4Schema = Joi.object({
  title: Joi.string().trim().min(3).max(150).messages({
    "string.min": "Title must be at least 3 characters",
  }),
  brand: objectIdValue("Brand"),
  brandOther: Joi.string().trim().max(100).allow("", null),
  catalogModel: objectIdValue("Model"),
  catalogModelOther: Joi.string().trim().max(100).allow("", null),
  variantTrim: Joi.string().trim().max(100).allow("", null),
  variantIsOther: Joi.boolean(),
  manufacturingYear: Joi.number()
    .integer()
    .min(1980)
    .max(new Date().getFullYear() + 1)
    .messages({
      "number.max": "Manufacturing year cannot be in the future",
      "number.min": "Manufacturing year must be 1980 or later",
    }),
  bodyType: Joi.string().trim().allow("", null),
  fuelType: Joi.string().trim().allow("", null),
  transmission: Joi.string().trim().allow("", null),
  engineCapacity: Joi.string().trim().max(20).allow("", null),
  mileage: Joi.number().integer().min(0).max(2000000).allow(null).messages({
    "number.min": "Mileage cannot be negative",
    "number.max": "Mileage value seems too high",
  }),
  mileageNotApplicable: Joi.boolean(),
  caravanTypeOther: Joi.string().trim().max(100).allow("", null),
  exteriorColor: Joi.string().trim().allow("", null),
  interiorColor: Joi.string().trim().allow("", null),
  vinNumber: Joi.string().trim().uppercase().length(17).allow("", null).messages({
    "string.length": "VIN number must be exactly 17 characters",
  }),
  seatUpholstery: Joi.string().trim().max(50).allow("", null),
  registrationExpiry: Joi.date().greater("now").allow(null, "").messages({
    "date.greater": "Registration expiry must be a future date",
  }),
  operatingHours: Joi.number().min(0).allow(null),
  registrationCountry: Joi.string().trim().allow("", null),
  description: Joi.string().trim().max(2000).allow("", null),
  companyName: Joi.string().trim().max(150).allow("", null),
  sellerName: Joi.string().trim().max(150).allow("", null),
  hasLoanOption: Joi.boolean(),
  googleMapLink: Joi.string().trim().uri().allow("", null).messages({
    "string.uri": "Please enter a valid URL",
  }),
  mobileNumber: phoneContact("Mobile number").allow("", null),
  whatsappNumber: phoneContact("WhatsApp number").allow("", null),
  whatsappAvailable: Joi.boolean(),
  contactEmail: Joi.string().trim().email().allow("", null).messages({
    "string.email": "Please enter a valid email address",
  }),
  mileageMetric: Joi.string().valid(...MILEAGE_METRICS).allow("", null),
  plateNumber: Joi.string().trim().max(20).allow("", null),
  plateType: Joi.string().trim().allow("", null),
  plateCategory: Joi.string().trim().allow("", null),
  platePrefix: Joi.string().trim().max(10).allow("", null),
  numberPattern: Joi.string().trim().allow("", null),
  numberOfDigits: Joi.string().trim().allow("", null),
})
  .unknown(true)
  .min(1);

// Step 5 — Specs
export const step5Schema = Joi.object({
  driveType: Joi.string().trim().allow("", null),
  engineType: Joi.string().trim().allow("", null),
  horsepower: Joi.number().integer().min(0).max(5000).allow(null).messages({
    "number.min": "Horsepower cannot be negative",
  }),
  numberOfCylinders: Joi.string().valid(...CAR_CYLINDERS).allow("", null),
  doors: Joi.string().valid(...CAR_DOORS).allow("", null),
  seats: Joi.string().valid(...CAR_SEATS).allow("", null),
  steeringSide: Joi.string().valid(...STEERING_SIDES).allow("", null),
  vehicleClass: Joi.string().trim().valid(...CAR_VEHICLE_CLASSES).allow("", null).messages({
    "any.only": "Invalid vehicle class",
  }),
  operatingWeight: Joi.number().min(0).allow(null),
  payloadCapacity: Joi.number().min(0).allow(null),
  bucketCapacity: Joi.number().min(0).allow(null),
  liftCapacity: Joi.number().min(0).allow(null),
  boomLength: Joi.number().min(0).allow(null),
  maxDiggingDepth: Joi.number().min(0).allow(null),
  maxReach: Joi.number().min(0).allow(null),
  maxLiftingHeight: Joi.number().min(0).allow(null),
  hasWarrantyAvailable: Joi.boolean().allow(null),
  insuranceValid: Joi.boolean().allow(null),
  insuranceIncluded: Joi.boolean().allow(null),
  registrationNumber: Joi.string().trim().max(30).allow("", null),
  previousOwners: Joi.string().trim().allow("", null),
  serviceHistory: Joi.string().valid(...SERVICE_HISTORY_VALUES).allow("", null),
  accidentHistory: Joi.string().valid(...ACCIDENT_HISTORY_VALUES).allow("", null),
  warranty: Joi.string().valid(...CAR_WARRANTY).allow("", null),
  numberOfKeys: Joi.string().valid(...CAR_KEYS).allow("", null),
  isGccSpecs: Joi.boolean().default(false),
  isImported: Joi.boolean().default(false),
  originalPaintCondition: Joi.string().valid(...CAR_PAINT_CONDITION).allow("", null),
}).unknown(true);

// Step 6 — Features
export const step6Schema = Joi.object({
  comfort: Joi.array().items(Joi.string().trim()).default([]),
  safety: Joi.array().items(Joi.string().trim()).default([]),
  exterior: Joi.array().items(Joi.string().trim()).default([]),
  performance: Joi.array().items(Joi.string().trim()).default([]),
}).unknown(true);

// Step 8 — Location
export const step8Schema = Joi.object({
  country: Joi.string().trim().required().messages({ "any.required": "Country is required" }),
  governorate: Joi.string().trim().required().messages({
    "any.required": "Governorate/State is required",
  }),
  city: Joi.string().trim().required().messages({ "any.required": "City/Area is required" }),
  area: Joi.string().trim().allow("", null),
  mapsLink: Joi.string().trim().uri({ scheme: ["http", "https"] }).allow("", null),
  latitude: Joi.number().min(-90).max(90).allow(null),
  longitude: Joi.number().min(-180).max(180).allow(null),
  showPhoneNumber: Joi.boolean().default(true),
  showWhatsappNumber: Joi.boolean().default(true),
});
// Step 9 — Pricing
const rentalPricesSchema = Joi.object({
  daily: Joi.number().min(0).allow(null, ""),
  weekly: Joi.number().min(0).allow(null, ""),
  monthly: Joi.number().min(0).allow(null, ""),
}).default({});

export const step9Schema = Joi.object({
  price: Joi.number().min(0).allow(null, "").messages({
    "number.min": "Price cannot be negative",
  }),
  rentalPrices: rentalPricesSchema,
  currency: Joi.string().trim().uppercase().length(3).allow("", null),
  isNegotiable: Joi.boolean().default(false),
});

export const stepSchemaMap = {
  1: step1Schema,
  2: step2Schema,
  3: step3Schema,
  4: step4Schema,
  5: step5Schema,
  6: step6Schema,
  8: step8Schema,
  9: step9Schema,
};

export const listQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  status: Joi.string().valid(
    "DRAFT",
    "PENDING_REVIEW",
    "PUBLISHED",
    "REJECTED",
    "EXPIRED",
    "SOLD"
  ),
  listingSource: Joi.string().valid(
    "USER_INDIVIDUAL",
    "USER_BULK",
    "DEALER_BUSINESS",
    "ADMIN"
  ),
  activeOnly: Joi.boolean().truthy("true").falsy("false").default(false),
  excludeExpired: Joi.boolean().default(false),
  sellerType: Joi.string().valid("all", "individual", "dealer").default("all"),
  search: Joi.string().trim().allow(""),
  country: Joi.string().trim().max(120).allow(""),
});

const csvText = Joi.string().trim().max(500).allow("");

export const publicListingSearchQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(60).default(12),
  lang: Joi.string().valid("en", "ar").optional(),

  q: Joi.string().trim().max(120).allow(""),
  keyword: Joi.string().trim().max(120).allow(""),
  listing: Joi.string().trim().max(160).allow(""),
  dealer: Joi.string().trim().max(160).allow(""),
  city: Joi.string().trim().max(120).allow(""),
  country: Joi.string().trim().max(120).allow(""),
  selectedCountry: Joi.string().trim().max(120).allow(""),
  countryName: Joi.string().trim().max(120).allow(""),

  category: Joi.string().trim().max(80).allow(""),
  categoryId: objectId.allow("").optional(),
  brand: csvText,
  brandName: Joi.string().trim().max(100).allow(""),
  model: csvText,
  modelName: Joi.string().trim().max(100).allow(""),
  variant: csvText,
  variantName: Joi.string().trim().max(100).allow(""),
  type: csvText,
  bodyType: csvText,
  equipmentType: csvText,
  listingType: csvText,
  condition: csvText,
  sellerType: csvText,
  fuelType: csvText,
  transmission: csvText,
  color: csvText,
  features: csvText,
  seats: csvText,
  seatingCapacity: csvText,
  sleepingCapacity: csvText,
  driveType: csvText,
  driveConfiguration: csvText,
  axle: csvText,
  axleType: csvText,
  plateType: csvText,
  plateCategory: csvText,
  numberLength: csvText,
  numberPattern: csvText,

  minPrice: Joi.number().min(0),
  maxPrice: Joi.number().min(0),
  minYear: Joi.number().integer().min(1900).max(new Date().getFullYear() + 2),
  maxYear: Joi.number().integer().min(1900).max(new Date().getFullYear() + 2),
  minMileage: Joi.number().min(0),
  maxMileage: Joi.number().min(0),
  minHp: Joi.number().min(0),
  maxHp: Joi.number().min(0),
  minEngine: Joi.number().min(0),
  maxEngine: Joi.number().min(0),
  minHours: Joi.number().min(0),
  maxHours: Joi.number().min(0),
  minGvw: Joi.number().min(0),
  maxGvw: Joi.number().min(0),
  featured: Joi.boolean().truthy("true").falsy("false").default(false),

  sort: Joi.string()
    .valid("relevance", "featured", "newest", "price-low", "price-high", "mileage-low", "views")
    .default("relevance"),
});

export const recentViewedListingsQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(12).default(4),
  country: Joi.string().trim().max(120).allow(""),
  lang: Joi.string().valid("en", "ar").optional(),
});

export const featuredDealersQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(48).default(4),
  lang: Joi.string().valid("en", "ar").optional(),
  q: Joi.string().trim().max(120).allow("").default(""),
  city: Joi.string().trim().max(120).allow("").default(""),
  lang: Joi.string().valid("en", "ar").optional(),
  featuredOnly: Joi.boolean().truthy("true").falsy("false").default(false),
  businessCategory: Joi.string().trim().max(1000).allow("").default(""),
  country: Joi.string().trim().max(120).allow("").default(""),
  selectedCountry: Joi.string().trim().max(120).allow("").default(""),
  countryName: Joi.string().trim().max(120).allow("").default(""),
});

export const homeCategoryTypeCountsQuerySchema = Joi.object({
  city: Joi.string().trim().max(120).allow("").default(""),
  selectedCity: Joi.string().trim().max(120).allow("").default(""),
  country: Joi.string().trim().max(120).allow("").default(""),
  selectedCountry: Joi.string().trim().max(120).allow("").default(""),
  countryName: Joi.string().trim().max(120).allow("").default(""),
});

export const publicListingCompareSchema = Joi.object({
  vehicleIds: Joi.array()
    .items(objectId.required())
    .min(2)
    .max(3)
    .unique()
    .required()
    .messages({
      "array.min": "Please select at least 2 vehicles to compare",
      "array.max": "You can compare maximum 3 vehicles at a time",
      "array.unique": "Vehicle ids must be unique",
      "any.required": "Vehicle ids are required",
    }),
});

export const publicListingReportSchema = Joi.object({
  reason: Joi.string().trim().min(3).max(120).required().messages({
    "any.required": "Please select a report reason",
    "string.min": "Please select a report reason",
  }),
  message: Joi.string().trim().max(1200).allow("").default(""),
  contactEmail: Joi.string().trim().email().max(160).allow("").default("").messages({
    "string.email": "Please enter a valid email address",
  }),
});

export const publicSellerListingsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(24).default(8),
  q: Joi.string().trim().max(120).allow("").default(""),
  city: Joi.string().trim().max(120).allow("").default(""),
  country: Joi.string().trim().max(120).allow("").default(""),
  selectedCountry: Joi.string().trim().max(120).allow("").default(""),
  countryName: Joi.string().trim().max(120).allow("").default(""),
  categoryGroup: Joi.string()
    .valid("all", "vehicles", "equipment")
    .default("all"),
  condition: Joi.string()
    .valid("all", "NEW", "USED", "CERTIFIED")
    .default("all"),
  sort: Joi.string()
    .valid("newest", "price-low", "price-high", "views")
    .default("newest"),
  lang: Joi.string().valid("en", "ar").optional(),
});



export const createBulkDraftSchema = Joi.object({
  subscriptionId: objectId.required().messages({
    "any.required": "Please select a bulk listing plan first",
  }),
  draftRequestKey: Joi.string().trim().max(120).allow("", null).optional(),
});

export const toggleBumpToTopSchema = Joi.object({
  addOnSubscriptionId: objectId.optional().allow(null, ""),
  addOnPlanId: objectId.optional().allow(null, ""),
});

const videoMimeType = Joi.string()
  .valid("video/mp4", "video/quicktime", "video/webm")
  .required()
  .messages({
    "any.only": "Only MP4, MOV or WEBM videos are allowed",
    "any.required": "Video content type is required",
  });

const uploadKey = Joi.string()
  .trim()
  .max(500)
  .required()
  .messages({ "any.required": "Upload key is required" });

const uploadId = Joi.string()
  .trim()
  .max(1500)
  .required()
  .messages({ "any.required": "Upload id is required" });

export const videoMultipartStartSchema = Joi.object({
  fileName: Joi.string().trim().min(1).max(255).required().messages({
    "any.required": "Video file name is required",
  }),
  contentType: videoMimeType,
  fileSize: Joi.number()
    .integer()
    .min(1)
    .max(100 * 1024 * 1024)
    .required()
    .messages({
      "number.max": "Video must be 100MB or smaller",
      "any.required": "Video file size is required",
    }),
});

export const videoMultipartPartUrlSchema = Joi.object({
  key: uploadKey,
  uploadId,
  partNumber: Joi.number().integer().min(1).max(10000).required().messages({
    "any.required": "Part number is required",
  }),
});

export const videoMultipartCompleteSchema = Joi.object({
  key: uploadKey,
  uploadId,
  fileName: Joi.string().trim().min(1).max(255).required().messages({
    "any.required": "Video file name is required",
  }),
  contentType: videoMimeType,
  fileSize: Joi.number()
    .integer()
    .min(1)
    .max(100 * 1024 * 1024)
    .required()
    .messages({
      "number.max": "Video must be 100MB or smaller",
      "any.required": "Video file size is required",
    }),
  parts: Joi.array()
    .items(
      Joi.object({
        partNumber: Joi.number().integer().min(1).max(10000).required(),
        eTag: Joi.string().trim().min(1).required(),
      })
    )
    .min(1)
    .required()
    .messages({ "any.required": "Uploaded video parts are required" }),
});

const directImageSchema = Joi.object({
  key: Joi.string().trim().min(1).required(),
});

export const imageDirectUploadStartSchema = Joi.object({
  fileName: Joi.string().trim().min(1).max(255).required().messages({
    "any.required": "Image file name is required",
  }),
  contentType: Joi.string()
    .valid("image/jpeg", "image/jpg", "image/png", "image/webp")
    .required()
    .messages({ "any.required": "Image content type is required" }),
  fileSize: Joi.number()
    .integer()
    .min(1)
    .max(5 * 1024 * 1024)
    .required()
    .messages({
      "any.required": "Image file size is required",
      "number.max": "Each image must be 5MB or smaller",
    }),
});

export const brochureDirectUploadStartSchema = Joi.object({
  fileName: Joi.string().trim().min(1).max(255).required().messages({
    "any.required": "Brochure file name is required",
  }),
  contentType: Joi.string().valid("application/pdf").required().messages({
    "any.required": "Brochure content type is required",
  }),
  fileSize: Joi.number()
    .integer()
    .min(1)
    .max(20 * 1024 * 1024)
    .required()
    .messages({
      "any.required": "Brochure file size is required",
      "number.max": "Brochure must be 20MB or smaller",
    }),
});

export const imageDirectUploadCompleteSchema = Joi.object({
  featuredImage: directImageSchema.optional().allow(null),
  images: Joi.array().items(directImageSchema).default([]),
  secondaryImages: Joi.array().items(directImageSchema).default([]),
  brochure: directImageSchema.optional().allow(null),
  removedImageKeys: Joi.array().items(Joi.string().trim()).default([]),
});

export const videoMultipartAbortSchema = Joi.object({
  key: uploadKey,
  uploadId,
});
