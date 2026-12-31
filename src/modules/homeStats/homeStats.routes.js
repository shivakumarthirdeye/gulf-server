import { Router } from "express";

import { getHomeStats, recordSiteVisitor } from "./homeStats.controller.js";

const router = Router();

router.get("/", getHomeStats);
router.post("/visitors", recordSiteVisitor);

export default router;
