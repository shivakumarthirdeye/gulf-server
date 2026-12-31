const PHONE_FIELDS = new Set([
  "phone", "phone2", "phone3", "mobileNumber", "whatsapp", "whatsappNumber",
]);

export const maskContactNumber = (value) => {
  if (!value) return value;
  // Count digits from the end so separators cannot reveal part of the suffix.
  return String(value).replace(/\d(?=(?:\D*\d){0,3}\D*$)/g, "X");
};

export const protectPublicContacts = (payload, canViewContacts = false) => {
  if (canViewContacts) return payload;

  // Work on the JSON representation, including duplicate aggregation lookups.
  // Never send the original suffix to an unauthenticated browser.
  return JSON.parse(JSON.stringify(payload), (key, value) =>
    PHONE_FIELDS.has(key) && (typeof value === "string" || typeof value === "number")
      ? maskContactNumber(value)
      : value,
  );
};

export const LISTING_CONTACT_FIELDS = [
  "vehicleInfo.mobileNumber", "vehicleInfo.whatsappNumber", "vehicleInfo.contactEmail",
];

const PRIVATE_CONTACT_FIELDS = new Set([
  ...PHONE_FIELDS, "email", "contactEmail", "contactPhone", "phoneNumber", "telephone",
  "fax", "contact", "contactInfo", "contactDetails", "contactNumber", "sellerPhone", "sellerEmail",
]);

const numberDigits = (value) => String(value ?? "").replace(/[^\p{Nd}]/gu, "");

export const stripListingContactText = (value, publicPlateNumber) => {
  if (typeof value !== "string") return value;

  return value
    .replace(/&#(?:x([a-f\d]{1,6})|(\d{1,7}));?/gi, (entity, hex, decimal) => {
      const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .replace(/&(?:plus|commat|period|nbsp);/gi, (entity) => ({
      "&plus;": "+", "&commat;": "@", "&period;": ".", "&nbsp;": " ",
    })[entity.toLowerCase()])
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/(?:https?:\/\/)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com|web\.whatsapp\.com|t\.me)\/[^\s<>()]*/gi, "")
    .replace(/\b(?:tel|mailto|sms|whatsapp):[^\s<>()]+/gi, "")
    .replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi, "")
    .replace(/(?<![\p{L}\p{N}])(?:[+＋][\t\p{Zs}]*)?\(?\p{Nd}(?:[\t\p{Zs}().\p{Pd}]*\p{Nd}){7,14}\)?(?![\p{L}\p{N}])/gu,
      (number) => publicPlateNumber && numberDigits(number) === numberDigits(publicPlateNumber) ? number : "")
    .replace(/(?:\b(?:for (?:more )?(?:info(?:rmation)?|details)|(?:please )?(?:call|contact|text|message)(?: (?:us|me|the seller))?|WhatsApp|mobile|phone|e-?mail)\b|(?:للاستفسار|للتواصل|اتصل|واتساب|هاتف|جوال))\s*[:：-]?\s*\p{Nd}*[\t ]*(?=$|[\n.!;,/|])/gimu, "")
    .replace(/^[\t ]*[-–—|/,:;.!]+[\t ]*$\n?/gm, "")
    .replace(/[\t ]+([.!?,;])/g, "$1")
    .trim();
};

export const omitListingContactFields = (listing) =>
  JSON.parse(JSON.stringify(listing), (key, value) =>
    PRIVATE_CONTACT_FIELDS.has(key) ? undefined : value,
  );
