import Joi from "joi";
import { ADMIN_COUNTRY_ISOS } from "../../utils/adminCountryFilter.js";

export const seoCountryQuerySchema = Joi.object({
  countryIso: Joi.string().trim().uppercase().valid(...ADMIN_COUNTRY_ISOS).allow("").default(""),
  lang: Joi.string().optional(),
  language: Joi.string().optional(),
});

const ALLOWED_PAGE_TYPES = [
  "homepage",
  "category",
  "categoryCars",
  "categoryMotorcycles",
  "categoryCommercialVehicles",
  "categoryHeavyEquipment",
  "categoryBuggies",
  "categoryCaravans",
  "categorySpecialNumber",
  "categoryShowroomDealer",
  "categoryAdvertisement",
  "vehicle",
  "dealerProfile",
  "footer",
  "dealerListing",
];

export const pageTypeParamSchema = Joi.object({
  pageType: Joi.string()
    .valid(...ALLOWED_PAGE_TYPES)
    .required(),
});

export const updateSeoBodySchema = Joi.object({
  metaTitle: Joi.string().allow("").optional(),
  metaTitleAr: Joi.string().allow("").optional(),
  metaDescription: Joi.string().allow("").optional(),
  metaDescriptionAr: Joi.string().allow("").optional(),
  keywords: Joi.string().allow("").optional(),
  schemaType: Joi.string().allow("").optional(),
});