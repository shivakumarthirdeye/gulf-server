import mongoose from "mongoose";
import { stripListingContactText } from "./publicContactPrivacy.js";

const OBJECT_ID_PATTERN = /([a-f0-9]{24})$/i;

export const extractObjectIdFromSlug = (value = "") => {
  const text = String(value || "").trim();

  if (mongoose.Types.ObjectId.isValid(text)) {
    return text;
  }

  const match = text.match(OBJECT_ID_PATTERN);
  return match && mongoose.Types.ObjectId.isValid(match[1]) ? match[1] : text;
};

export const slugify = (value = "", fallback = "item") => {
  const slug = String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

  return slug || fallback;
};

const compactJoin = (...values) =>
  values
    .flat()
    .map((value) => String(value || "").trim())
    .filter(Boolean)
    .join(" ");

export const buildListingSlug = (listing = {}) => {
  const id = String(listing.id || listing._id || "").trim();
  if (!id) return "";

  const info = listing.vehicleInfo || {};
  const title = listing.title || info.title;
  const brand = listing.brand || info.brand?.name || info.brandOther || info.brand;
  const model = listing.model || info.catalogModel?.name || info.catalogModelOther || info.catalogModel;
  const year = listing.year || info.manufacturingYear;
  const country = listing.country || listing.location?.country || listing.location;
  const plateNumber = info.plateNumber ? `vip number ${info.plateNumber}` : "";
  const base = stripListingContactText(title, info.plateNumber || listing.plateNumber)
    || compactJoin(year, brand, model, plateNumber, country);

  return `${slugify(base, "vehicle-listing")}-${id}`;
};

export const buildListingPath = (listing = {}) => {
  const slug = buildListingSlug(listing);
  return slug ? `/listing/${slug}` : "";
};

export const buildSellerSlug = (seller = {}) => {
  const id = String(seller.sellerId || seller.id || seller._id || "").trim();
  if (!id) return "";
  if (id.toLowerCase() === "gulfincart") return "gulfincart";

  const name =
    seller.name ||
    seller.companyName ||
    seller.business?.name ||
    seller.dealerProfile?.businessName ||
    seller.fullName;
  const country =
    seller.country ||
    seller.countryIso ||
    seller.location?.country ||
    seller.location;

  return `${slugify(compactJoin(name, country), "verified-seller")}-${id}`;
};

export const buildSellerPath = (seller = {}) => {
  const slug = buildSellerSlug(seller);
  return slug ? `/seller/${slug}` : "";
};
