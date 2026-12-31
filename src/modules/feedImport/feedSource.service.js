import mongoose from "mongoose";

import ApiError from "../../utils/ApiError.js";
import User from "../user/user.model.js";
import Dealer from "../dealer/dealer.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import FeedSource from "./feedSource.model.js";
import FeedListingLink from "./feedListingLink.model.js";
import FeedSyncRun from "./feedSyncRun.model.js";
import { assertPublicHttpsUrl } from "./feedFetcher.js";
import { applyFeedVisibility } from "./feedSync.service.js";
import {
  FEED_VISIBILITY,
  SUPPORTED_FEED_COUNTRIES,
  getEffectiveFeedVisibility,
  getFeedImportConfig,
} from "./feedImport.config.js";

const findApprovedDealerByEmail = async (email) => {
  const user = await User.findOne({ email: String(email).toLowerCase().trim(), isActive: { $ne: false } })
    .select("_id fullName email dealerProfile");
  if (!user) throw ApiError(404, "No active user account with this dealer email");
  const dealer = await Dealer.findOne({ user: user._id, isDeleted: { $ne: true } }).select("_id status business.name");
  if (!dealer || dealer.status !== "APPROVED") {
    throw ApiError(400, "This account is not an approved dealer. Approve the dealer before linking a feed.");
  }
  return { user, dealer };
};

const serializeSource = (source, stats = {}) => ({
  id: String(source._id),
  name: source.name,
  url: source.url,
  format: source.format,
  country: source.country,
  countryName: SUPPORTED_FEED_COUNTRIES[source.country]?.name || source.country,
  currency: source.currency,
  enabled: source.enabled,
  // visibility = what the admin chose; effectiveVisibility = what customers actually get.
  visibility: source.visibility === FEED_VISIBILITY.LIVE ? FEED_VISIBILITY.LIVE : FEED_VISIBILITY.HIDDEN,
  effectiveVisibility: getEffectiveFeedVisibility(source),
  syncIntervalHours: source.syncIntervalHours,
  maxPhotos: source.maxPhotos,
  defaultLocation: source.defaultLocation || {},
  dealer: source.dealerUser
    ? {
      userId: String(source.dealerUser._id || source.dealerUser),
      email: source.dealerUser.email || "",
      name: source.dealerUser.dealerProfile?.businessName || source.dealerUser.fullName || "",
    }
    : null,
  lastSync: source.lastSync || null,
  nextSyncAt: source.nextSyncAt,
  isSyncing: Boolean(source.lockedUntil && source.lockedUntil > new Date()),
  listings: { active: stats.active || 0, hidden: stats.hidden || 0 },
  createdAt: source.createdAt,
  updatedAt: source.updatedAt,
});

const listingStats = async (sourceIds) => {
  const rows = await FeedListingLink.aggregate([
    { $match: { source: { $in: sourceIds } } },
    { $group: { _id: { source: "$source", state: "$state" }, count: { $sum: 1 } } },
  ]);
  const stats = new Map();
  for (const row of rows) {
    const key = String(row._id.source);
    if (!stats.has(key)) stats.set(key, { active: 0, hidden: 0 });
    stats.get(key)[row._id.state === "ACTIVE" ? "active" : "hidden"] += row.count;
  }
  return stats;
};

export const listFeedSourcesService = async () => {
  const sources = await FeedSource.find().sort({ createdAt: 1 }).populate("dealerUser", "email fullName dealerProfile");
  const stats = await listingStats(sources.map((source) => source._id));
  return sources.map((source) => serializeSource(source, stats.get(String(source._id))));
};

const getSourceOrFail = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw ApiError(404, "Feed source not found");
  const source = await FeedSource.findById(id);
  if (!source) throw ApiError(404, "Feed source not found");
  return source;
};

const nextSyncFor = (enabled, hours) => (enabled ? new Date(Date.now() + 60 * 1000) : null);

export const createFeedSourceService = async (adminId, payload) => {
  await assertPublicHttpsUrl(payload.url);
  if (await FeedSource.exists({ url: payload.url })) throw ApiError(409, "This feed URL is already added");
  const { user, dealer } = await findApprovedDealerByEmail(payload.dealerEmail);

  const source = await FeedSource.create({
    name: payload.name,
    url: payload.url,
    country: payload.country,
    currency: payload.currency || SUPPORTED_FEED_COUNTRIES[payload.country].currency,
    dealerUser: user._id,
    dealer: dealer._id,
    enabled: Boolean(payload.enabled),
    visibility: FEED_VISIBILITY.HIDDEN,
    syncIntervalHours: payload.syncIntervalHours,
    maxPhotos: payload.maxPhotos,
    defaultLocation: { governorate: payload.governorate || "", city: payload.city || "" },
    nextSyncAt: nextSyncFor(payload.enabled, payload.syncIntervalHours),
    createdByAdmin: adminId || null,
  });
  await source.populate("dealerUser", "email fullName dealerProfile");
  return serializeSource(source);
};

