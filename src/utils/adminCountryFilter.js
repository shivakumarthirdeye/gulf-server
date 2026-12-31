const SERVICE_COUNTRIES = [
  {
    iso: "BH",
    name: "Bahrain",
    aliases: ["BH", "Bahrain"],
  },
  {
    iso: "SA",
    name: "Saudi Arabia",
    aliases: ["SA", "KSA", "Saudi Arabia"],
  },
  {
    iso: "AE",
    name: "United Arab Emirates",
    aliases: ["AE", "UAE", "United Arab Emirates"],
  },
  {
    iso: "QA",
    name: "Qatar",
    aliases: ["QA", "Qatar"],
  },
  {
    iso: "KW",
    name: "Kuwait",
    aliases: ["KW", "Kuwait"],
  },
  {
    iso: "OM",
    name: "Oman",
    aliases: ["OM", "Oman"],
  },
];

const normalize = (value = "") =>
  String(value || "")
    .trim()
    .toLowerCase();

export const ADMIN_COUNTRY_ISOS = SERVICE_COUNTRIES.map((country) => country.iso);

export const normalizeAdminCountryFilter = (country = "") => {
  const value = String(country || "").trim();

  if (!value || value.toUpperCase() === "ALL") {
    return null;
  }

  const normalizedValue = normalize(value);
  const match = SERVICE_COUNTRIES.find(
    (countryOption) =>
      normalize(countryOption.iso) === normalizedValue ||
      countryOption.aliases.some((alias) => normalize(alias) === normalizedValue),
  );

  if (!match) {
    return null;
  }

  return {
    iso: match.iso,
    name: match.name,
    aliases: [...new Set([match.iso, match.name, ...match.aliases])],
  };
};

export const applyCountryIsoMatch = (match, country, field = "countryIso") => {
  const normalizedCountry = normalizeAdminCountryFilter(country);

  if (normalizedCountry) {
    match[field] = normalizedCountry.iso;
  }

  return match;
};

export const applyLocationCountryMatch = (
  match,
  country,
  field = "location.country",
) => {
  const normalizedCountry = normalizeAdminCountryFilter(country);

  if (normalizedCountry) {
    match[field] = { $in: normalizedCountry.aliases };
  }

  return match;
};

export const getNormalizedAdminCountry = normalizeAdminCountryFilter;
