import { decodeXmlText, toPlainText } from "./automaxFeed.parser.js";

/*
| Turns one parsed AutoMax <listing> into a clean, validated vehicle object
| with values in GulfInCart's vocabulary. Pure function: no database access.
|
| Returns { vehicle } on success or { skipReason } when the car can't be listed.
| `warnings` lists fields that were dropped or guessed.
*/

const MILES_TO_KM = 1.609344;
const MAX_DESCRIPTION = 5000;
const MAX_FEATURES = 80;

const text = (fields, name) => decodeXmlText(fields[name] ?? "");

const toNumber = (value) => {
  const match = String(value ?? "").replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? number : null;
};

const isHttpsUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
};

const titleCase = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/(^|[\s-])([a-z])/g, (_, separator, letter) => `${separator}${letter.toUpperCase()}`);

const FUEL_MAP = {
  gasoline: "Petrol",
  petrol: "Petrol",
  gas: "Petrol",
  diesel: "Diesel",
  electric: "Electric",
  ev: "Electric",
  hybrid: "Hybrid",
  "plug-in hybrid": "Plug-in Hybrid",
  "plug in hybrid": "Plug-in Hybrid",
  phev: "Plug-in Hybrid",
};

const TRANSMISSION_MAP = {
  automatic: "Automatic",
  auto: "Automatic",
  manual: "Manual",
  cvt: "CVT",
  dct: "DCT",
};

const DRIVE_MAP = {
  "4x4": "4WD",
  "4wd": "4WD",
  awd: "AWD",
  fwd: "FWD",
  rwd: "RWD",
  "2wd": "2WD",
};

export const COMMERCIAL_BODY_STYLES = new Set(["PICKUP_TRUCK", "PICKUP", "VAN", "TRUCK", "BUS", "CHASSIS_CAB"]);

// Readable label used when a category has no matching body-type option.
export const BODY_STYLE_LABELS = {
  PICKUP_TRUCK: "Pickup Truck",
  PICKUP: "Pickup Truck",
  SUV: "SUV",
  COUPE: "Coupe",
  SEDAN: "Sedan",
  VAN: "Van",
  CONVERTIBLE: "Convertible",
  HATCHBACK: "Hatchback",
  WAGON: "Wagon",
  TRUCK: "Truck",
  BUS: "Bus",
  CROSSOVER: "Crossover",
};

const parseMileage = (raw) => {
  const value = String(raw || "").trim();
  const amount = toNumber(value);
  if (amount === null || amount < 0) return { km: null, warning: value ? `Unreadable mileage "${value}"` : "" };
  const isMiles = /\bmi(les?)?\b/i.test(value);
  // "0 Miles" and bare numbers are common; bare numbers are treated as km (GCC default).
  return { km: Math.round(isMiles ? amount * MILES_TO_KM : amount), warning: "" };
};

// "1.5 Turbo", "3.0 Twin Turbo", "5.7L V8" -> "1.5L", "3.0L", "5.7L". Needs a decimal or an explicit "L".
const parseEngineLitres = (engine) => {
  const match = String(engine || "").match(/(?:^|[^\d.])(\d\.\d)(?!\d)|(?:^|[^\d.])(\d{1,2})\s*(?:l|litre|liter)\b/i);
  if (!match) return null;
  const litres = Number(match[1] || match[2]);
  return litres > 0 && litres < 10 ? `${litres.toFixed(1)}L` : null;
};

const splitList = (value) =>
  String(value || "")
    .split("|")
    .map((item) => decodeXmlText(item).replace(/\s+/g, " ").trim())
    .filter(Boolean);

const unique = (items) => [...new Set(items)];

