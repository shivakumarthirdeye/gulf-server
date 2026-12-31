export const MIDDLE_EAST_COUNTRIES = [
  { name: "Bahrain", iso2: "BH", code: "+973" },
  { name: "Saudi Arabia", iso2: "SA", code: "+966" },
  { name: "United Arab Emirates", iso2: "AE", code: "+971" },
  { name: "Qatar", iso2: "QA", code: "+974" },
  { name: "Kuwait", iso2: "KW", code: "+965" },
  { name: "Oman", iso2: "OM", code: "+968" },
  { name: "Jordan", iso2: "JO", code: "+962" },
  { name: "Lebanon", iso2: "LB", code: "+961" },
  { name: "Iraq", iso2: "IQ", code: "+964" },
  { name: "Palestine", iso2: "PS", code: "+970" },
  { name: "Yemen", iso2: "YE", code: "+967" },
  { name: "Egypt", iso2: "EG", code: "+20" },
  { name: "Turkey", iso2: "TR", code: "+90" },
];

export const MIDDLE_EAST_COUNTRY_CODES = MIDDLE_EAST_COUNTRIES.map(
  (country) => country.code
);

export const MIDDLE_EAST_COUNTRY_ISOS = MIDDLE_EAST_COUNTRIES.map(
  (country) => country.iso2
);

export const MOBILE_NATIONAL_LENGTHS = {
  AE: 9,
  BH: 8,
  EG: 10,
  IQ: 10,
  JO: 9,
  KW: 8,
  LB: 8,
  OM: 8,
  PS: 9,
  QA: 8,
  SA: 9,
  TR: 10,
  YE: 9,
};

export const USER_ACCOUNT_TYPES = ["BUYER", "INDIVIDUAL_SELLER", "DEALER"];
