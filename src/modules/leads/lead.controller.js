import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  createLeadService,
  createSellerLeadService,
  getAdminLeadAnalyticsService,
  getAdminListingLeadsService,
  getDealerLeadsService,
  getReceivedLeadsService,
  getSentLeadsService,
} from "./lead.service.js";
import { resolveLanguage } from "../translation/translation.service.js";
const csvEscape = (value = "") => {
  const text = String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
};

const toCsv = (leads = []) => {
  const headers = [
    "Customer",
    "Enquiry",
    "Business",
    "Contact Method",
    "Message",
    "Mobile Number",
    "Email Address",
    "Created At",
  ];
  const rows = leads.map((lead) => [
    lead.customerName,
    lead.vehicleTitle,
    lead.businessName,
    lead.contactMethod,
    lead.message,
    lead.mobileNumber,
    lead.email,
    lead.createdAt ? new Date(lead.createdAt).toISOString() : "",
  ]);

  return [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\n");
};

export const createLead = asyncHandler(async (req, res) => {
  const lead = await createLeadService(
    req.user || null,
    req.validated.params.listingId,
    req.validated.body,
  );

  return ApiResponse(res, 201, lead, "Enquiry sent successfully");
});

export const createSellerLead = asyncHandler(async (req, res) => {
  const lead = await createSellerLeadService(
    req.user || null,
    req.validated.params.sellerId,
    req.validated.body,
  );

  return ApiResponse(res, 201, lead, "Seller enquiry sent successfully");
});

export const getSentLeads = asyncHandler(async (req, res) => {
  const result = await getSentLeadsService(
    req.user,
    req.validated.query,
    resolveLanguage(req),
  );

  return ApiResponse(res, 200, result, "Enquiries fetched successfully");
});

export const getReceivedLeads = asyncHandler(async (req, res) => {
  const result = await getReceivedLeadsService(
    req.user._id,
    req.validated.query,
    resolveLanguage(req),
  );

  return ApiResponse(res, 200, result, "Received leads fetched successfully");
});

export const getDealerLeads = asyncHandler(async (req, res) => {
  const result = await getDealerLeadsService(req.user._id, req.validated.query);

  return ApiResponse(res, 200, result, "Dealer leads fetched successfully");
});

export const exportDealerLeads = asyncHandler(async (req, res) => {
  const result = await getDealerLeadsService(req.user._id, { page: 1, limit: 100 });

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=leads-export.csv");

  return res.status(200).send(toCsv(result.leads));
});

export const getAdminListingLeads = asyncHandler(async (req, res) => {
  const result = await getAdminListingLeadsService(req.validated.query);

  return ApiResponse(res, 200, result, "Admin listing leads fetched successfully");
});

export const getAdminLeadAnalytics = asyncHandler(async (req, res) => {
  const result = await getAdminLeadAnalyticsService(req.validated.query);

  return ApiResponse(res, 200, result, "Lead analytics fetched successfully");
});
