import { Router } from "express";

import { authenticateUser } from "../../middlewares/authUser.middleware.js";
import { getAdvertisementSubscriptions } from "./advertisementSubscription.controller.js";

const router = Router();

router.use(authenticateUser);

router.get("/", getAdvertisementSubscriptions);

export default router;
