import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { resolveLanguage } from "../translation/translation.service.js";

import {
  bulkDeleteSubscriptionPlansService,
  bulkUpdateSubscriptionPlansService,
  createSubscriptionPlanService,
  deleteSubscriptionPlanService,
  getPlanByIdService,
  getPlansByCategoryService,
  getPublicPlansByCategoryService,
  getSubscriptionHistoryService,
  updateSubscriptionPlanService,
} from "./subscriptionPlan.service.js";

export const createSubscriptionPlan = asyncHandler(async (req, res) => {
  const plan = await createSubscriptionPlanService(req.body);

  return ApiResponse(
    res,
    201,
    plan,
    "Subscription plan created successfully"
  );
});

export const getPlansByCategory = asyncHandler(async (req, res) => {
  const { category, country } = req.query;

  const plans = await getPlansByCategoryService(category, country);

  return ApiResponse(
    res,
    200,
    plans,
    "Subscription plans fetched successfully"
  );
});

export const getPlanById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const plan = await getPlanByIdService(id);

  return ApiResponse(
    res,
    200,
    plan,
    "Subscription plan fetched successfully"
  );
});

export const updateSubscriptionPlan = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const plan = await updateSubscriptionPlanService(id, req.body);

  return ApiResponse(
    res,
    200,
    plan,
    "Subscription plan updated successfully"
  );
});

export const bulkUpdateSubscriptionPlans = asyncHandler(async (req, res) => {
  const { plans } = req.body;

  const updatedPlans = await bulkUpdateSubscriptionPlansService(plans);

  return ApiResponse(
    res,
    200,
    updatedPlans,
    "Subscription plans updated successfully"
  );
});

export const deleteSubscriptionPlan = asyncHandler(async (req, res) => {
  const { id } = req.params;

  const result = await deleteSubscriptionPlanService(id);

  return ApiResponse(
    res,
    200,
    result,
    "Subscription plan deleted successfully"
  );
});

export const bulkDeleteSubscriptionPlans = asyncHandler(async (req, res) => {
  const { ids } = req.body;

  const result = await bulkDeleteSubscriptionPlansService(ids);

  return ApiResponse(
    res,
    200,
    result,
    "Subscription plans deleted successfully"
  );
});

export const getSubscriptionHistory = asyncHandler(async (req, res) => {
  const history = await getSubscriptionHistoryService(req.query);

  return ApiResponse(
    res,
    200,
    history,
    "Subscription history fetched successfully"
  );
});

export const getPublicPlansByCategory = asyncHandler(async (req, res) => {
  const { category } = req.query;

  const plans = await getPublicPlansByCategoryService(
    category,
    req.user?.countryIso,
    resolveLanguage(req),
  );

  return ApiResponse(
    res,
    200,
    plans,
    "Subscription plans fetched successfully"
  );
});
