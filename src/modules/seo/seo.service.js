import Seo from "./seo.model.js";
import { translateDocument } from "../translation/translation.service.js";
import { ADMIN_COUNTRY_ISOS } from "../../utils/adminCountryFilter.js";
import ApiError from "../../utils/ApiError.js";

const FIELDS = ["metaTitle", "metaDescription", "keywords", "schemaType"];
// Manually entered Arabic text, stored beside its English field.
const AR_FIELDS = { metaTitle: "metaTitleAr", metaDescription: "metaDescriptionAr" };
const WRITABLE_FIELDS = [...FIELDS, ...Object.values(AR_FIELDS)];

const normalizeCountry = (value = "") => {
  const country = String(value || "").trim().toUpperCase();
  if (country && !ADMIN_COUNTRY_ISOS.includes(country)) throw ApiError(400, "Unsupported SEO country");
  return country;
};

const plain = (setting) => setting?.toObject ? setting.toObject({ flattenMaps: true }) : setting;
const readPath = (document, path) => path.split(".").reduce((value, key) => value?.[key], document);
const filled = (value) => typeof value === "string" && value.trim() !== "";

async function present(setting, pageType, countryIso, language, inherit) {
  const document = plain(setting) || { pageType };
  const countrySetting = countryIso ? document.countrySettings?.[countryIso] : null;
  const paths = Object.fromEntries(FIELDS.map((field) => {
    const hasValue = filled(countrySetting?.[field]);
    return [field, countryIso && (hasValue || !inherit) ? `countrySettings.${countryIso}.${field}` : field];
  }));

  // Public Arabic reads: use saved Arabic text before falling back to auto-translation.
  const manual = {};
  if (inherit && language === "ar") {
    for (const [field, arField] of Object.entries(AR_FIELDS)) {
      if (filled(countrySetting?.[arField])) manual[field] = countrySetting[arField];
      // A country-specific English override without Arabic must not show the global Arabic text.
      else if (!filled(countrySetting?.[field]) && filled(document[arField])) manual[field] = document[arField];
    }
  }

  const translatePaths = FIELDS
    .filter((field) => field !== "schemaType" && !(field in manual))
    .map((field) => paths[field]);
  // Scope translated text and its cache by country. Schema names are identifiers.
  if (translatePaths.length) await translateDocument({ document, model: Seo, language, paths: translatePaths });

  const result = {
    pageType, countryIso, hasCountrySettings: Boolean(countrySetting),
    ...Object.fromEntries(FIELDS.map((field) => [field, manual[field] || readPath(document, paths[field]) || ""])),
  };

  // Admin reads get the raw Arabic values so the form can edit them.
  if (!inherit) {
    for (const arField of Object.values(AR_FIELDS)) {
      result[arField] = (countryIso ? countrySetting?.[arField] : document[arField]) || "";
    }
  }
  return result;
}

export const getByPageType = async (pageType, language = "en", countryIso = "", { inherit = true } = {}) => {
  const country = normalizeCountry(countryIso);
  // Public reads never create empty records.
  return present(await Seo.findOne({ pageType }), pageType, country, language, inherit);
};

export const updateByPageType = async (pageType, data, countryIso = "") => {
  const country = normalizeCountry(countryIso);
  const update = {};
  for (const field of WRITABLE_FIELDS) {
    if (Object.hasOwn(data, field)) update[country ? `countrySettings.${country}.${field}` : field] = data[field];
  }
  const write = (upsert) => Seo.findOneAndUpdate({ pageType }, { $set: update }, {
    returnDocument: "after", upsert, runValidators: true,
  });
  let setting;
  try {
    setting = await write(true);
  } catch (error) {
    // Concurrent first saves still share the existing unique pageType index.
    if (error.code !== 11000 || !error.keyPattern?.pageType) throw error;
    setting = await write(false);
  }
  return present(setting, pageType, country, "en", false);
};

export const getAll = async (countryIso = "") => {
  const country = normalizeCountry(countryIso);
  const settings = await Seo.find();
  return Promise.all(settings.map((setting) => present(setting, setting.pageType, country, "en", false)));
};