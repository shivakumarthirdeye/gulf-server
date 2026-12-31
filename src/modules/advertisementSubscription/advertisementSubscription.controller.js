import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { resolveLanguage } from "../translation/translation.service.js";
import {
  createAdvertisementSubscriptionService,
  deleteAdvertisementSubscriptionService,
  getAdvertisementSubscriptionsService,
  updateAdvertisementSubscriptionService,
} from "./advertisementSubscription.service.js";

export const createAdvertisementSubscription = asyncHandler(
  async (req, res) => {
    const subscription = await createAdvertisementSubscriptionService(
      req.validated.body,
    );

    return ApiResponse(
      res,
      201,
      subscription,
      "Advertisement subscription created successfully",
    );
  },
);

export const getAdvertisementSubscriptions = asyncHandler(
  async (req, res) => {
    const subscriptions = await getAdvertisementSubscriptionsService(
      resolveLanguage(req),
      req.query?.country || req.user?.countryIso,
    );

    return ApiResponse(
      res,
      200,
      subscriptions,
      "Advertisement subscriptions fetched successfully",
    );
  },
);

export const updateAdvertisementSubscription = asyncHandler(
  async (req, res) => {
    const subscription = await updateAdvertisementSubscriptionService(
      req.validated.params.advertisementSubscriptionId,
      req.validated.body,
    );

    return ApiResponse(
      res,
      200,
      subscription,
      "Advertisement subscription updated successfully",
    );
  },
);

export const deleteAdvertisementSubscription = asyncHandler(
  async (req, res) => {
    const result = await deleteAdvertisementSubscriptionService(
      req.validated.params.advertisementSubscriptionId,
    );

    return ApiResponse(
      res,
      200,
      result,
      "Advertisement subscription deleted successfully",
    );
  },
);