export const mapAutomaxListing = (raw, { maxPhotos, expectedCurrency }) => {
  const { fields } = raw;
  const warnings = [];

  const externalId = text(fields, "vehicle_offer_id") || text(fields, "stock_number");
  const title = text(fields, "title").slice(0, 200);
  const make = text(fields, "make");
  const model = text(fields, "model");
  const year = toNumber(text(fields, "year"));

  if (!externalId) return { skipReason: "Missing vehicle id", title };
  if (!make || !model) return { skipReason: "Missing make or model", externalId, title };
  const currentYear = new Date().getFullYear();
  if (!Number.isInteger(year) || year < 1950 || year > currentYear + 2) {
    return { skipReason: `Invalid year "${text(fields, "year")}"`, externalId, title };
  }

  if (text(fields, "is_sold").toLowerCase() === "true") {
    return { skipReason: "Marked as sold in the feed", externalId, title, isSold: true };
  }
  if (text(fields, "in_stock").toLowerCase() === "false") {
    return { skipReason: "Marked out of stock in the feed", externalId, title, isSold: true };
  }

  // Price: "<price>229999.00 AED</price>" with <price_aed> as a fallback.
  const priceText = text(fields, "price") || text(fields, "amount_price");
  let price = toNumber(priceText);
  let currency = (priceText.match(/\b([A-Z]{3})\b/) || [])[1] || "";
  if (!price && toNumber(text(fields, "price_aed"))) {
    price = toNumber(text(fields, "price_aed"));
    currency = "AED";
  }
  currency = currency || expectedCurrency;
  if (!price || price <= 0) return { skipReason: "Missing price", externalId, title };
  if (currency !== expectedCurrency) {
    return { skipReason: `Price is in ${currency}, but this feed is set to ${expectedCurrency}`, externalId, title };
  }

  // Photos: the gallery list first (full set), then <image> blocks; https only, de-duplicated.
  const galleryUrls = splitList(text(fields, "all_image_urls"));
  const blockUrls = raw.images.map((image) => image.url);
  const allPhotos = unique([...galleryUrls, ...blockUrls]).filter(isHttpsUrl);
  if (!allPhotos.length) return { skipReason: "No valid photos", externalId, title };
  const photos = allPhotos.slice(0, maxPhotos);
  if (allPhotos.length > photos.length) warnings.push(`Photos limited to ${photos.length} of ${allPhotos.length}`);

  const fuelRaw = text(fields, "fuel").toLowerCase();
  const fuelType = FUEL_MAP[fuelRaw] || null;
  if (fuelRaw && !fuelType) warnings.push(`Unknown fuel "${text(fields, "fuel")}"`);

  const transmissionRaw = text(fields, "transmission").toLowerCase();
  const transmission = TRANSMISSION_MAP[transmissionRaw] || null;
  if (transmissionRaw && !transmission) warnings.push(`Unknown transmission "${text(fields, "transmission")}"`);

  const driveRaw = text(fields, "spec_drivetrain").toLowerCase().replace(/\s+/g, "");
  const driveType = DRIVE_MAP[driveRaw] || null;
  if (driveRaw && !driveType) warnings.push(`Unknown drivetrain "${text(fields, "spec_drivetrain")}"`);

  const mileage = parseMileage(text(fields, "mileage"));
  if (mileage.warning) warnings.push(mileage.warning);

  const badge = text(fields, "badge").toLowerCase();
  const condition = badge === "used" || (mileage.km ?? 0) > 500 ? "USED" : "NEW";

  const bodyStyle = text(fields, "body_style").toUpperCase().replace(/[\s-]+/g, "_");
  const regionalSpec = (text(fields, "spec_regional_spec") || text(fields, "spec_regional_specs")).toUpperCase();
  const engineText = text(fields, "spec_engine");
  const cylinders = toNumber(text(fields, "cylinders"));
  const seats = toNumber(text(fields, "seats"));
  const horsepower = toNumber(text(fields, "spec_horsepower"));
  const warrantyText = text(fields, "spec_warranty_uae") || text(fields, "spec_warranty_ksa");
  const brochureUrl = text(fields, "catalog_pdf_url");

  const features = unique(splitList(text(fields, "features")))
    .map((feature) => feature.slice(0, 80))
    .slice(0, MAX_FEATURES);

  return {
    warnings,
    vehicle: {
      externalId: externalId.slice(0, 200),
      title: title || [year, make, model, text(fields, "trim")].filter(Boolean).join(" "),
      description: toPlainText(fields.offer_description || "").slice(0, MAX_DESCRIPTION),
      make,
      model,
      trim: text(fields, "trim").slice(0, 120),
      year,
      bodyStyle,
      bodyStyleLabel: BODY_STYLE_LABELS[bodyStyle] || titleCase(bodyStyle.replace(/_/g, " ")),
      isCommercial: COMMERCIAL_BODY_STYLES.has(bodyStyle),
      condition,
      mileageKm: mileage.km,
      fuelType,
      transmission,
      driveType,
      engineText: engineText.slice(0, 60),
      engineLitres: fuelType === "Electric" ? null : parseEngineLitres(engineText),
      cylinders: Number.isInteger(cylinders) && cylinders > 0 ? String(cylinders) : null,
      seats: Number.isInteger(seats) && seats > 0 ? String(seats) : null,
      horsepower: horsepower && horsepower > 0 && horsepower < 3000 ? Math.round(horsepower) : null,
      torque: text(fields, "spec_torque").slice(0, 40) || null,
      exteriorColor: text(fields, "exterior_color").slice(0, 60) || null,
      interiorColor: text(fields, "interior_color").slice(0, 60) || null,
      isGccSpecs: regionalSpec === "GCC",
      regionalSpec: regionalSpec || null,
      warrantyText: warrantyText.slice(0, 200) || null,
      features,
      price: Math.round(price * 100) / 100,
      currency,
      photos,
      brochureUrl: isHttpsUrl(brochureUrl) ? brochureUrl : null,
    },
  };
};
