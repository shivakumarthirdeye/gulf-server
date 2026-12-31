import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  createFeedSourceService,
  listFeedListingsService,
  listFeedSourcesService,
  listFeedSyncRunsService,
  updateFeedSourceService,
} from "./feedSource.service.js";
import { previewFeedSource, syncFeedSource } from "./feedSync.service.js";
import { FEED_SYNC_TRIGGER, getFeedImportConfig } from "./feedImport.config.js";

export const listFeedSources = asyncHandler(async (req, res) => {
  const sources = await listFeedSourcesService();
  const { schedulerEnabled, allowLive } = getFeedImportConfig();
  return ApiResponse(res, 200, { sources, schedulerEnabled, allowLive }, "Feed sources fetched");
});

export const createFeedSource = asyncHandler(async (req, res) => {
  const source = await createFeedSourceService(req.admin?._id, req.validated.body);
  return ApiResponse(res, 201, source, "Feed source created");
});

export const updateFeedSource = asyncHandler(async (req, res) => {
  const source = await updateFeedSourceService(req.validated.params.id, req.validated.body);
  return ApiResponse(res, 200, source, "Feed source updated");
});

export const previewFeed = asyncHandler(async (req, res) => {
  const result = await previewFeedSource(req.validated.params.id);
  return ApiResponse(res, 200, result, "Feed preview ready - nothing was saved");
});

export const syncFeedNow = asyncHandler(async (req, res) => {
  const run = await syncFeedSource(req.validated.params.id, { trigger: FEED_SYNC_TRIGGER.MANUAL });
  return ApiResponse(res, 200, run, run.message || "Sync finished");
});

export const listFeedRuns = asyncHandler(async (req, res) => {
  const runs = await listFeedSyncRunsService(req.validated.params.id, req.query.limit);
  return ApiResponse(res, 200, runs, "Sync history fetched");
});

export const listFeedListings = asyncHandler(async (req, res) => {
  const result = await listFeedListingsService(req.validated.params.id, req.query);
  return ApiResponse(res, 200, result, "Imported listings fetched");
});
