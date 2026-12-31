import FeedSource from "./feedSource.model.js";
import { syncFeedSource } from "./feedSync.service.js";
import { FEED_SYNC_TRIGGER, getFeedImportConfig } from "./feedImport.config.js";

/*
| Every few minutes: sync each ENABLED feed source whose nextSyncAt has passed.
| Runs sources one at a time. Does nothing unless
| FEED_IMPORT_SCHEDULER_ENABLED=true.
*/

let running = false;

export const runDueFeedSyncs = async () => {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const due = await FeedSource.find({
      enabled: true,
      $and: [
        { $or: [{ nextSyncAt: null }, { nextSyncAt: { $lte: now } }] },
        { $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }] },
      ],
    }).select("_id name").limit(20).lean();

    for (const source of due) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const run = await syncFeedSource(source._id, { trigger: FEED_SYNC_TRIGGER.SCHEDULE });
        console.info("[feedImport] scheduled sync", { source: source.name, status: run.status, summary: run.summary });
      } catch (error) {
        // 409 = another sync is running; anything else is already recorded on the source.
        if (error?.statusCode !== 409) console.error("[feedImport] scheduled sync error", { source: source.name, message: error?.message });
      }
    }
  } finally {
    running = false;
  }
};

export const startFeedImportScheduler = () => {
  const config = getFeedImportConfig();
  if (!config.schedulerEnabled) {
    console.info("[feedImport] scheduler disabled (set FEED_IMPORT_SCHEDULER_ENABLED=true to enable)");
    return null;
  }
  console.info("[feedImport] scheduler enabled");
  const tick = () => runDueFeedSyncs().catch((error) => console.error("[feedImport] scheduler tick failed", error?.message));
  setTimeout(tick, 30 * 1000);
  return setInterval(tick, config.schedulerTickMs);
};
