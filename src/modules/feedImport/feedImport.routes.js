import { Router } from "express";

import { authenticateAdmin, authorizeAdminRoles } from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  createFeedSource,
  listFeedListings,
  listFeedRuns,
  listFeedSources,
  previewFeed,
  syncFeedNow,
  updateFeedSource,
} from "./feedImport.controller.js";
import {
  createFeedSourceSchema,
  feedSourceIdParamsSchema,
  updateFeedSourceSchema,
} from "./feedImport.validation.js";

/*
| Admin: vendor inventory feeds  (/api/v1/admin/feed-imports)
|   GET    /                    feed sources + last sync
|   POST   /                    add a feed source
|   PATCH  /:id                 edit / enable / disable
|   POST   /:id/preview         dry run, nothing saved
|   POST   /:id/sync            sync now
|   GET    /:id/runs            sync history
|   GET    /:id/listings        imported listings
*/
const router = Router();

router.use(authenticateAdmin, authorizeAdminRoles("SUPER_ADMIN", "ADMIN"));

const withId = validateRequest(feedSourceIdParamsSchema, "params");

router.get("/", listFeedSources);
router.post("/", validateRequest(createFeedSourceSchema), createFeedSource);
router.patch("/:id", withId, validateRequest(updateFeedSourceSchema), updateFeedSource);
router.post("/:id/preview", withId, previewFeed);
router.post("/:id/sync", withId, syncFeedNow);
router.get("/:id/runs", withId, listFeedRuns);
router.get("/:id/listings", withId, listFeedListings);

export default router;
