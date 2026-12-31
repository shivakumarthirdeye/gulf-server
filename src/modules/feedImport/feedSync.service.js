import VehicleListing, { LISTING_SOURCES } from "../vehicleListing/vehicleListing.model.js";
import User from "../user/user.model.js";
import Dealer from "../dealer/dealer.model.js";
import ApiError from "../../utils/ApiError.js";
import FeedSource from "./feedSource.model.js";
import FeedListingLink from "./feedListingLink.model.js";
import FeedSyncRun from "./feedSyncRun.model.js";
import { fetchFeedText } from "./feedFetcher.js";
import { parseAutomaxFeed } from "./automaxFeed.parser.js";
import { mapAutomaxListing } from "./automaxFeed.mapper.js";
import { buildListingFields, hashListingFields, loadCatalogContext } from "./feedListing.builder.js";
import {
  FEED_LISTING_STATUS,
  FEED_SYNC_STATUS,
  FEED_SYNC_TRIGGER,
  FEED_VISIBILITY,
  MAX_RUN_ISSUES,
  SAFE_REMOVAL_MIN_ACTIVE,
  SAFE_REMOVAL_RATIO,
  getEffectiveFeedVisibility,
  getFeedImportConfig,
} from "./feedImport.config.js";

/*
| Syncs one vendor feed into GulfInCart listings.
|
|   new car in feed           -> new dealer listing: DRAFT in test mode (HIDDEN),
|                                PUBLISHED only for a LIVE feed on a server that allows it
|   car changed in feed       -> feed-owned fields updated
|   car gone from feed / sold -> listing hidden (isActive=false), never deleted
|   car back in feed          -> listing shown again (only if WE hid it)
|
| Never touched: listings deleted by an admin/dealer, blocks set by an admin,
| a dealer's own "inactive" switch, views, leads, promotions.
*/

// Listing contact details the dealer may have edited on GulfInCart; the feed has none.
const PRESERVED_VEHICLE_INFO_FIELDS = [
  "mobileNumber", "whatsappNumber", "whatsappAvailable", "contactEmail", "googleMapLink", "sellerName", "vinNumber",
];

const generateListingId = () => `VL-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`;

const createUniqueListingId = async () => {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const listingId = generateListingId();
    // eslint-disable-next-line no-await-in-loop
    if (!(await VehicleListing.exists({ listingId }))) return listingId;
  }
  throw new Error("Could not generate a unique listing id");
};

const emptySummary = () => ({
  inFeed: 0, created: 0, updated: 0, unchanged: 0, hidden: 0, restored: 0, skipped: 0, failed: 0,
});

const resolveSeller = async (source) => {
  const user = await User.findOne({ _id: source.dealerUser, isActive: { $ne: false } })
    .select("_id fullName email dealerProfile accountType");
  if (!user) throw new Error("The dealer account for this feed is missing or inactive");

  const dealer = source.dealer
    ? await Dealer.findOne({ _id: source.dealer, user: user._id, isDeleted: { $ne: true } }).select("_id status business.name")
    : await Dealer.findOne({ user: user._id, isDeleted: { $ne: true } }).select("_id status business.name");
  if (!dealer || dealer.status !== "APPROVED") {
    throw new Error("The dealer account for this feed is not an approved dealer");
  }

  return {
    user,
    dealer,
    sellerName: dealer.business?.name || user.dealerProfile?.businessName || user.fullName || "",
  };
};

const applyFields = (listing, fields) => {
  const preserved = {};
  for (const name of PRESERVED_VEHICLE_INFO_FIELDS) {
    const value = listing.vehicleInfo?.[name];
    if (value !== undefined && value !== null && value !== "") preserved[name] = value;
  }
  listing.set({
    category: fields.category,
    listingType: fields.listingType,
    condition: fields.condition,
    vehicleInfo: { ...fields.vehicleInfo, ...preserved },
    specs: fields.specs,
    features: fields.features,
    media: fields.media,
    pricing: fields.pricing,
    location: {
      ...fields.location,
      // Keep a location the dealer/admin set when the feed source has none.
      governorate: fields.location.governorate || listing.location?.governorate || null,
      city: fields.location.city || listing.location?.city || null,
      showPhoneNumber: listing.location?.showPhoneNumber ?? true,
      showWhatsappNumber: listing.location?.showWhatsappNumber ?? true,
    },
  });
};

