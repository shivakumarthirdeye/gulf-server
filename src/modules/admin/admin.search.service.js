import Advertisement from "../advertisement/advertisement.model.js";
import ContactUs from "../contactUs/contactUs.model.js";
import Dealer from "../dealer/dealer.model.js";
import Lead from "../leads/lead.model.js";
import User from "../user/user.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";

const escapeRegex = (value = "") => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const normalizeLimit = (value) => Math.min(Math.max(Number(value) || 8, 1), 10);

const mapResult = ({ id, type, label, title, subtitle, meta, status, path, createdAt }) => ({
  id: String(id),
  type,
  label,
  title: title || "Untitled",
  subtitle: subtitle || "",
  meta: meta || "",
  status: status || "",
  path,
  createdAt,
});

export const searchAdminSuggestionsService = async ({ q = "", limit = 8 }) => {
  const query = q.trim();

  if (query.length < 2) {
    return {
      query,
      items: [],
      groups: [],
    };
  }

  const safeLimit = normalizeLimit(limit);
  const searchRegex = new RegExp(escapeRegex(query), "i");

  const [
    users,
    dealers,
    listings,
    advertisements,
    leads,
    contacts,
  ] = await Promise.all([
    User.aggregate([
      {
        $match: {
          "accountDeletion.isDeleted": { $ne: true },
          $or: [
            { fullName: searchRegex },
            { email: searchRegex },
            { userId: searchRegex },
            { phone: searchRegex },
            { countryIso: searchRegex },
          ],
        },
      },
      { $sort: { createdAt: -1 } },
      { $limit: safeLimit },
      {
        $project: {
          id: "$_id",
          type: { $literal: "users" },
          label: { $literal: "User" },
          title: "$fullName",
          subtitle: "$email",
          meta: { $concat: ["User ID ", { $ifNull: ["$userId", "-"] }] },
          status: { $cond: ["$isActive", "Active", "Blocked"] },
          path: { $concat: ["/user-management/", { $toString: "$_id" }] },
          createdAt: 1,
        },
      },
    ]),
    Dealer.aggregate([
      {
        $match: {
          $or: [
            { appId: searchRegex },
            { "business.name": searchRegex },
            { "business.email": searchRegex },
            { "business.phone": searchRegex },
            { "location.country": searchRegex },
            { "location.city": searchRegex },
          ],
        },
      },
      { $sort: { updatedAt: -1 } },
      { $limit: safeLimit },
      {
        $project: {
          id: "$_id",
          type: { $literal: "dealers" },
          label: { $literal: "Dealer" },
          title: "$business.name",
          subtitle: "$business.email",
          meta: { $concat: [{ $ifNull: ["$appId", "Application"] }, " · ", { $ifNull: ["$location.country", "-"] }] },
          status: "$status",
          path: { $concat: ["/dealer-verification/applications/", { $toString: "$_id" }] },
          createdAt: "$submittedAt",
        },
      },
    ]),
    VehicleListing.aggregate([
      {
        $match: {
          isDeleted: { $ne: true },
          $or: [
            { listingId: searchRegex },
            { "vehicleInfo.title": searchRegex },
            { "vehicleInfo.vinNumber": searchRegex },
            { "vehicleInfo.companyName": searchRegex },
            { "location.country": searchRegex },
            { "location.city": searchRegex },
          ],
        },
      },
      { $sort: { updatedAt: -1 } },
      { $limit: safeLimit },
      {
        $project: {
          id: "$_id",
          type: { $literal: "listings" },
          label: { $literal: "Listing" },
          title: "$vehicleInfo.title",
          subtitle: { $concat: [{ $ifNull: ["$listingId", "-"] }, " · ", { $ifNull: ["$listingType", "Listing"] }] },
          meta: { $concat: [{ $ifNull: ["$location.city", "-"] }, ", ", { $ifNull: ["$location.country", "-"] }] },
          status: "$status",
          path: { $concat: ["/vehicle-equipment/listings/", { $toString: "$_id" }] },
          createdAt: 1,
        },
      },
    ]),
    Advertisement.aggregate([
      {
        $match: {
          isDeleted: { $ne: true },
          $or: [
            { advertisementId: searchRegex },
            { name: searchRegex },
            { category: searchRegex },
            { redirectTo: searchRegex },
            { "details.businessName": searchRegex },
            { "details.email": searchRegex },
          ],
        },
      },
      { $sort: { updatedAt: -1 } },
      { $limit: safeLimit },
      {
        $project: {
          id: "$_id",
          type: { $literal: "advertisements" },
          label: { $literal: "Advertisement" },
          title: { $ifNull: ["$details.businessName", "$name"] },
          subtitle: { $concat: [{ $ifNull: ["$advertisementId", "-"] }, " · ", { $ifNull: ["$category", "Campaign"] }] },
          meta: "$name",
          status: "$status",
          path: { $concat: ["/advertisements/requests/", { $toString: "$_id" }] },
          createdAt: 1,
        },
      },
    ]),
    Lead.aggregate([
      {
        $match: {
          $or: [
            { name: searchRegex },
            { email: searchRegex },
            { phone: searchRegex },
            { city: searchRegex },
            { message: searchRegex },
          ],
        },
      },
      { $sort: { createdAt: -1 } },
      { $limit: safeLimit },
      {
        $project: {
          id: "$_id",
          type: { $literal: "leads" },
          label: { $literal: "Lead" },
          title: "$name",
          subtitle: "$email",
          meta: { $concat: [{ $ifNull: ["$phone", "-"] }, " · ", { $ifNull: ["$city", "-"] }] },
          status: "$status",
          path: { $literal: "/lead-management" },
          createdAt: 1,
        },
      },
    ]),
    ContactUs.aggregate([
      {
        $match: {
          status: { $ne: "DELETED" },
          $or: [
            { inquiryId: searchRegex },
            { fullName: searchRegex },
            { email: searchRegex },
            { phone: searchRegex },
            { subject: searchRegex },
            { message: searchRegex },
          ],
        },
      },
      { $sort: { createdAt: -1 } },
      { $limit: safeLimit },
      {
        $project: {
          id: "$_id",
          type: { $literal: "contacts" },
          label: { $literal: "Inquiry" },
          title: "$fullName",
          subtitle: "$email",
          meta: { $concat: [{ $ifNull: ["$inquiryId", "-"] }, " · ", { $ifNull: ["$subject", "Inquiry"] }] },
          status: "$status",
          path: { $concat: ["/contact-us/", { $toString: "$_id" }] },
          createdAt: 1,
        },
      },
    ]),
  ]);

  const items = [
    ...users,
    ...dealers,
    ...listings,
    ...advertisements,
    ...leads,
    ...contacts,
  ]
    .map(mapResult)
    .sort((first, second) => new Date(second.createdAt || 0) - new Date(first.createdAt || 0))
    .slice(0, safeLimit * 3);

  const groups = Object.values(
    items.reduce((accumulator, item) => {
      if (!accumulator[item.type]) {
        accumulator[item.type] = {
          type: item.type,
          label: item.label,
          items: [],
        };
      }

      accumulator[item.type].items.push(item);
      return accumulator;
    }, {})
  );

  return {
    query,
    items,
    groups,
  };
};
