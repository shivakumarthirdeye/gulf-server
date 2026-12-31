const developmentOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:5174",
  "http://127.0.0.1:5174",
  "http://localhost:5175",
  "http://127.0.0.1:5175",
];
const normalizeOrigin = (value) =>
  String(value || "").trim().replace(/\/$/, "");

export const getAllowedOrigins = () => {
  return new Set(
    [
      process.env.FRONTEND_URL,
      process.env.USER_FRONTEND_URL,
      process.env.ADMIN_FRONTEND_URL,
      process.env.DEALER_FRONTEND_URL,
      ...(process.env.CORS_ORIGINS || "").split(","),
      ...(process.env.NODE_ENV === "production"
        ? []
        : developmentOrigins),
    ]
      .map(normalizeOrigin)
      .filter(Boolean)
  );
};

export const isAllowedCorsOrigin = (origin) => {
  const normalizedOrigin = normalizeOrigin(origin);

  return Boolean(normalizedOrigin) && getAllowedOrigins().has(normalizedOrigin);
};

export const corsOrigin = (origin, callback) => {
  try {
    // Postman, server-to-server requests, mobile apps
    // generally don't send an Origin header.
    if (!origin) {
      callback(null, true);
      return;
    }

    const normalizedOrigin = normalizeOrigin(origin);
    if (isAllowedCorsOrigin(normalizedOrigin)) {
      callback(null, true);
      return;
    }

    const error = new Error(
      `Origin is not allowed: ${normalizedOrigin}`
    );

    console.error(
      "[cors.js: corsOrigin]",
      error.stack || error.message
    );

    callback(error);
  } catch (error) {
    console.error(
      "[cors.js: corsOrigin]",
      error.stack || error
    );

    callback(error);
  }
};

export const corsOptions = {
  origin: corsOrigin,
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Requested-With",
  ],
};
