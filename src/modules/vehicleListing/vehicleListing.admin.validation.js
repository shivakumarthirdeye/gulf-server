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

export const listingIdParamSchema = Joi.object({
  listingId: objectId.required().messages({
    "any.required": "Listing id is required",
  }),
});

export const reportIdParamSchema = Joi.object({
  reportId: objectId.required().messages({
    "any.required": "Report id is required",
  }),
});

export const trialDealerListingsQuerySchema = Joi.object({
  category: objectId.required(),
  search: Joi.string().trim().max(100).allow("").default(""),
  sourceId: objectId,
  page: Joi.number().integer().min(1).max(10000),
  limit: Joi.number().integer().min(1).max(48),
});

export const listingListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  status: Joi.string().valid(
    "PENDING_REVIEW",
    "PUBLISHED",
    "REJECTED",
    "EXPIRED",
    "REPORTED"
  ),
  type: Joi.string().valid("DEALER", "ADMIN"),
  category: objectId,
  country: Joi.string().trim(),
  search: Joi.string().trim().allow(""),
  sortOrder: Joi.string().valid("newest", "oldest").default("newest"),
});

export const rejectListingSchema = Joi.object({
  rejectionReasonCategory: Joi.string()
    .valid(
      "INCORRECT_INFORMATION",
      "DUPLICATE_LISTING",
      "POLICY_VIOLATION",
      "INCOMPLETE_DETAILS",
      "INVALID_IMAGES",
      "SPAM",
      "OTHER"
    )
    .required()
    .messages({
      "any.required": "Rejection reason is required",
      "any.only": "Invalid rejection reason",
    }),

  rejectionReason: Joi.string().trim().min(5).max(500).required().messages({
    "string.empty": "Admin remarks are required",
    "string.min": "Please provide a more detailed remark",
    "any.required": "Admin remarks are required",
  }),
});

export const blockListingSchema = Joi.object({
  blockReason: Joi.string().trim().max(300).allow("", null),
});

export const pendingApprovalQuerySchema = Joi.object({
  limit: Joi.number().integer().min(1).max(20).default(5),
  country: Joi.string().trim().allow("", "ALL"),
});

export const reportListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  filter: Joi.string()
    .valid("ALL", "PENDING", "RESOLVED", "CRITICAL")
    .default("ALL"),
  country: Joi.string().trim().allow("", "ALL"),
  search: Joi.string().trim().allow(""),
});

export const adminCountryQuerySchema = Joi.object({
  country: Joi.string().trim().allow("", "ALL"),
});

export const listingBehalfAccountQuerySchema = Joi.object({
  search: Joi.string().trim().allow("").default(""),
  country: Joi.string().trim().allow("", "ALL"),
  limit: Joi.number().integer().min(1).max(20).default(8),
});

export const listingBehalfUserParamSchema = Joi.object({
  userId: objectId.required().messages({
    "any.required": "User id is required",
  }),
});

export const updateReportStatusSchema = Joi.object({
  status: Joi.string().valid("REVIEWED", "DISMISSED").required().messages({
    "any.required": "Report status is required",
    "any.only": "Invalid report status",
  }),
});

export const adminMediaDirectUploadStartSchema = Joi.object({
  mediaType: Joi.string().valid("image", "video", "brochure").required(),
  fileName: Joi.string().trim().min(1).max(255).required(),
  contentType: Joi.string()
    .valid(
      "image/jpeg",
      "image/jpg",
      "image/png",
      "image/webp",
      "video/mp4",
      "video/quicktime",
      "video/webm",
      "application/pdf"
    )
    .required(),
  fileSize: Joi.number().integer().min(1).max(100 * 1024 * 1024).required(),
});

const directMediaItemSchema = Joi.object({
  key: Joi.string().trim().min(1).required(),
  url: Joi.string().trim().uri({ scheme: ["http", "https"] }).allow("", null),
});

