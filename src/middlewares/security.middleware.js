import ApiError from "../utils/ApiError.js";
import { isAllowedCorsOrigin } from "../config/cors.js";

const store = new Map();

const cleanupExpiredEntries = (now) => {
  if (store.size < 10000) {
    return;
  }

  for (const [key, value] of store.entries()) {
    if (value.resetAt <= now) {
      store.delete(key);
    }
  }
};

const getClientKey = (req) => {
  // Express resolves the client through the configured trusted proxy chain.
  // A caller-controlled first X-Forwarded-For value must not bypass limits.
  return req.ip || req.socket?.remoteAddress || "unknown";
};

const sendTooManyRequests = (res, retryAfterSeconds, message) => {
  res.setHeader("Retry-After", String(retryAfterSeconds));

  return res.status(429).json({
    success: false,
    message,
  });
};

export const secureHeaders = (req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()"
  );

  next();
};

const getRequestPath = (req) => {
  const requestPath = req.originalUrl || req.url || "";

  return requestPath.split("?")[0];
};

export const isPublicReadRequest = (req) => {
  if (req.method !== "GET") {
    return false;
  }

  const requestPath = getRequestPath(req);

  return [
    "/api/v1/catalog",
    "/api/v1/seo",
  ].some((path) => requestPath === path || requestPath.startsWith(`${path}/`)) ||
    [
      "/api/v1/advertisements",
      "/api/v1/vehicle-listings/search",
      "/api/v1/vehicle-listings/featured-dealers",
      "/api/v1/vehicle-listings/category-type-counts",
    ].some((path) => requestPath === path);
};

export const publicCacheHeaders = (req, res, next) => {
  if (!isPublicReadRequest(req)) {
    return next();
  }

  if (req.headers.authorization || req.headers.cookie) {
    res.setHeader("Cache-Control", "private, no-store");
    return next();
  }

  res.setHeader(
    "Cache-Control",
    "public, max-age=0, s-maxage=60, stale-while-revalidate=300",
  );

  return next();
};

export const createRateLimiter = ({
  windowMs,
  max,
  keyPrefix,
  message = "Too many requests. Please try again later.",
  skip,
}) => {
  return (req, res, next) => {
    if (skip?.(req)) {
      return next();
    }

    const now = Date.now();
    cleanupExpiredEntries(now);

    const clientKey = getClientKey(req);
    const key = `${keyPrefix}:${clientKey}`;
    const current = store.get(key);

    if (!current || current.resetAt <= now) {
      store.set(key, {
        count: 1,
        resetAt: now + windowMs,
      });

      return next();
    }

    current.count += 1;

    if (current.count > max) {
      const retryAfterSeconds = Math.ceil((current.resetAt - now) / 1000);
      return sendTooManyRequests(res, retryAfterSeconds, message);
    }

    return next();
  };
};

export const requireAllowedOrigin = (req, res, next) => {
  if (process.env.NODE_ENV !== "production") {
    return next();
  }

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  let requestOrigin = origin || "";

  if (!requestOrigin && referer) {
    try {
      requestOrigin = new URL(referer).origin;
    } catch {
      return next(ApiError(403, "Request origin is not allowed"));
    }
  }

  if (!requestOrigin || isAllowedCorsOrigin(requestOrigin)) {
    return next();
  }

  return next(ApiError(403, "Request origin is not allowed"));
};

export const apiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 1200,
  keyPrefix: "api",
  // User sign-in has its own limiter in the auth router.
  skip: (req) =>
    isPublicReadRequest(req) ||
    (req.method === "POST" &&
      /^\/api\/v1\/auth\/user\/login\/?$/i.test(getRequestPath(req))),
});

export const publicReadLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 3000,
  keyPrefix: "public-read",
  skip: (req) => !isPublicReadRequest(req),
});

export const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyPrefix: "auth",
  message: "Too many authentication attempts. Please try again later.",
});

export const userLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyPrefix: "user-login",
  message: "Too many sign-in attempts. Please try again later.",
});

export const otpLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  keyPrefix: "otp",
  message: "Too many OTP requests. Please try again later.",
});

export const adminCreateLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 3,
  keyPrefix: "admin-create",
  message: "Too many admin creation attempts. Please try again later.",
});

export const publicFormLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 20,
  keyPrefix: "public-form",
});

export const listingReportLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyPrefix: "listing-report",
});

export const notificationTokenLimiter = createRateLimiter({
  windowMs: 60 * 60 * 1000,
  max: 60,
  keyPrefix: "notification-token",
});