const createListing = async ({ fields, seller, now, visibility }) => {
  const isLive = visibility === FEED_VISIBILITY.LIVE;
  const listing = new VehicleListing({
    ...fields,
    owner: seller.user._id,
    dealer: seller.dealer._id,
    listingSource: LISTING_SOURCES.DEALER_BUSINESS,
    listingId: await createUniqueListingId(),
    status: FEED_LISTING_STATUS[visibility],
    isActive: true,
    isSold: false,
    isDeleted: false,
    currentStep: 11,
    submittedAt: now,
    publishedAt: isLive ? now : null,
    expiresAt: null,
  });
  await listing.save();
  return listing;
};

/*
| Puts every car of a feed in the status its visibility asks for:
|   HIDDEN -> PUBLISHED cars become DRAFT (off every public page)
|   LIVE   -> DRAFT cars become PUBLISHED
| Only flips between these two, so admin rejections, expiries and deletions
| are never touched. Returns how many cars changed.
*/
export const applyFeedVisibility = async (sourceId, visibility, now = new Date()) => {
  const listingIds = await FeedListingLink.distinct("listing", { source: sourceId });
  if (!listingIds.length) return 0;
  const scope = { _id: { $in: listingIds }, isDeleted: false };

  if (visibility === FEED_VISIBILITY.LIVE) {
    const firstTime = await VehicleListing.updateMany(
      { ...scope, status: FEED_LISTING_STATUS.HIDDEN, publishedAt: null },
      { $set: { status: FEED_LISTING_STATUS.LIVE, publishedAt: now } },
    );
    const again = await VehicleListing.updateMany(
      { ...scope, status: FEED_LISTING_STATUS.HIDDEN },
      { $set: { status: FEED_LISTING_STATUS.LIVE } },
    );
    return firstTime.modifiedCount + again.modifiedCount;
  }

  const hidden = await VehicleListing.updateMany(
    { ...scope, status: FEED_LISTING_STATUS.LIVE },
    { $set: { status: FEED_LISTING_STATUS.HIDDEN } },
  );
  return hidden.modifiedCount;
};

/*
| Downloads, parses and maps a feed without writing anything.
| Returns { items, issues, title } where items are ready-to-save listings.
*/
const prepareFeed = async (source, seller) => {
  const config = getFeedImportConfig();
  const xml = await fetchFeedText(source.url, { timeoutMs: config.fetchTimeoutMs, maxBytes: config.maxFeedBytes });
  const parsed = parseAutomaxFeed(xml);
  if (!parsed.listings.length) throw new Error("The feed contains no cars");

  const context = await loadCatalogContext();
  const items = [];
  const issues = [];
  const seenIds = new Set();

  for (const raw of parsed.listings) {
    const mapped = mapAutomaxListing(raw, { maxPhotos: source.maxPhotos, expectedCurrency: source.currency });
    if (!mapped.vehicle) {
      issues.push({ externalId: mapped.externalId || "", title: mapped.title || "", level: "SKIPPED", reason: mapped.skipReason });
      continue;
    }
    const { vehicle } = mapped;
    if (seenIds.has(vehicle.externalId)) {
      issues.push({ externalId: vehicle.externalId, title: vehicle.title, level: "SKIPPED", reason: "Duplicate vehicle id in the feed" });
      continue;
    }
    seenIds.add(vehicle.externalId);

    const built = buildListingFields(vehicle, context, source, seller.sellerName);
    if (!built.fields) {
      issues.push({ externalId: vehicle.externalId, title: vehicle.title, level: "SKIPPED", reason: built.skipReason });
      continue;
    }
    const notes = [...mapped.warnings];
    if (!built.report.brandMatched) notes.push(`Brand "${vehicle.make}" not in catalogue (saved as Other)`);
    else if (!built.report.modelMatched) notes.push(`Model "${vehicle.model}" not in catalogue (saved as Other)`);
    if (notes.length) {
      issues.push({ externalId: vehicle.externalId, title: vehicle.title, level: "WARNING", reason: notes.join("; ") });
    }

    items.push({ vehicle, fields: built.fields, report: built.report, hash: hashListingFields(built.fields) });
  }

  return { items, issues, totalInFeed: parsed.listings.length, title: parsed.title };
};

