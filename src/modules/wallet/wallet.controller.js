import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import {
  approveWithdrawalRequestService,
  createWithdrawalRequestService,
  getAdminUserWalletService,
  getAdminWalletTransactionsService,
  getAdminWalletsService,
  getAdminWithdrawalRequestsService,
  getMyWalletService,
  getMyWithdrawalRequestsService,
  getWalletTransactionsService,
  markWithdrawalRequestPaidService,
  rejectWithdrawalRequestService,
} from "./wallet.service.js";
import { resolveLanguage } from "../translation/translation.service.js";

export const getMyWallet = asyncHandler(async (req, res) => {
  const wallet = await getMyWalletService(req.auth.userId);

  return ApiResponse(res, 200, wallet, "Wallet fetched successfully");
});

export const getMyWalletTransactions = asyncHandler(async (req, res) => {
  const result = await getWalletTransactionsService({
    userId: req.auth.userId,
    query: req.validated.query,
    language: resolveLanguage(req),
  });

  return ApiResponse(
    res,
    200,
    result,
    "Wallet transactions fetched successfully",
  );
});

export const createWithdrawalRequest = asyncHandler(async (req, res) => {
  const withdrawalRequest = await createWithdrawalRequestService({
    userId: req.auth.userId,
    payload: req.validated.body,
  });

  return ApiResponse(
    res,
    201,
    withdrawalRequest,
    "Withdrawal request created successfully",
  );
});

export const getMyWithdrawalRequests = asyncHandler(async (req, res) => {
  const result = await getMyWithdrawalRequestsService({
    userId: req.auth.userId,
    query: req.validated.query,
    language: resolveLanguage(req),
  });

  return ApiResponse(
    res,
    200,
    result,
    "Withdrawal requests fetched successfully",
  );
});

export const getAdminWallets = asyncHandler(async (req, res) => {
  const result = await getAdminWalletsService(req.validated.query);

  return ApiResponse(res, 200, result, "Wallets fetched successfully");
});

export const getAdminUserWallet = asyncHandler(async (req, res) => {
  const result = await getAdminUserWalletService(
    req.validated.params.userId,
    req.validated.query?.country,
  );

  return ApiResponse(res, 200, result, "User wallet fetched successfully");
});

export const getAdminWithdrawalRequests = asyncHandler(async (req, res) => {
  const result = await getAdminWithdrawalRequestsService(req.validated.query);

  return ApiResponse(
    res,
    200,
    result,
    "Withdrawal requests fetched successfully",
  );
});

export const getAdminWalletTransactions = asyncHandler(async (req, res) => {
  const result = await getAdminWalletTransactionsService(req.validated.query);

  return ApiResponse(
    res,
    200,
    result,
    "Wallet transactions fetched successfully",
  );
});

export const approveWithdrawalRequest = asyncHandler(async (req, res) => {
  const withdrawalRequest = await approveWithdrawalRequestService({
    withdrawalId: req.validated.params.withdrawalId,
    adminId: req.auth.adminId,
    adminNote: req.validated.body.adminNote,
  });

  return ApiResponse(
    res,
    200,
    withdrawalRequest,
    "Withdrawal request approved successfully",
  );
});

export const rejectWithdrawalRequest = asyncHandler(async (req, res) => {
  const withdrawalRequest = await rejectWithdrawalRequestService({
    withdrawalId: req.validated.params.withdrawalId,
    adminId: req.auth.adminId,
    adminNote: req.validated.body.adminNote,
  });

  return ApiResponse(
    res,
    200,
    withdrawalRequest,
    "Withdrawal request rejected successfully",
  );
});

export const markWithdrawalRequestPaid = asyncHandler(async (req, res) => {
  const withdrawalRequest = await markWithdrawalRequestPaidService({
    withdrawalId: req.validated.params.withdrawalId,
    adminId: req.auth.adminId,
    paymentReference: req.validated.body.paymentReference,
    adminNote: req.validated.body.adminNote,
  });

  return ApiResponse(
    res,
    200,
    withdrawalRequest,
    "Withdrawal request marked as paid successfully",
  );
});
