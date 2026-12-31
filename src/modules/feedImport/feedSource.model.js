import mongoose from "mongoose";

import {
  DEFAULT_MAX_PHOTOS,
  DEFAULT_SYNC_INTERVAL_HOURS,
  FEED_FORMATS,
  FEED_SYNC_STATUS,
  FEED_VISIBILITY,
  MAX_PHOTOS_LIMIT,
  SUPPORTED_FEED_COUNTRIES,
} from "./feedImport.config.js";

const { Schema, model } = mongoose;

const syncSummarySchema = new Schema(
  {
    inFeed: { type: Number, default: 0 },
    created: { type: Number, default: 0 },
    updated: { type: Number, default: 0 },
    unchanged: { type: Number, default: 0 },
    hidden: { type: Number, default: 0 },
    restored: { type: Number, default: 0 },
    skipped: { type: Number, default: 0 },
    failed: { type: Number, default: 0 },
  },
  { _id: false },
);

// One vendor feed URL (e.g. AutoMax UAE) and the dealer account its cars belong to.
const feedSourceSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    url: { type: String, required: true, trim: true, maxlength: 500 },
    format: { type: String, enum: Object.values(FEED_FORMATS), default: FEED_FORMATS.AUTOMAX_XML },
    country: { type: String, enum: Object.keys(SUPPORTED_FEED_COUNTRIES), required: true },
    currency: { type: String, required: true, uppercase: true, trim: true, maxlength: 3 },
    dealerUser: { type: Schema.Types.ObjectId, ref: "User", required: true },
    dealer: { type: Schema.Types.ObjectId, ref: "Dealer", default: null },
    enabled: { type: Boolean, default: false },
    // Test mode by default: HIDDEN cars are saved as drafts that customers never see.
    visibility: { type: String, enum: Object.values(FEED_VISIBILITY), default: FEED_VISIBILITY.HIDDEN },
    syncIntervalHours: { type: Number, min: 1, max: 168, default: DEFAULT_SYNC_INTERVAL_HOURS },
    maxPhotos: { type: Number, min: 1, max: MAX_PHOTOS_LIMIT, default: DEFAULT_MAX_PHOTOS },
    // The feed has no showroom location, so it is set per source by the admin.
    defaultLocation: {
      governorate: { type: String, trim: true, maxlength: 120, default: "" },
      city: { type: String, trim: true, maxlength: 120, default: "" },
    },
    lastSync: {
      startedAt: { type: Date, default: null },
      finishedAt: { type: Date, default: null },
      status: { type: String, enum: [...Object.values(FEED_SYNC_STATUS), null], default: null },
      message: { type: String, default: "" },
      summary: { type: syncSummarySchema, default: () => ({}) },
    },
    nextSyncAt: { type: Date, default: null },
    lockedUntil: { type: Date, default: null },
    createdByAdmin: { type: Schema.Types.ObjectId, ref: "Admin", default: null },
  },
  { timestamps: true, collection: "feed_sources" },
);

feedSourceSchema.index({ url: 1 }, { unique: true });
feedSourceSchema.index({ enabled: 1, nextSyncAt: 1 });

export { syncSummarySchema };

const FeedSource = mongoose.models.FeedSource || model("FeedSource", feedSourceSchema);

export default FeedSource;
