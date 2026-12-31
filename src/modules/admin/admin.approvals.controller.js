import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { getPendingApprovalCountsService } from "./admin.approvals.service.js";

export const getPendingApprovalCounts = asyncHandler(async (req, res) => {
  const counts = await getPendingApprovalCountsService(req.validated.query);
  res.set("Cache-Control", "no-store");
  return ApiResponse(res, 200, counts, "Pending approval counts fetched");
});