const acquireLock = async (sourceId) => {
  const now = new Date();
  const { lockMs } = getFeedImportConfig();
  return FeedSource.findOneAndUpdate(
    { _id: sourceId, $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
    { $set: { lockedUntil: new Date(now.getTime() + lockMs) } },
    { new: true },
  );
};

const capIssues = (issues) => issues.slice(0, MAX_RUN_ISSUES);

const syncStatus = (summary, removalsSuspended) =>
  summary.failed > 0 || removalsSuspended ? FEED_SYNC_STATUS.PARTIAL : FEED_SYNC_STATUS.SUCCESS;

/*
| Preview: what a sync WOULD do, without writing any listing.
*/
export const previewFeedSource = async (sourceId) => {
  const source = await FeedSource.findById(sourceId);
  if (!source) throw ApiError(404, "Feed source not found");
  const startedAt = new Date();
  const run = await FeedSyncRun.create({ source: source._id, trigger: FEED_SYNC_TRIGGER.PREVIEW, startedAt });

  try {
    const seller = await resolveSeller(source);
    const { items, issues, totalInFeed } = await prepareFeed(source, seller);
    const links = await FeedListingLink.find({ source: source._id }).select("externalId contentHash state").lean();
    const linkById = new Map(links.map((link) => [link.externalId, link]));
    const summary = emptySummary();
    summary.inFeed = totalInFeed;
    summary.skipped = issues.filter((issue) => issue.level === "SKIPPED").length;
    for (const item of items) {
      const link = linkById.get(item.vehicle.externalId);
      if (!link) summary.created += 1;
      else if (link.contentHash !== item.hash || link.state !== "ACTIVE") summary.updated += 1;
      else summary.unchanged += 1;
    }
    const inFeedIds = new Set(items.map((item) => item.vehicle.externalId));
    summary.hidden = links.filter((link) => link.state === "ACTIVE" && !inFeedIds.has(link.externalId)).length;

    Object.assign(run, {
      status: FEED_SYNC_STATUS.SUCCESS,
      finishedAt: new Date(),
      summary,
      issues: capIssues(issues),
      issueCount: issues.length,
      message: "Preview only - nothing was saved",
    });
    await run.save();

    const samples = items.slice(0, 8).map(({ vehicle, fields, report }) => ({
      externalId: vehicle.externalId,
      title: vehicle.title,
      category: report.categoryName,
      brand: report.brandMatched ? vehicle.make : `${vehicle.make} (Other)`,
      model: report.modelMatched ? vehicle.model : `${vehicle.model} (Other)`,
      year: vehicle.year,
      price: `${fields.pricing.price} ${fields.pricing.currency}`,
      condition: fields.condition,
      bodyType: fields.vehicleInfo.bodyType,
      fuelType: fields.vehicleInfo.fuelType,
      mileageKm: fields.vehicleInfo.mileage,
      photos: fields.media.images.length,
      coverPhoto: fields.media.images[0]?.url || null,
    }));
    return { run: run.toObject(), samples };
  } catch (error) {
    Object.assign(run, { status: FEED_SYNC_STATUS.FAILED, finishedAt: new Date(), message: error.message });
    await run.save();
    throw ApiError(error.statusCode || 422, error.message);
  }
};

/*
| Full sync. Writes listings. Only one sync per source can run at a time.
*/
export const syncFeedSource = async (sourceId, { trigger = FEED_SYNC_TRIGGER.MANUAL } = {}) => {
  const source = await acquireLock(sourceId);
  if (!source) {
    const exists = await FeedSource.exists({ _id: sourceId });
    throw ApiError(exists ? 409 : 404, exists ? "A sync for this feed is already running" : "Feed source not found");
  }

  const startedAt = new Date();
  const summary = emptySummary();
  let issues = [];
  let removalsSuspended = false;
  let status = FEED_SYNC_STATUS.FAILED;
  let message = "";
  const run = await FeedSyncRun.create({ source: source._id, trigger, startedAt });

  try {
    // Test mode unless this feed is LIVE *and* the server allows going live.
    const visibility = getEffectiveFeedVisibility(source);
    await applyFeedVisibility(source._id, visibility, startedAt);

    const seller = await resolveSeller(source);
    const prepared = await prepareFeed(source, seller);
    issues = prepared.issues;
    summary.inFeed = prepared.totalInFeed;
    summary.skipped = issues.filter((issue) => issue.level === "SKIPPED").length;

    for (const item of prepared.items) {
      const { externalId, title } = item.vehicle;
      try {
        // eslint-disable-next-line no-await-in-loop
        const link = await FeedListingLink.findOne({ source: source._id, externalId });
        // eslint-disable-next-line no-await-in-loop
        const listing = link ? await VehicleListing.findById(link.listing).select("+isDeleted") : null;

        if (link && listing?.isDeleted) {
          // Removed on GulfInCart by an admin or the dealer: respect it, don't re-create.
          link.lastSeenAt = startedAt;
          link.missingSince = null;
          // eslint-disable-next-line no-await-in-loop
          await link.save();
          summary.skipped += 1;
          issues.push({ externalId, title, level: "SKIPPED", reason: "Listing was deleted on GulfInCart; not re-created" });
          continue;
        }

        if (!listing) {
          // eslint-disable-next-line no-await-in-loop
          const created = await createListing({ fields: item.fields, seller, now: startedAt, visibility });
          // eslint-disable-next-line no-await-in-loop
          await FeedListingLink.findOneAndUpdate(
            { source: source._id, externalId },
            {
              $set: {
                listing: created._id, contentHash: item.hash, state: "ACTIVE", hiddenByFeed: false,
                lastSeenAt: startedAt, missingSince: null,
              },
              $setOnInsert: { firstSeenAt: startedAt },
            },
            { upsert: true },
          );
          summary.created += 1;
          continue;
        }

        let changed = false;
        if (link.contentHash !== item.hash) {
          applyFields(listing, item.fields);
          changed = true;
        }
        if (link.hiddenByFeed) {
          listing.isActive = true;
          changed = true;
          summary.restored += 1;
        }
        // eslint-disable-next-line no-await-in-loop
        if (changed) await listing.save();
        if (link.contentHash !== item.hash) summary.updated += 1;
        else if (!link.hiddenByFeed) summary.unchanged += 1;

        Object.assign(link, {
          contentHash: item.hash, state: "ACTIVE", hiddenByFeed: false, lastSeenAt: startedAt, missingSince: null,
        });
        // eslint-disable-next-line no-await-in-loop
        await link.save();
      } catch (error) {
        summary.failed += 1;
        issues.push({ externalId, title, level: "FAILED", reason: error.message || "Could not save this car" });
      }
    }

    // Cars that left the feed (sold / removed by the vendor).
    const activeLinks = await FeedListingLink.find({ source: source._id, state: "ACTIVE", lastSeenAt: { $lt: startedAt } });
    const activeTotal = activeLinks.length + prepared.items.length;
    removalsSuspended = activeLinks.length > 0 &&
      activeTotal >= SAFE_REMOVAL_MIN_ACTIVE &&
      prepared.items.length < activeTotal * SAFE_REMOVAL_RATIO;

    if (removalsSuspended) {
      issues.push({
        level: "WARNING",
        reason: `${activeLinks.length} cars are missing from the feed, which is more than half of our listings. They were NOT hidden, in case the feed is broken. They will be hidden on the next sync if they are still missing.`,
      });
    } else {
      for (const link of activeLinks) {
        try {
          // eslint-disable-next-line no-await-in-loop
          const listing = await VehicleListing.findById(link.listing).select("+isDeleted");
          let hiddenByFeed = false;
          if (listing && !listing.isDeleted && listing.isActive) {
            listing.isActive = false;
            // eslint-disable-next-line no-await-in-loop
            await listing.save();
            hiddenByFeed = true;
            summary.hidden += 1;
          }
          Object.assign(link, { state: "REMOVED", hiddenByFeed, missingSince: link.missingSince || startedAt });
          // eslint-disable-next-line no-await-in-loop
          await link.save();
        } catch (error) {
          summary.failed += 1;
          issues.push({ externalId: link.externalId, level: "FAILED", reason: `Could not hide: ${error.message}` });
        }
      }
    }

    status = syncStatus(summary, removalsSuspended);
    message = status === FEED_SYNC_STATUS.SUCCESS ? "Sync completed" : "Sync completed with some problems";
  } catch (error) {
    status = FEED_SYNC_STATUS.FAILED;
    message = error.message || "Sync failed";
    console.error("[feedImport] sync failed", { source: String(source._id), message });
  } finally {
    const finishedAt = new Date();
    const fresh = await FeedSource.findById(source._id).select("enabled syncIntervalHours");
    const intervalMs = (fresh?.syncIntervalHours || source.syncIntervalHours) * 60 * 60 * 1000;
    await FeedSource.updateOne(
      { _id: source._id },
      {
        $set: {
          lockedUntil: null,
          lastSync: { startedAt, finishedAt, status, message, summary },
          nextSyncAt: fresh?.enabled ? new Date(finishedAt.getTime() + intervalMs) : null,
        },
      },
    );
    Object.assign(run, {
      finishedAt, status, message, summary, removalsSuspended,
      issues: capIssues(issues), issueCount: issues.length,
    });
    await run.save().catch((error) => console.error("[feedImport] could not save run", error?.message));
  }

  return run.toObject();
};
