// src/modules/dealerDashboard/dealerDashboard.routes.js

import { Router } from "express";
import { authenticateUser } from "../../middlewares/authUser.middleware.js";


import {
  getDashboardSummary,
  getDashboardMonthlyViews,
} from "./dealerDashboard.controller.js";

const router = Router();

router.use(authenticateUser);

router.get("/summary", getDashboardSummary);
router.get("/monthly-views", getDashboardMonthlyViews);

export default router;