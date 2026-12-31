import jwt from "jsonwebtoken";
import Admin from "../modules/admin/admin.model.js";
import ApiError from "../utils/ApiError.js";
import asyncHandler from "../utils/asyncHandler.js";

const getAccessToken = (req) => {
  const authorizationHeader = req.headers.authorization;

  if (
    authorizationHeader &&
    authorizationHeader.startsWith("Bearer ")
  ) {
    return authorizationHeader.split(" ")[1];
  }

  return null;
};

export const authenticateAdmin = asyncHandler(async (req, res, next) => {
  try {
    const accessToken = getAccessToken(req);

    if (!accessToken) {
      throw ApiError(401, "Admin access token is required");
    }

    let decodedToken;

    try {
      decodedToken = jwt.verify(
        accessToken,
        process.env.JWT_ACCESS_SECRET
      );
    } catch {
      throw ApiError(401, "Invalid or expired access token");
    }

    if (decodedToken.accountType !== "ADMIN") {
      throw ApiError(403, "This route is available only for admins");
    }

    const admin = await Admin.findById(decodedToken.adminId).select(
      "name email role isActive"
    );

    if (!admin) {
      throw ApiError(401, "Admin account not found");
    }

    if (!admin.isActive) {
      throw ApiError(403, "Your admin account is inactive");
    }

    req.admin = admin;
    req.auth = {
      adminId: admin._id,
      role: admin.role,
      accountType: "ADMIN",
    };

    next();
  } catch (error) {
    if (error.statusCode !== 401 && error.statusCode !== 403) {
      console.error(
        error.stack || "[authAdmin.middleware.js] Unknown authentication error"
      );
    }

    next(error);
  }
});

export const optionalAuthenticateAdmin = asyncHandler(async (req, res, next) => {
  const accessToken = getAccessToken(req);

  if (!accessToken || req.auth?.accountType) {
    return next();
  }

  let decodedToken;

  try {
    decodedToken = jwt.verify(accessToken, process.env.JWT_ACCESS_SECRET);
  } catch {
    return next();
  }

  if (decodedToken.accountType !== "ADMIN") {
    return next();
  }

  const admin = await Admin.findById(decodedToken.adminId).select(
    "name email role isActive"
  );

  if (!admin || !admin.isActive) {
    return next();
  }

  req.admin = admin;
  req.auth = {
    adminId: admin._id,
    role: admin.role,
    accountType: "ADMIN",
  };

  return next();
});

export const authorizeAdminRoles = (...allowedRoles) => {
  return (req, res, next) => {
    try {
      if (!req.admin) {
        throw ApiError(401, "Admin authentication is required");
      }

      if (!allowedRoles.includes(req.admin.role)) {
        throw ApiError(
          403,
          "You do not have permission to perform this action"
        );
      }

      next();
    } catch (error) {
      if (error.statusCode !== 401 && error.statusCode !== 403) {
        console.error(
          error.stack || "[authAdmin.middleware.js] Unknown authorization error"
        );
      }

      next(error);
    }
  };
};
