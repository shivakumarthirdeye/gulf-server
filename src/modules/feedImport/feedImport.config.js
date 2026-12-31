/*
| Vendor inventory feed import (e.g. AutoMax Group XML feeds).
|
| Safety defaults:
|   - The automatic scheduler is OFF unless FEED_IMPORT_SCHEDULER_ENABLED=true.
|   - A feed source only syncs on schedule when an admin has enabled it.
|   - Nothing runs at all until an admin creates a feed source.
|   - Test mode: every feed starts HIDDEN. Its cars are saved as DRAFT, which no
|     public page shows; only admins and the dealer account can see them.
|   - A feed can only be switched to LIVE when FEED_IMPORT_ALLOW_LIVE=true on the
|     server. Without it, LIVE is refused and a LIVE feed is treated as HIDDEN.
*/

export const FEED_VISIBILITY = Object.freeze({
  HIDDEN: "HIDDEN",
  LIVE: "LIVE",
});

// Listing status per feed visibility. DRAFT is never shown on any public page.
export const FEED_LISTING_STATUS = Object.freeze({
  HIDDEN: "DRAFT",
  LIVE: "PUBLISHED",
});

export const FEED_FORMATS = Object.freeze({
  AUTOMAX_XML: "AUTOMAX_XML",
});

export const FEED_SYNC_STATUS = Object.freeze({
  SUCCESS: "SUCCESS",
  PARTIAL: "PARTIAL",
  FAILED: "FAILED",
});

export const FEED_SYNC_TRIGGER = Object.freeze({
  SCHEDULE: "SCHEDULE",
  MANUAL: "MANUAL",
  PREVIEW: "PREVIEW",
});

export const SUPPORTED_FEED_COUNTRIES = Object.freeze({
  AE: { name: "United Arab Emirates", currency: "AED" },
  SA: { name: "Saudi Arabia", currency: "SAR" },
  BH: { name: "Bahrain", currency: "BHD" },
  KW: { name: "Kuwait", currency: "KWD" },
  QA: { name: "Qatar", currency: "QAR" },
  OM: { name: "Oman", currency: "OMR" },
});

const toPositiveInt = (value, fallback) => {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) && number > 0 ? number : fallback;
};

export const getFeedImportConfig = (env = process.env) => ({
  schedulerEnabled: env.FEED_IMPORT_SCHEDULER_ENABLED === "true",
  // Second lock for going live: without it no feed can show cars to customers.
  allowLive: env.FEED_IMPORT_ALLOW_LIVE === "true",
  // How often the scheduler checks which sources are due (not the sync interval itself).
  schedulerTickMs: toPositiveInt(env.FEED_IMPORT_SCHEDULER_TICK_MINUTES, 10) * 60 * 1000,
  fetchTimeoutMs: toPositiveInt(env.FEED_IMPORT_FETCH_TIMEOUT_SECONDS, 60) * 1000,
  maxFeedBytes: toPositiveInt(env.FEED_IMPORT_MAX_FEED_MB, 25) * 1024 * 1024,
  // A sync holds its lock this long at most; a crashed run frees itself afterwards.
  lockMs: 30 * 60 * 1000,
});

/*
| The visibility a feed's cars actually get. Anything but an explicit LIVE on a
| server that allows going live means HIDDEN, so a missing or tampered value,
| or a removed env flag, can only ever hide cars.
*/
export const getEffectiveFeedVisibility = (source, env = process.env) =>
  source?.visibility === FEED_VISIBILITY.LIVE && getFeedImportConfig(env).allowLive
    ? FEED_VISIBILITY.LIVE
    : FEED_VISIBILITY.HIDDEN;

export const DEFAULT_SYNC_INTERVAL_HOURS = 6;
export const DEFAULT_MAX_PHOTOS = 30;
export const MAX_PHOTOS_LIMIT = 60;

/*
| If a feed suddenly contains far fewer cars than we currently show, it is far
| more likely the vendor's feed is broken than that most cars sold at once.
| Below this ratio we keep existing listings instead of hiding them.
*/
export const SAFE_REMOVAL_RATIO = 0.5;
export const SAFE_REMOVAL_MIN_ACTIVE = 10;

// Bump when the mapping changes so every listing is re-written once.
export const FEED_MAPPING_VERSION = 1;

export const MAX_RUN_ISSUES = 200;
