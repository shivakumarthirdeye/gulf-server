import crypto from "node:crypto";

import Category from "../catalog/models/category.model.js";
import Brand from "../catalog/models/brand.model.js";
import CatalogModel from "../catalog/models/catalogModel.model.js";
import FacetOption from "../catalog/models/facetOption.model.js";
import { FEED_MAPPING_VERSION, SUPPORTED_FEED_COUNTRIES } from "./feedImport.config.js";

/*
| Turns a clean feed vehicle into GulfInCart listing fields, matched against
| OUR catalogue (category, brand, model, body type). Read-only DB access.
*/

export const compactName = (value = "") =>
  String(value).toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");

// Feed makes that our catalogue usually files under another brand name.
const BRAND_ALIASES = {
  mercedesamg: ["mercedesbenz", "mercedes"],
  mercedesmaybach: ["maybach", "mercedesbenz", "mercedes"],
  mercedes: ["mercedesbenz"],
  mercedesbenz: ["mercedes"],
  landrover: ["rangerover"],
  chevy: ["chevrolet"],
  vw: ["volkswagen"],
};

const BODY_STYLE_SYNONYMS = {
  PICKUP_TRUCK: ["pickuptruck", "pickup", "pickups", "pickuptrucks"],
  PICKUP: ["pickuptruck", "pickup", "pickups"],
  SUV: ["suv", "suvs", "sportutilityvehicle"],
  COUPE: ["coupe", "coupes"],
  SEDAN: ["sedan", "sedans", "saloon"],
  VAN: ["van", "vans", "minivan", "panelvan", "cargovan", "passengervan"],
  CONVERTIBLE: ["convertible", "convertibles", "cabriolet", "roadster"],
  HATCHBACK: ["hatchback", "hatchbacks"],
  WAGON: ["wagon", "estate", "stationwagon"],
  TRUCK: ["truck", "trucks", "lighttruck"],
  BUS: ["bus", "buses", "minibus"],
  CROSSOVER: ["crossover", "crossovers", "suv"],
};

const pickCategory = (categories, formType) =>
  categories.find((category) => category.vehicleFormType === formType) || null;

export const loadCatalogContext = async () => {
  const categories = await Category.find({
    isDeleted: { $ne: true },
    status: "ACTIVE",
    vehicleFormType: { $in: ["CAR", "COMMERCIAL"] },
  }).sort({ createdAt: 1 }).select("_id name vehicleFormType").lean();

  const car = pickCategory(categories, "CAR");
  const commercial = pickCategory(categories, "COMMERCIAL");
  const categoryIds = [car?._id, commercial?._id].filter(Boolean);

  const [brands, models, facets] = await Promise.all([
    Brand.find({ category: { $in: categoryIds }, isDeleted: { $ne: true }, status: "ACTIVE" })
      .select("_id name category").lean(),
    CatalogModel.find({ category: { $in: categoryIds }, isDeleted: { $ne: true }, status: "ACTIVE" })
      .select("_id name category brand").lean(),
    FacetOption.find({ category: { $in: categoryIds }, facetKey: "type", isDeleted: { $ne: true }, status: "ACTIVE" })
      .select("_id label value category").lean(),
  ]);

  const brandsByCategory = new Map();
  for (const brand of brands) {
    const key = String(brand.category);
    if (!brandsByCategory.has(key)) brandsByCategory.set(key, new Map());
    const byName = brandsByCategory.get(key);
    if (!byName.has(compactName(brand.name))) byName.set(compactName(brand.name), brand);
  }

  const modelsByBrand = new Map();
  for (const model of models) {
    const key = String(model.brand);
    if (!modelsByBrand.has(key)) modelsByBrand.set(key, new Map());
    const byName = modelsByBrand.get(key);
    if (!byName.has(compactName(model.name))) byName.set(compactName(model.name), model);
  }

  const facetsByCategory = new Map();
  for (const facet of facets) {
    const key = String(facet.category);
    if (!facetsByCategory.has(key)) facetsByCategory.set(key, []);
    facetsByCategory.get(key).push(facet);
  }

  return { car, commercial, brandsByCategory, modelsByBrand, facetsByCategory };
};

const matchBrand = (context, categoryId, make) => {
  const byName = context.brandsByCategory.get(String(categoryId));
  if (!byName) return null;
  const key = compactName(make);
  if (byName.has(key)) return byName.get(key);
  for (const alias of BRAND_ALIASES[key] || []) {
    if (byName.has(alias)) return byName.get(alias);
  }
  return null;
};

