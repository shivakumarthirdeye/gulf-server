import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { resolveLanguage } from "../translation/translation.service.js";

import {
  getMySubscriptionsService,
  getFreeListingEligibilityService,
  getUsableSubscriptionService,
  getUsableSubscriptionsListService,
  purchasePlanService,
} from "./userSubscription.service.js";

export const purchasePlan = asyncHandler(async (req, res) => {
  const {
    planId,
    listingId,
    useWalletBalance,
    addOnPlanIds,
    bulkDraftListingIds,
  } = req.validated.body;
  const userId = req.user._id;

  const subscription = await purchasePlanService(userId, planId, {
    listingId,
    useWalletBalance,
    addOnPlanIds,
    bulkDraftListingIds,
  });

  return ApiResponse(
    res,
    201,
    subscription,
    "Plan purchased successfully"
  );
});

export const getMySubscriptions = asyncHandler(async (req, res) => {
  const userId = req.user._id;

  const subscriptions = await getMySubscriptionsService(userId, resolveLanguage(req));

  return ApiResponse(
    res,
    200,
    subscriptions,
    "Subscriptions fetched successfully"
  );
});

export const checkActiveSubscription = asyncHandler(async (req, res) => {
  const { category } = req.validated.query;
  const userId = req.user._id;

  const usableSubscription = await getUsableSubscriptionService(
    userId,
    category,
    resolveLanguage(req),
  );

  return ApiResponse(
    res,
    200,
    {
      hasActivePlan: Boolean(usableSubscription),
      subscription: usableSubscription,
    },
    "Subscription status checked successfully"
  );
});

export const getUsableSubscriptionsList = asyncHandler(async (req, res) => {
  const { category } = req.validated.query;
  const userId = req.user._id;

  const subscriptions = await getUsableSubscriptionsListService(
    userId,
    category,
    resolveLanguage(req),
  );

  return ApiResponse(
    res,
    200,
    subscriptions,
    "Usable subscriptions fetched successfully"
  );
});

export const getFreeListingEligibility = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const eligibility = await getFreeListingEligibilityService(
    userId,
    req.query?.category,
  );

  return ApiResponse(
    res,
    200,
    eligibility,
    "Free listing eligibility fetched successfully"
  );
});
