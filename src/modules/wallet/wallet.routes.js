import { Router } from "express";

import { authenticateUser } from "../../middlewares/authUser.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  createWithdrawalRequest,
  getMyWallet,
  getMyWalletTransactions,
  getMyWithdrawalRequests,
} from "./wallet.controller.js";
import {
  createWithdrawalRequestSchema,
  walletTransactionQuerySchema,
  withdrawalListQuerySchema,
} from "./wallet.validation.js";

const router = Router();

router.use(authenticateUser);

router.get("/me", getMyWallet);

router.get(
  "/transactions",
  validateRequest(walletTransactionQuerySchema, "query"),
  getMyWalletTransactions,
);

router
  .route("/withdrawals")
  .get(
    validateRequest(withdrawalListQuerySchema, "query"),
    getMyWithdrawalRequests,
  )
  .post(
    validateRequest(createWithdrawalRequestSchema, "body"),
    createWithdrawalRequest,
  );

export default router;
