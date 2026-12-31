import { Router } from "express";

import { authenticateUser } from "../../middlewares/authUser.middleware.js";
import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  getAdminPaymentInvoice,
  downloadPaymentInvoice,
  downloadAdminPaymentInvoice,
  downloadLinkedPaymentInvoice,
  downloadDealerBillingInvoice,
  downloadAdvertisementInvoice,
  getPaymentInvoice,
  getPaymentStatus,
  handleTapReturn,
  handleTapWebhook,
} from "./payment.controller.js";
import {
  paymentStatusParamSchema,
  tapReturnSchema,
} from "./payment.validation.js";

const router = Router();

router.get(
  "/tap/return",
  validateRequest(tapReturnSchema, "query"),
  handleTapReturn,
);

router.post("/tap/webhook", handleTapWebhook);

router.get("/dealer-subscriptions/:paymentId/invoice/download", authenticateUser,
  validateRequest(paymentStatusParamSchema, "params"), downloadDealerBillingInvoice);
router.get("/advertisements/:paymentId/invoice/download", authenticateUser,
  validateRequest(paymentStatusParamSchema, "params"), downloadAdvertisementInvoice);

router.get("/admin/:paymentId/invoice/download", authenticateAdmin,
  validateRequest(paymentStatusParamSchema, "params"), downloadAdminPaymentInvoice);
router.get("/:paymentId/invoice/download", authenticateUser,
  validateRequest(paymentStatusParamSchema, "params"), downloadPaymentInvoice);
router.get("/:paymentId/invoice/download-link",
  validateRequest(paymentStatusParamSchema, "params"), downloadLinkedPaymentInvoice);

router.get(
  "/admin/:paymentId/invoice",
  authenticateAdmin,
  validateRequest(paymentStatusParamSchema, "params"),
  getAdminPaymentInvoice,
);

router.get(
  "/:paymentId/invoice",
  authenticateUser,
  validateRequest(paymentStatusParamSchema, "params"),
  getPaymentInvoice,
);

router.get(
  "/:paymentId/status",
  authenticateUser,
  validateRequest(paymentStatusParamSchema, "params"),
  getPaymentStatus,
);

export default router;