export const createListingByAdminSchema = Joi.object({
  behalfUserId: objectId.allow("", null),
  behalfUserType: Joi.string()
    .valid("NORMAL_USER", "DEALER")
    .when("behalfUserId", {
      is: Joi.exist().invalid("", null),
      then: Joi.required(),
      otherwise: Joi.optional().allow("", null),
    }),
  planId: objectId.allow("", null),
  addOnPlanId: objectId.allow("", null),
  category: objectId.required().messages({ "any.required": "Category is required" }),
  listingType: Joi.string().valid("SALE", "RENT").required(),
  condition: Joi.string().valid("NEW", "USED", "CERTIFIED").allow("", null),

  vehicleInfo: Joi.object({
    title: Joi.string().trim().required(),
    brand: objectId.allow("", null),
    brandOther: Joi.string().trim().max(100).allow("", null),
    catalogModel: objectId.allow("", null),
    catalogModelOther: Joi.string().trim().max(100).allow("", null),
    variantTrim: Joi.string().trim().allow("", null),
    variantIsOther: Joi.boolean(),
    manufacturingYear: Joi.number().integer().allow(null),
    bodyType: Joi.string().trim().allow("", null),
    fuelType: Joi.string().trim().allow("", null),
    transmission: Joi.string().trim().allow("", null),
    engineCapacity: Joi.string().trim().allow("", null),
    mileage: Joi.number().min(0).allow(null),
    mileageNotApplicable: Joi.boolean(),
    caravanTypeOther: Joi.string().trim().max(100).allow("", null),
    exteriorColor: Joi.string().trim().allow("", null),
    interiorColor: Joi.string().trim().allow("", null),
    vinNumber: Joi.string().trim().uppercase().length(17).allow("", null),
    sellerName: Joi.string().trim().max(150).required(),
    mobileNumber: phoneContact("Mobile number").required(),
    whatsappNumber: phoneContact("WhatsApp number").required(),
    whatsappAvailable: Joi.boolean(),
    contactEmail: Joi.string().trim().email().required(),
  })
    .unknown(true)
    .required(),

  specs: Joi.object().unknown(true).default({}),
  features: Joi.object().unknown(true).default({}),

  location: Joi.object({
    country: Joi.string().trim().required(),
    governorate: Joi.string().trim().required(),
    city: Joi.string().trim().required(),
    area: Joi.string().trim().allow("", null),
    mapsLink: Joi.string().trim().uri({ scheme: ["http", "https"] }).allow("", null),
    showPhoneNumber: Joi.boolean().default(true),
    showWhatsappNumber: Joi.boolean().default(true),
  }).required(),

  pricing: Joi.object({
    price: Joi.number().min(0).allow(null, ""),
    rentalPrices: Joi.object({
      daily: Joi.number().min(0).allow(null, ""),
      weekly: Joi.number().min(0).allow(null, ""),
      monthly: Joi.number().min(0).allow(null, ""),
    }).default({}),
    currency: Joi.string().trim().uppercase().length(3).allow("", null),
    isNegotiable: Joi.boolean().default(false),
  }).required(),
  media: Joi.object({
    featuredImage: directMediaItemSchema.allow(null),
    images: Joi.array().items(directMediaItemSchema).default([]),
    secondaryImages: Joi.array().items(directMediaItemSchema).default([]),
    video: directMediaItemSchema.allow(null),
    brochure: directMediaItemSchema.allow(null),
  }).default({}),
}).custom((value, helpers) => {
  const pricing = value.pricing || {};
  const rentalPrices = pricing.rentalPrices || {};
  const hasRentalPrice = ["daily", "weekly", "monthly"].some(
    (period) => Number(rentalPrices[period]) > 0
  );

  if (value.listingType === "RENT") {
    if (!hasRentalPrice) {
      return helpers.message("Please enter at least one rental price");
    }
    return value;
  }

  if (!(Number(pricing.price) > 0)) {
    return helpers.message("Price is required");
  }

  return value;
});