export const updateFeedSourceService = async (id, payload) => {
  const source = await getSourceOrFail(id);

  if (payload.url !== undefined && payload.url !== source.url) {
    await assertPublicHttpsUrl(payload.url);
    if (await FeedSource.exists({ url: payload.url, _id: { $ne: source._id } })) {
      throw ApiError(409, "This feed URL is already added");
    }
    source.url = payload.url;
  }
  if (payload.dealerEmail !== undefined) {
    const { user, dealer } = await findApprovedDealerByEmail(payload.dealerEmail);
    if (String(user._id) !== String(source.dealerUser) && await FeedListingLink.exists({ source: source._id })) {
      throw ApiError(400, "This feed already has listings for another dealer. Create a new feed source instead.");
    }
    source.dealerUser = user._id;
    source.dealer = dealer._id;
  }
  for (const key of ["name", "country", "currency", "syncIntervalHours", "maxPhotos"]) {
    if (payload[key] !== undefined) source[key] = payload[key];
  }
  if (payload.governorate !== undefined) source.defaultLocation.governorate = payload.governorate;
  if (payload.city !== undefined) source.defaultLocation.city = payload.city;
  if (payload.enabled !== undefined) {
    if (payload.enabled && !source.enabled) source.nextSyncAt = nextSyncFor(true, source.syncIntervalHours);
    if (!payload.enabled) source.nextSyncAt = null;
    source.enabled = payload.enabled;
  }
  const visibilityChanged = payload.visibility !== undefined && payload.visibility !== source.visibility;
  if (visibilityChanged) {
    if (payload.visibility === FEED_VISIBILITY.LIVE && !getFeedImportConfig().allowLive) {
      throw ApiError(403, "Going live is locked on this server. Imported cars stay hidden (test mode) until the server allows going live.");
    }
    source.visibility = payload.visibility;
  }

  await source.save();
  // Apply the new visibility to the cars right away, not only at the next sync.
  if (visibilityChanged) await applyFeedVisibility(source._id, getEffectiveFeedVisibility(source));
  await source.populate("dealerUser", "email fullName dealerProfile");
  const stats = await listingStats([source._id]);
  return serializeSource(source, stats.get(String(source._id)));
};

export const listFeedSyncRunsService = async (id, limit = 20) => {
  const source = await getSourceOrFail(id);
  return FeedSyncRun.find({ source: source._id }).sort({ startedAt: -1 }).limit(Math.min(Number(limit) || 20, 50)).lean();
};

// Imported listings of a source, newest first (admin overview).
export const listFeedListingsService = async (id, { page = 1, limit = 20 } = {}) => {
  const source = await getSourceOrFail(id);
  const pageSize = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * pageSize;
  const [links, total] = await Promise.all([
    FeedListingLink.find({ source: source._id }).sort({ state: 1, updatedAt: -1 }).skip(skip).limit(pageSize).lean(),
    FeedListingLink.countDocuments({ source: source._id }),
  ]);
  const listings = await VehicleListing.find({ _id: { $in: links.map((link) => link.listing) } })
    .select("listingId status isActive vehicleInfo.title pricing media.featuredImage category")
    .populate("category", "name")
    .lean();
  const byId = new Map(listings.map((listing) => [String(listing._id), listing]));
  return {
    total,
    page: Math.max(Number(page) || 1, 1),
    limit: pageSize,
    items: links.map((link) => {
      const listing = byId.get(String(link.listing));
      return {
        externalId: link.externalId,
        state: link.state,
        lastSeenAt: link.lastSeenAt,
        missingSince: link.missingSince,
        listing: listing
          ? {
            id: String(listing._id),
            listingId: listing.listingId,
            title: listing.vehicleInfo?.title || "",
            price: listing.pricing?.price ?? null,
            currency: listing.pricing?.currency || "",
            category: listing.category?.name || "",
            isActive: listing.isActive,
            status: listing.status,
            coverPhoto: listing.media?.featuredImage?.url || null,
          }
          : null,
      };
    }),
  };
};