const matchModel = (context, brand, model) => {
  if (!brand) return null;
  const byName = context.modelsByBrand.get(String(brand._id));
  if (!byName) return null;
  const candidates = [
    model,
    model.replace(/[-\s]*class$/i, ""), // "CLA-Class" -> "CLA"
    model.replace(/[-\s]*series$/i, ""), // "3 Series" -> "3"
  ].map(compactName).filter(Boolean);
  for (const candidate of candidates) {
    if (byName.has(candidate)) return byName.get(candidate);
  }
  return null;
};

const matchBodyType = (context, categoryId, vehicle) => {
  const facets = context.facetsByCategory.get(String(categoryId)) || [];
  const synonyms = BODY_STYLE_SYNONYMS[vehicle.bodyStyle] || [compactName(vehicle.bodyStyleLabel)];
  const facet = facets.find((option) =>
    synonyms.includes(compactName(option.label)) || synonyms.includes(compactName(option.value)));
  return facet ? facet.label : vehicle.bodyStyleLabel || null;
};

const warrantyKind = (warrantyText) => {
  if (!warrantyText) return null;
  return /dealer/i.test(warrantyText) ? "Dealer" : "Manufacturer";
};

const toImage = (url) => ({ url, key: null, variants: [] });

/*
| Returns { fields, report } where `fields` are the listing paths the feed
| owns, or { skipReason } when the car can't be placed in our catalogue.
*/
export const buildListingFields = (vehicle, context, source, sellerName) => {
  const category = vehicle.isCommercial ? context.commercial : context.car;
  if (!category) {
    return { skipReason: `No active ${vehicle.isCommercial ? "Commercial Vehicles" : "Cars"} category in GulfInCart` };
  }

  const brand = matchBrand(context, category._id, vehicle.make);
  const model = matchModel(context, brand, vehicle.model);
  const bodyType = matchBodyType(context, category._id, vehicle);
  const country = SUPPORTED_FEED_COUNTRIES[source.country];

  const vehicleInfo = {
    title: vehicle.title,
    brand: brand?._id || null,
    brandOther: brand ? null : vehicle.make,
    catalogModel: model?._id || null,
    catalogModelOther: model ? null : vehicle.model,
    variantTrim: vehicle.trim || null,
    variantIsOther: Boolean(vehicle.trim),
    manufacturingYear: vehicle.year,
    bodyType,
    fuelType: vehicle.fuelType,
    transmission: vehicle.transmission,
    engineCapacity: vehicle.engineLitres,
    mileage: vehicle.mileageKm,
    mileageMetric: "KM",
    exteriorColor: vehicle.exteriorColor,
    interiorColor: vehicle.interiorColor,
    description: vehicle.description || null,
    companyName: sellerName || null,
    status: "active",
  };

  const specs = {
    driveType: vehicle.driveType,
    engineType: vehicle.engineText || null,
    horsepower: vehicle.horsepower,
    numberOfCylinders: vehicle.cylinders,
    seats: vehicle.seats,
    torque: vehicle.torque,
    isGccSpecs: vehicle.isGccSpecs,
    isImported: Boolean(vehicle.regionalSpec && !vehicle.isGccSpecs),
    warranty: warrantyKind(vehicle.warrantyText),
    hasWarrantyAvailable: vehicle.warrantyText ? true : null,
    warrantyDetails: vehicle.warrantyText,
    regionalSpecs: vehicle.regionalSpec,
  };
  if (vehicle.isCommercial) {
    // Commercial forms read these from specs.
    Object.assign(specs, {
      fuelType: vehicle.fuelType,
      transmission: vehicle.transmission,
      seatingCapacity: vehicle.seats,
      enginePowerHp: vehicle.horsepower ? String(vehicle.horsepower) : null,
      engineCapacity: vehicle.engineLitres,
      driveConfiguration: vehicle.driveType,
    });
  }

  const fields = {
    category: category._id,
    listingType: "SALE",
    condition: vehicle.condition,
    vehicleInfo,
    specs,
    features: { features: vehicle.features },
    media: {
      featuredImage: toImage(vehicle.photos[0]),
      images: vehicle.photos.map(toImage),
      secondaryImages: [],
      video: null,
      brochure: vehicle.brochureUrl ? toImage(vehicle.brochureUrl) : null,
    },
    location: {
      country: country?.name || source.country,
      governorate: source.defaultLocation?.governorate || null,
      city: source.defaultLocation?.city || null,
    },
    pricing: {
      price: vehicle.price,
      currency: vehicle.currency,
      isNegotiable: false,
    },
  };

  return {
    fields,
    report: {
      categoryName: category.name,
      brandMatched: Boolean(brand),
      modelMatched: Boolean(model),
    },
  };
};

export const hashListingFields = (fields) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify({ version: FEED_MAPPING_VERSION, fields }))
    .digest("hex");
