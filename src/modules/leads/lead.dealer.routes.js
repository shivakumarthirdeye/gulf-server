import { Router } from "express";

import { authenticateUser } from "../../middlewares/authUser.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import { exportDealerLeads, getDealerLeads } from "./lead.controller.js";
import { leadListQuerySchema } from "./lead.validation.js";

const router = Router();

router.use(authenticateUser);

router.get("/", validateRequest(leadListQuerySchema, "query"), getDealerLeads);
router.get("/export", exportDealerLeads);

export default router;
