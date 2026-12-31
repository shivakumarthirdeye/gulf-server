import Joi from "joi";
import mongoose from "mongoose";

const objectId = Joi.string()
  .trim()
  .custom((value, helpers) => {
    if (!mongoose.Types.ObjectId.isValid(value)) {
      return helpers.error("objectId.invalid");
    }
    return value;
  })
  .messages({ "objectId.invalid": "{{#label}} is invalid" });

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
const CAR_AVAILABILITY = ["Available", "Reserved"];

export const vehicleListingIdParamSchema = Joi.object({
  listingId: objectId.required().messages({
    "any.required": "Listing id is required",
  }),
});

export const sellerIdParamSchema = Joi.object({
  sellerId: Joi.alternatives()
    .try(objectId, Joi.string().trim().lowercase().valid("gulfincart"))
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
  subscriptionId: objectId.required().messages({
    "any.required": "Please select a plan to continue",
  }),
  addOnSubscriptionIds: Joi.array().items(objectId).default([]),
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
  brand: objectId,
  catalogModel: objectId,
  variantTrim: Joi.string().trim().max(100).allow("", null),
  manufacturingYear: Joi.number()
    .integer()
    .min(1980)
    .max(new Date().getFullYear() + 1)
    .messages({
      "number.max": "Manufacturing year cannot be in the future",
      "number.min": "Manufacturing year must be 1980 or later",
    }),
  bodyType: Joi.string().trim().allow("", null),
  fuelType: Joi.string().trim().valid(...CAR_FUEL_TYPES).allow("", null).messages({
    "any.only": "Invalid fuel type",
  }),
  transmission: Joi.string().trim().valid(...CAR_TRANSMISSIONS).allow("", null).messages({
    "any.only": "Invalid transmission type",
  }),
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
  availability: Joi.string().valid(...CAR_AVAILABILITY).allow("", null),
  seatUpholstery: Joi.string().trim().max(50).allow("", null),
  registrationExpiry: Joi.date().greater("now").allow(null, "").messages({
    "date.greater": "Registration expiry must be a future date",
  }),
  operatingHours: Joi.number().min(0).allow(null),
  registrationCountry: Joi.string().trim().allow("", null),
  description: Joi.string().trim().max(2000).allow("", null),
  companyName: Joi.string().trim().max(150).allow("", null),
  hasLoanOption: Joi.boolean(),
  googleMapLink: Joi.string().trim().uri().allow("", null).messages({
    "string.uri": "Please enter a valid URL",
  }),
  contactEmail: Joi.string().trim().email().allow("", null).messages({
    "string.email": "Please enter a valid email address",
  }),
  mileageMetric: Joi.string().valid("KM", "ENGINE_HOURS").allow("", null),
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
  steeringSide: Joi.string().valid("LEFT", "RIGHT").allow(null),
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
  registrationNumber: Joi.string().trim().max(30).allow("", null),
  previousOwners: Joi.string().valid(...CAR_OWNERS).allow("", null),
  serviceHistory: Joi.string().valid(...CAR_SERVICE_HISTORY).allow("", null),
  accidentHistory: Joi.string().valid(...CAR_ACCIDENT_HISTORY).allow("", null),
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
  showPhoneNumber: Joi.boolean().default(true),
  showWhatsappNumber: Joi.boolean().default(true),
});
// Step 9 — Pricing
export const step9Schema = Joi.object({
  price: Joi.number().min(0).required().messages({
    "any.required": "Price is required",
    "number.min": "Price cannot be negative",
  }),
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
  search: Joi.string().trim().allow(""),
});

const csvText = Joi.string().trim().max(500).allow("");

export const publicListingSearchQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(60).default(12),

  q: Joi.string().trim().max(120).allow(""),
  keyword: Joi.string().trim().max(120).allow(""),
  listing: Joi.string().trim().max(160).allow(""),
  dealer: Joi.string().trim().max(160).allow(""),

  category: Joi.string().trim().max(80).allow(""),
  categoryId: objectId.allow("").optional(),
  brand: csvText,
  brandName: Joi.string().trim().max(100).allow(""),
  type: csvText,
  listingType: csvText,
  condition: csvText,
  sellerType: csvText,
  fuelType: csvText,
  transmission: csvText,
  color: csvText,
  features: csvText,
  seats: csvText,
  driveType: csvText,
  axle: csvText,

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
    .valid("relevance", "featured", "newest", "price-low", "price-high", "mileage-low")
    .default("relevance"),
});

export const recentViewedListingsQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(12).default(4),
});

export const featuredDealersQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(48).default(4),
  q: Joi.string().trim().max(120).allow("").default(""),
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

export const publicSellerListingsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(24).default(8),
  q: Joi.string().trim().max(120).allow("").default(""),
  categoryGroup: Joi.string()
    .valid("all", "vehicles", "equipment")
    .default("all"),
  condition: Joi.string()
    .valid("all", "NEW", "USED", "CERTIFIED")
    .default("all"),
  sort: Joi.string()
    .valid("newest", "price-low", "price-high", "views")
    .default("newest"),
});



export const createBulkDraftSchema = Joi.object({
  subscriptionId: objectId.required().messages({
    "any.required": "Please select a bulk listing plan first",
  }),
});

export const toggleBumpToTopSchema = Joi.object({
  addOnSubscriptionId: objectId.required().messages({
    "any.required": "Add-on subscription is required",
  }),
});
