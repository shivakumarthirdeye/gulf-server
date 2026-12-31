import jwt from "jsonwebtoken";

import User from "../modules/user/user.model.js";
import { serializeUser } from "../utils/user.utils.js";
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

export const authenticateUser = asyncHandler(async (req, res, next) => {
  const accessToken = getAccessToken(req);

  if (!accessToken) {
    throw new ApiError(401, "User access token is required");
  }

  let decodedToken;

  try {
    decodedToken = jwt.verify(
      accessToken,
      process.env.JWT_ACCESS_SECRET
    );
  } catch (error) {
    throw new ApiError(401, "Invalid or expired access token");
  }

  if (decodedToken.accountType !== "USER") {
    throw new ApiError(
      403,
      "This route is available only for users"
    );
  }

  const user = await User.findById(decodedToken.userId);

  if (!user) {
    throw new ApiError(401, "User account not found");
  }

  if (!user.isActive) {
    throw new ApiError(403, "Your account is inactive");
  }

  req.user = user;

  req.auth = {
    userId: user._id,
    accountType: "USER",
    userAccountType: user.accountType,
  };

  req.currentUser = serializeUser(user);

  next();
});

export const optionalAuthenticateUser = asyncHandler(async (req, res, next) => {
  const accessToken = getAccessToken(req);

  if (!accessToken) {
    return next();
  }

  let decodedToken;

  try {
    decodedToken = jwt.verify(accessToken, process.env.JWT_ACCESS_SECRET);
  } catch {
    return next();
  }

  if (decodedToken.accountType !== "USER") {
    return next();
  }

  const user = await User.findById(decodedToken.userId).select().lean();

  if (!user || !user.isActive) {
    return next();
  }

  req.user = user;
  req.auth = {
    userId: user._id,
    accountType: "USER",
    userAccountType: user.accountType,
  };
  req.currentUser = serializeUser(user);

  return next();
});

// Default export for compatibility
export default authenticateUser;
