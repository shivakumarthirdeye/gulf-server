import Joi from "joi";

const mongoId = Joi.string().hex().length(24);

export const walletListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  search: Joi.string().trim().max(120).allow("", null).default(""),
  country: Joi.string().trim().allow("", "ALL"),
});

export const walletTransactionQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  search: Joi.string().trim().max(120).allow("", null).default(""),
  country: Joi.string().trim().allow("", "ALL"),
  type: Joi.string()
    .valid(
      "ADVERTISEMENT_REFUND",
      "LISTING_REFUND",
      "PAYMENT",
      "WITHDRAWAL_REQUEST",
      "WITHDRAWAL_REJECTED",
      "ADMIN_ADJUSTMENT",
    )
    .allow("", null),
  category: Joi.string()
    .valid("REFUND", "AD_PURCHASE", "WITHDRAWAL_REQUEST")
    .allow("", null),
  excludeType: Joi.string()
    .valid(
      "ADVERTISEMENT_REFUND",
      "LISTING_REFUND",
      "PAYMENT",
      "WITHDRAWAL_REQUEST",
      "WITHDRAWAL_REJECTED",
      "ADMIN_ADJUSTMENT",
    )
    .allow("", null),
  direction: Joi.string().valid("CREDIT", "DEBIT").allow("", null),
  status: Joi.string()
    .valid(
      "PENDING",
      "PROCESSING",
      "COMPLETED",
      "PARTIALLY_COMPLETED",
      "FAILED",
      "REJECTED",
      "CANCELLED",
    )
    .allow("", null),
  lang: Joi.string().valid("en", "ar").optional(),
});

export const createWithdrawalRequestSchema = Joi.object({
  amount: Joi.number().positive().precision(3).required(),
  note: Joi.string().trim().max(500).allow("", null).default(""),
});

export const withdrawalListQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  search: Joi.string().trim().max(120).allow("", null).default(""),
  country: Joi.string().trim().allow("", "ALL"),
  status: Joi.string()
    .valid(
      "PENDING",
      "PROCESSING",
      "COMPLETED",
      "PARTIALLY_COMPLETED",
      "FAILED",
      "APPROVED",
      "REJECTED",
      "PAID",
      "CANCELLED",
    )
    .allow("", null),
  lang: Joi.string().valid("en", "ar").optional(),
});

export const userIdParamSchema = Joi.object({
  userId: mongoId.required(),
});

export const walletUserQuerySchema = Joi.object({
  country: Joi.string().trim().allow("", "ALL"),
});

export const withdrawalIdParamSchema = Joi.object({
  withdrawalId: mongoId.required(),
});

export const withdrawalReviewSchema = Joi.object({
  adminNote: Joi.string().trim().max(500).allow("", null).default(""),
});

export const markWithdrawalPaidSchema = Joi.object({
  paymentReference: Joi.string().trim().max(120).allow("", null).default(""),
  adminNote: Joi.string().trim().max(500).allow("", null).default(""),
});
