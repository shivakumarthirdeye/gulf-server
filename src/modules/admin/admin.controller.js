import asyncHandler from "../../utils/asyncHandler.js";
import ApiResponse from "../../utils/ApiResponse.js";

import { createAdminService } from "./admin.service.js";

export const createAdmin = asyncHandler(async (req, res) => {
  const { name, email, password, secret } = req.body;

  const admin = await createAdminService({
    name,
    email,
    password,
    secret,
  });

  return ApiResponse(
    res,
    201,
    admin,
    "Super Admin created successfully"
  );
});