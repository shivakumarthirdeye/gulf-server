import { Router } from "express";

import authenticateUser, {
  optionalAuthenticateUser,
} from "../../middlewares/authUser.middleware.js";
import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import { notificationTokenLimiter } from "../../middlewares/security.middleware.js";
import {
  getAdminNotifications,
  getMyNotifications,
  readAllNotifications,
  readNotification,
  registerBrowserToken,
  sendAdminNotification,
  unregisterBrowserToken,
} from "./notification.controller.js";

const router = Router();

router.post(
  "/tokens",
  notificationTokenLimiter,
  optionalAuthenticateUser,
  registerBrowserToken
);
router.delete(
  "/tokens",
  notificationTokenLimiter,
  optionalAuthenticateUser,
  unregisterBrowserToken
);
router.get("/admin", authenticateAdmin, getAdminNotifications);
router.post("/admin/send", authenticateAdmin, sendAdminNotification);
router.get("/", authenticateUser, getMyNotifications);
router.patch("/read-all", authenticateUser, readAllNotifications);
router.patch("/:notificationId/read", authenticateUser, readNotification);

export default router;
