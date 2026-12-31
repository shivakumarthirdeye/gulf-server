import mongoose from "mongoose";

import { FEED_SYNC_STATUS, FEED_SYNC_TRIGGER } from "./feedImport.config.js";
import { syncSummarySchema } from "./feedSource.model.js";

const { Schema, model } = mongoose;

const runIssueSchema = new Schema(
  {
    externalId: { type: String, default: "" },
    title: { type: String, default: "" },
    level: { type: String, enum: ["SKIPPED", "FAILED", "WARNING"], default: "WARNING" },
    reason: { type: String, default: "" },
  },
  { _id: false },
);

// History of each sync / preview, kept 90 days for the admin page.
const feedSyncRunSchema = new Schema(
  {
    source: { type: Schema.Types.ObjectId, ref: "FeedSource", required: true },
    trigger: { type: String, enum: Object.values(FEED_SYNC_TRIGGER), required: true },
    startedAt: { type: Date, default: Date.now },
    finishedAt: { type: Date, default: null },
    status: { type: String, enum: [...Object.values(FEED_SYNC_STATUS), "RUNNING"], default: "RUNNING" },
    message: { type: String, default: "" },
    summary: { type: syncSummarySchema, default: () => ({}) },
    issues: { type: [runIssueSchema], default: [] },
    issueCount: { type: Number, default: 0 },
    removalsSuspended: { type: Boolean, default: false },
  },
  { timestamps: true, collection: "feed_sync_runs" },
);

feedSyncRunSchema.index({ source: 1, startedAt: -1 });
feedSyncRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

const FeedSyncRun = mongoose.models.FeedSyncRun || model("FeedSyncRun", feedSyncRunSchema);

export default FeedSyncRun;
