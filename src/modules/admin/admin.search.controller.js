import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { searchAdminSuggestionsService } from "./admin.search.service.js";

export const searchAdminSuggestions = asyncHandler(async (req, res) => {
  const result = await searchAdminSuggestionsService(req.validated.query);

  return ApiResponse(res, 200, result, "Admin search suggestions fetched");
});
