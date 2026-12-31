import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import path from "path";

import { corsOptions } from "./config/cors.js";
import { errorHandler } from "./middlewares/error.middleware.js";
import {
  apiLimiter,
  publicCacheHeaders,
  publicReadLimiter,
  secureHeaders,
} from "./middlewares/security.middleware.js";

import authRoutes from "./modules/auth/auth.routes.js";

import adminRoutes from "./modules/admin/admin.routes.js";

import adminCatalogRoutes from "./modules/catalog/catalog.admin.routes.js";
import catalogPublicRoutes from "./modules/catalog/catalog.public.routes.js";

import adminUserRoutes from "./modules/user/user.router.js";
import userProfileRoutes from "./modules/user/user.profile.router.js";

import careerRoutes from "./modules/career/career.routes.js";
import careerPublicRoutes from "./modules/career/career.public.routes.js";

import blogRoutes from "./modules/blog/blog.routes.js";
import blogPublicRoutes from "./modules/blog/blog.public.routes.js";

import faqRoutes from "./modules/faq/faq.routes.js";
import faqPublicRoutes from "./modules/faq/faq.public.routes.js";

import subscriptionPlanRoutes from "./modules/subscriptionPlan/subscriptionPlan.routes.js";
import subscriptionPlanPublicRoutes from "./modules/subscriptionPlan/subscriptionPlan.public.routes.js";

import advertisementSubscriptionRoutes from "./modules/advertisementSubscription/advertisementSubscription.routes.js";
import advertisementSubscriptionPublicRoutes from "./modules/advertisementSubscription/advertisementSubscription.public.routes.js";
import advertisementPromotionRoutes from "./modules/advertisementPromotion/advertisementPromotion.routes.js";
import advertisementPromotionPublicRoutes from "./modules/advertisementPromotion/advertisementPromotion.public.routes.js";

import advertisementRoutes from "./modules/advertisement/advertisement.routes.js";
import advertisementDealerRoutes from "./modules/advertisement/advertisement.dealer.routes.js";
import advertisementPublicRoutes from "./modules/advertisement/advertisement.public.routes.js";

import seoRoutes from "./modules/seo/seo.routes.js";
import seoPublicRoutes from "./modules/seo/seo.public.routes.js";
import sitemapRoutes from "./modules/sitemap/sitemap.routes.js";

import userSubscriptionRoutes from "./modules/userSubscription/userSubscription.routes.js";

import vehicleListingRoutes from "./modules/vehicleListing/vehicleListing.routes.js";
import vehicleListingAdminRoutes from "./modules/vehicleListing/vehicleListing.admin.routes.js";
import feedImportAdminRoutes from "./modules/feedImport/feedImport.routes.js";

import walletRoutes from "./modules/wallet/wallet.routes.js";
import walletAdminRoutes from "./modules/wallet/wallet.admin.routes.js";

import savedVehicleRoutes from "./modules/savedVehicle/savedVehicle.routes.js";

import paymentRoutes from "./modules/payment/payment.routes.js";

import notificationRoutes from "./modules/notifications/notification.routes.js";

import dealerRoutes from "./modules/dealer/dealer.routes.js";
import dealerAdminRoutes from "./modules/dealer-verification/dealer.admin.routes.js";
import dealerDashboardRoutes from "./modules/dealerDashboard/dealerDashboard.routes.js";

import leadRoutes from "./modules/leads/lead.routes.js";
import dealerLeadRoutes from "./modules/leads/lead.dealer.routes.js";
import adminLeadRoutes from "./modules/leads/lead.admin.routes.js";

import contactUsRoutes from "./modules/contactUs/contactUs.routes.js";
import contactUsPublicRoutes from "./modules/contactUs/contactUs.public.routes.js";

import analyticsRoutes from "./modules/analytics/analytics.routes.js";
import homeStatsRoutes from "./modules/homeStats/homeStats.routes.js";

const app = express();

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(secureHeaders);

app.use(express.static(path.resolve(process.cwd(), "public")));

app.use(cors(corsOptions));
app.use("/api/v1", publicCacheHeaders);
app.use("/api/v1", apiLimiter);

app.use(
  express.json({
    limit: "64kb",
  })
);

app.use(
  express.urlencoded({
    extended: true,
    limit: "64kb",
  })
);

app.use(cookieParser());

/* =========================================================
   HEALTH CHECK
========================================================= */

app.get("/health", (req, res) => {
  return res.status(200).json({
    success: true,
    message: "Gulf server is healthy",
  });
});

/* =========================================================
   AUTH
========================================================= */

app.use("/api/v1/auth", authRoutes);

app.use(
  "/api/v1/home-stats",
  publicReadLimiter,
  homeStatsRoutes
);

/* =========================================================
   USER
========================================================= */

app.use("/api/v1/user", userProfileRoutes);

/* =========================================================
   ADMIN
========================================================= */

app.use("/api/v1/admin", adminRoutes);

app.use("/api/v1/admin", adminUserRoutes);

/* =========================================================
   CATALOG
========================================================= */

app.use(
  "/api/v1/admin/catalog",
  adminCatalogRoutes
);

app.use(
  "/api/v1/catalog",
  publicReadLimiter,
  catalogPublicRoutes
);

/* =========================================================
   SUBSCRIPTION PLANS
========================================================= */

app.use(
  "/api/v1/admin/subscription-plans",
  subscriptionPlanRoutes
);

app.use(
  "/api/v1/subscription-plans",
  subscriptionPlanPublicRoutes
);

