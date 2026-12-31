export const ADVERTISEMENT_BUSINESS_CATEGORIES = [
  { code: "CAR_DEALERS_SHOWROOMS", label: "Car Dealers / Showrooms" },
  { code: "MOTORCYCLE_DEALERS", label: "Motorcycle Dealers" },
  { code: "COMMERCIAL_VEHICLE_DEALERS", label: "Commercial Vehicle Dealers" },
  { code: "HEAVY_EQUIPMENT_DEALERS", label: "Heavy Equipment Dealers" },
  { code: "BUGGY_ATV_DEALERS", label: "Buggy / ATV Dealers" },
  { code: "CARAVAN_MOTORHOME_DEALERS", label: "Caravan / Motorhome Dealers" },
  { code: "VEHICLE_RENTAL_COMPANIES", label: "Vehicle Rental Companies" },
  { code: "HEAVY_EQUIPMENT_RENTAL_COMPANIES", label: "Heavy Equipment Rental Companies" },
  { code: "SPARE_PARTS_ACCESSORIES", label: "Spare Parts & Accessories" },
  { code: "TYRE_SHOPS", label: "Tyre Shops" },
  { code: "BATTERY_SHOPS", label: "Battery Shops" },
  { code: "GARAGES_AUTO_REPAIR", label: "Garages / Auto Repair" },
  { code: "VEHICLE_SERVICE_CENTRES", label: "Vehicle Service Centres" },
  { code: "CAR_WASH_DETAILING", label: "Car Wash & Detailing" },
  { code: "CAR_CARE_POLISHING_CERAMIC", label: "Car Care / Polishing / Ceramic Coating" },
  { code: "AUTO_ELECTRICAL_SERVICES", label: "Auto Electrical Services" },
  { code: "VEHICLE_AC_SERVICES", label: "Vehicle AC Services" },
  { code: "VEHICLE_INSURANCE", label: "Vehicle Insurance" },
  { code: "VEHICLE_FINANCE_AUTO_LOANS", label: "Vehicle Finance / Auto Loans" },
  { code: "TOWING_ROADSIDE_ASSISTANCE", label: "Towing & Roadside Assistance" },
  { code: "VEHICLE_RECOVERY_TRANSPORT", label: "Vehicle Recovery / Transport Services" },
  { code: "CAR_MODIFICATION_ACCESSORIES", label: "Car Modification & Accessories" },
  { code: "OTHER_AUTOMOTIVE_BUSINESS", label: "Other Automotive Business" },
];

export const ADVERTISEMENT_BUSINESS_CATEGORY_CODES =
  ADVERTISEMENT_BUSINESS_CATEGORIES.map((category) => category.code);

export const ADVERTISEMENT_GCC_COUNTRIES = [
  { iso: "BH", name: "Bahrain", dialCode: "+973", phoneLength: 8 },
  { iso: "SA", name: "Saudi Arabia", dialCode: "+966", phoneLength: 9 },
  { iso: "AE", name: "United Arab Emirates", dialCode: "+971", phoneLength: 9 },
  { iso: "QA", name: "Qatar", dialCode: "+974", phoneLength: 8 },
  { iso: "KW", name: "Kuwait", dialCode: "+965", phoneLength: 8 },
  { iso: "OM", name: "Oman", dialCode: "+968", phoneLength: 8 },
];

export const ADVERTISEMENT_GCC_COUNTRY_ISOS =
  ADVERTISEMENT_GCC_COUNTRIES.map((country) => country.iso);

export const getAdvertisementBusinessCategoryLabel = (code = "") =>
  ADVERTISEMENT_BUSINESS_CATEGORIES.find((category) => category.code === code)?.label || "";

export const getAdvertisementCountryName = (iso = "") =>
  ADVERTISEMENT_GCC_COUNTRIES.find((country) => country.iso === iso)?.name || "";

export const getAdvertisementCountryDialCode = (iso = "") =>
  ADVERTISEMENT_GCC_COUNTRIES.find((country) => country.iso === iso)?.dialCode || "";

export const getAdvertisementCountryPhoneLength = (iso = "") =>
  ADVERTISEMENT_GCC_COUNTRIES.find((country) => country.iso === iso)?.phoneLength || 0;
