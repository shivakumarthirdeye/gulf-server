import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { generateInvoicePdf, verifyInvoiceDownloadToken } from "./invoicePdf.service.js";
import {
  getPaymentInvoiceService,
  getDealerBillingInvoiceService,
  getAdvertisementDownloadInvoiceService,
} from "./invoice.service.js";
import {
  getPaymentStatusService,
  processTapReturnService,
  processTapWebhookService,
} from "./payment.service.js";

export const handleTapReturn = asyncHandler(async (req, res) => {
  const result = await processTapReturnService(req.validated.query.tap_id);

  return ApiResponse(res, 200, result, "Payment status verified");
});

export const handleTapWebhook = asyncHandler(async (req, res) => {
  await processTapWebhookService({
    payload: req.body,
    headers: req.headers,
  });

  return res.status(200).json({ success: true });
});

export const getPaymentStatus = asyncHandler(async (req, res) => {
  const result = await getPaymentStatusService({
    paymentId: req.validated.params.paymentId,
    userId: req.auth.userId,
  });

  return ApiResponse(res, 200, result, "Payment status fetched");
});

export const getPaymentInvoice = asyncHandler(async (req, res) => {
  const invoice = await getPaymentInvoiceService({
    paymentId: req.validated.params.paymentId,
    userId: req.auth.userId,
  });

  return ApiResponse(res, 200, invoice, "Invoice fetched");
});

export const getAdminPaymentInvoice = asyncHandler(async (req, res) => {
  const invoice = await getPaymentInvoiceService({
    paymentId: req.validated.params.paymentId,
    allowAdmin: true,
  });

  return ApiResponse(res, 200, invoice, "Invoice fetched");
});

const sendInvoicePdf = async (res, options, invoiceService = getPaymentInvoiceService) => {
  const invoice = await invoiceService(options);
  const pdf = await generateInvoicePdf(invoice);
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${invoice.invoiceNumber.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf"`,
    "Access-Control-Expose-Headers": "Content-Disposition",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  });
  return res.send(pdf);
};

export const downloadPaymentInvoice = asyncHandler(async (req, res) => sendInvoicePdf(res, {
  paymentId: req.validated.params.paymentId, userId: req.auth.userId,
}));

export const downloadAdminPaymentInvoice = asyncHandler(async (req, res) => sendInvoicePdf(res, {
  paymentId: req.validated.params.paymentId, allowAdmin: true,
}));

export const downloadLinkedPaymentInvoice = asyncHandler(async (req, res) => {
  const paymentId = req.validated.params.paymentId;
  const userId = verifyInvoiceDownloadToken(req.query.token, paymentId);
  return sendInvoicePdf(res, { paymentId, userId });
});

export const downloadDealerBillingInvoice = asyncHandler(async (req, res) => sendInvoicePdf(res, {
  subscriptionId: req.validated.params.paymentId, userId: req.auth.userId,
}, getDealerBillingInvoiceService));

export const downloadAdvertisementInvoice = asyncHandler(async (req, res) => sendInvoicePdf(res, {
  advertisementId: req.validated.params.paymentId, userId: req.auth.userId,
}, getAdvertisementDownloadInvoiceService));
