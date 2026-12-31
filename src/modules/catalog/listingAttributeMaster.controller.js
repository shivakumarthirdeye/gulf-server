import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";
import {
  createListingAttributeMasterService,
  deleteListingAttributeMasterService,
  getListingAttributeMastersService,
  getListingAttributesForCategoryService,
  updateListingAttributeMasterService,
} from "./listingAttributeMaster.service.js";

export const getListingAttributeMasters = asyncHandler(async (req, res) => {
  const result = await getListingAttributeMastersService(req.validated.query);

  return ApiResponse(
    res,
    200,
    result,
    "Listing attributes fetched successfully",
  );
});

export const getListingAttributesForCategory = asyncHandler(async (req, res) => {
  const attributes = await getListingAttributesForCategoryService(
    req.validated.query,
  );

  return ApiResponse(
    res,
    200,
    attributes,
    "Listing attribute options fetched successfully",
  );
});

export const createListingAttributeMaster = asyncHandler(async (req, res) => {
  const attribute = await createListingAttributeMasterService(req.validated.body);

  return ApiResponse(
    res,
    201,
    attribute,
    "Listing attribute created successfully",
  );
});

export const updateListingAttributeMaster = asyncHandler(async (req, res) => {
  const attribute = await updateListingAttributeMasterService(
    req.validated.params.listingAttributeMasterId,
    req.validated.body,
  );

  return ApiResponse(
    res,
    200,
    attribute,
    "Listing attribute updated successfully",
  );
});

export const deleteListingAttributeMaster = asyncHandler(async (req, res) => {
  await deleteListingAttributeMasterService(
    req.validated.params.listingAttributeMasterId,
  );

  return ApiResponse(
    res,
    200,
    null,
    "Listing attribute deactivated successfully",
  );
});