/* =========================================================
   ADVERTISEMENT SUBSCRIPTIONS
========================================================= */

app.use(
  "/api/v1/admin/advertisement-subscriptions",
  advertisementSubscriptionRoutes
);

app.use(
  "/api/v1/admin/advertisement-promotions",
  advertisementPromotionRoutes
);

app.use(
  "/api/v1/advertisement-subscriptions",
  advertisementSubscriptionPublicRoutes
);

app.use(
  "/api/v1/advertisement-promotions",
  publicReadLimiter,
  advertisementPromotionPublicRoutes
);

/* =========================================================
   ADVERTISEMENTS
========================================================= */

app.use(
  "/api/v1/admin/advertisements",
  advertisementRoutes
);

app.use(
  "/api/v1/advertisements",
  publicReadLimiter,
  advertisementPublicRoutes
);

/* =========================================================
   SEO
========================================================= */

/*
  ADMIN SEO ROUTES

  Protected by authenticateAdmin inside seo.routes.js

  Examples:

  GET /api/v1/admin/seo/homepage
  PUT /api/v1/admin/seo/homepage
*/

app.use(
  "/api/v1/admin/seo",
  seoRoutes
);

/*
  PUBLIC SEO ROUTES

  No admin authentication required.

  Used by the main website / Next.js
  generateMetadata() function.

  Examples:

  GET /api/v1/seo/homepage
  GET /api/v1/seo/category
  GET /api/v1/seo/vehicle
  GET /api/v1/seo/dealerProfile
  GET /api/v1/seo/footer
  GET /api/v1/seo/dealerListing
*/

app.use(
  "/api/v1/seo",
  publicReadLimiter,
  seoPublicRoutes
);

app.use(
  "/api/v1/sitemap",
  publicReadLimiter,
  sitemapRoutes
);

/* =========================================================
   CAREERS
========================================================= */

app.use(
  "/api/v1/admin/career",
  careerRoutes
);

app.use(
  "/api/v1/career",
  careerPublicRoutes
);

/* =========================================================
   BLOGS
========================================================= */

/*
  ADMIN BLOG ROUTES

  Protected by the admin auth middleware inside blog.routes.js

  Examples:

  GET    /api/v1/admin/blogs
  POST   /api/v1/admin/blogs
  PUT    /api/v1/admin/blogs/:id
  PATCH  /api/v1/admin/blogs/:id/status
  DELETE /api/v1/admin/blogs/:id
*/

app.use(
  "/api/v1/admin/blogs",
  blogRoutes
);

/*
  PUBLIC BLOG ROUTES

  Only published blogs are returned.

  Examples:

  GET /api/v1/blogs
  GET /api/v1/blogs/:slug
*/

app.use(
  "/api/v1/blogs",
  publicReadLimiter,
  blogPublicRoutes
);
/* =========================================================
   FAQS
========================================================= */

app.use(
  "/api/v1/admin/faqs",
  faqRoutes
);

app.use(
  "/api/v1/faqs",
  publicReadLimiter,
  faqPublicRoutes
);
/* =========================================================
   USER SUBSCRIPTIONS
========================================================= */

app.use(
  "/api/v1/user-subscriptions",
  userSubscriptionRoutes
);

/* =========================================================
   PAYMENTS
========================================================= */

app.use(
  "/api/v1/payments",
  paymentRoutes
);

/* =========================================================
   WALLET
========================================================= */

app.use(
  "/api/v1/wallet",
  walletRoutes
);

app.use(
  "/api/v1/admin/wallets",
  walletAdminRoutes
);

/* =========================================================
   VEHICLE LISTINGS
========================================================= */

app.use(
  "/api/v1/vehicle-listings",
  publicReadLimiter,
  vehicleListingRoutes
);

app.use(
  "/api/v1/admin/vehicle-listings",
  vehicleListingAdminRoutes
);

// Vendor inventory feeds (e.g. AutoMax XML) imported as dealer listings.
app.use("/api/v1/admin/feed-imports", feedImportAdminRoutes);

/* =========================================================
   SAVED VEHICLES
========================================================= */

app.use(
  "/api/v1/saved-vehicles",
  savedVehicleRoutes
);

/* =========================================================
   LEADS
========================================================= */

app.use(
  "/api/v1/leads",
  leadRoutes
);

app.use(
  "/api/v1/admin/leads",
  adminLeadRoutes
);

/* =========================================================
   NOTIFICATIONS
========================================================= */

app.use(
  "/api/v1/notifications",
  notificationRoutes
);

/* =========================================================
   CONTACT US
========================================================= */

app.use(
  "/api/v1/admin/contact-us",
  contactUsRoutes
);

app.use(
  "/api/v1/contact-us",
  contactUsPublicRoutes
);

/* =========================================================
   ANALYTICS
========================================================= */

app.use(
  "/api/v1/admin/analytics",
  analyticsRoutes
);

/* =========================================================
   DEALER ROUTES
========================================================= */

/*
  These routes should remain near the end.
*/

app.use(
  "/api/v1/dealer/leads",
  dealerLeadRoutes
);

app.use(
  "/api/v1/dealer/advertisements",
  advertisementDealerRoutes
);

app.use(
  "/api/v1/dealer",
  dealerRoutes
);

app.use(
  "/api/v1/admin/dealers",
  dealerAdminRoutes
);

app.use(
  "/api/v1/dealer/dashboard",
  dealerDashboardRoutes
);

/* =========================================================
   ERROR HANDLER
========================================================= */

/*
  This must always be last.
*/

app.use(errorHandler);

export default app;