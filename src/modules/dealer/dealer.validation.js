// modules/dealer/dealer.validation.js
import Joi from "joi"; // swap for your project's validator if not Joi (check catalog.validation.js for the pattern used)

export const businessStepSchema = Joi.object({
  name: Joi.string().min(2).max(120).required(),
  category: Joi.string().required(),
  vehicleCategories: Joi.array().items(Joi.string().trim()).default([]),
  vehicleBrands: Joi.array().items(Joi.string().trim()).default([]),
  vehicleBrandsText: Joi.string().trim().allow(""),
  businessType: Joi.string().trim().allow(""),
  description: Joi.string().max(500).allow(""),
  establishedYear: Joi.number().integer().min(1900).max(new Date().getFullYear()).required(),
  email: Joi.string().email().required(),
  phone: Joi.string().required(),
  phone2: Joi.string().allow(""),
  phone3: Joi.string().allow(""),
  whatsapp: Joi.string().allow(""),
  website: Joi.string().uri().allow(""),
  instagram: Joi.string().allow(""),
  twitter: Joi.string().allow(""),
  facebook: Joi.string().allow(""),
  tradeLicenseUrl: Joi.string().allow(""),
});

const optionalUrlSchema = Joi.string().uri().allow("");

const dealerOfficeSchema = Joi.object({
  country: Joi.string().trim().min(2).max(80).required(),
  city: Joi.string().trim().max(80).allow(""),
  address: Joi.string().trim().max(240).allow(""),
  mapsLink: optionalUrlSchema,
  phone: Joi.string().trim().max(30).allow(""),
  whatsapp: Joi.string().trim().max(30).allow(""),
  email: Joi.string().trim().email().allow(""),
});

export const dealerProfileUpdateSchema = Joi.object({
  // One office per country; customers see the office for the country they pick.
  offices: Joi.array()
    .items(dealerOfficeSchema)
    .max(20)
    .unique((a, b) => a.country.toLowerCase() === b.country.toLowerCase())
    .messages({ "array.unique": "Add only one office per country" }),
  businessName: Joi.string().min(2).max(120),
  ownerName: Joi.string().min(2).max(100),
  category: Joi.string().max(80).allow(""),
  vehicleCategories: Joi.array().items(Joi.string().trim()),
  vehicleBrands: Joi.array().items(Joi.string().trim()),
  businessType: Joi.string().trim().max(80).allow(""),
  description: Joi.string().max(500).allow(""),
  establishedYear: Joi.number().integer().min(1900).max(new Date().getFullYear()),
  email: Joi.string().email(),
  phone: Joi.string().min(5).max(30),
  phone2: Joi.string().max(30).allow(""),
  phone3: Joi.string().max(30).allow(""),
  whatsapp: Joi.string().max(30).allow(""),
  website: optionalUrlSchema,
  instagram: Joi.string().max(120).allow(""),
  twitter: Joi.string().max(120).allow(""),
  facebook: Joi.string().max(120).allow(""),
  location: Joi.string().max(500).allow(""),
  address: Joi.string().max(240).allow(""),
  country: Joi.string().max(80).allow(""),
  state: Joi.string().max(80).allow(""),
  city: Joi.string().max(80).allow(""),
  mapsLink: optionalUrlSchema,
  lat: Joi.number().allow(null),
  lng: Joi.number().allow(null),
  hours: Joi.object({
    mon: Joi.object({ open: Joi.boolean().required(), open24Hours: Joi.boolean().default(false), opens: Joi.string().allow(""), closes: Joi.string().allow("") }),
    tue: Joi.object({ open: Joi.boolean().required(), open24Hours: Joi.boolean().default(false), opens: Joi.string().allow(""), closes: Joi.string().allow("") }),
    wed: Joi.object({ open: Joi.boolean().required(), open24Hours: Joi.boolean().default(false), opens: Joi.string().allow(""), closes: Joi.string().allow("") }),
    thu: Joi.object({ open: Joi.boolean().required(), open24Hours: Joi.boolean().default(false), opens: Joi.string().allow(""), closes: Joi.string().allow("") }),
    fri: Joi.object({ open: Joi.boolean().required(), open24Hours: Joi.boolean().default(false), opens: Joi.string().allow(""), closes: Joi.string().allow("") }),
    sat: Joi.object({ open: Joi.boolean().required(), open24Hours: Joi.boolean().default(false), opens: Joi.string().allow(""), closes: Joi.string().allow("") }),
    sun: Joi.object({ open: Joi.boolean().required(), open24Hours: Joi.boolean().default(false), opens: Joi.string().allow(""), closes: Joi.string().allow("") }),
  }),
}).min(1);

export const brandingStepSchema = Joi.object({
  logoUrl: Joi.string().required(),
  coverBannerUrl: Joi.string().required(),
});

export const locationStepSchema = Joi.object({
  address: Joi.string().required(),
  country: Joi.string().required(),
  state: Joi.string().required(),
  city: Joi.string().required(),
  mapsLink: Joi.string().uri().allow(""),
  lat: Joi.number().allow(null),
  lng: Joi.number().allow(null),
});

const dayHoursSchema = Joi.object({
  open: Joi.boolean().required(),
  open24Hours: Joi.boolean().default(false),
  opens: Joi.string().allow(""),
  closes: Joi.string().allow(""),
});

export const hoursStepSchema = Joi.object({
  mon: dayHoursSchema,
  tue: dayHoursSchema,
  wed: dayHoursSchema,
  thu: dayHoursSchema,
  fri: dayHoursSchema,
  sat: dayHoursSchema,
  sun: dayHoursSchema,
});

export const planStepSchema = Joi.object({
  dealerId: Joi.string().required(),
  planId: Joi.string().required(), // SubscriptionPlan _id
  durationDays: Joi.number().required(),
  addOnPlanIds: Joi.array().items(Joi.string()).default([]),
  renewalMode: Joi.boolean().default(false),
  selectedListingIds: Joi.array().items(Joi.string()).default([]),
  selectedAdvertisementIdsByType: Joi.object()
    .pattern(Joi.string(), Joi.array().items(Joi.string()))
    .default({}),
});

export const paymentStepSchema = Joi.object({

 dealerId:Joi.string()
 .required(),

 paymentMethod:Joi.string()
 .valid("card", "wallet", "CARD", "WALLET")
 .required(),

});
