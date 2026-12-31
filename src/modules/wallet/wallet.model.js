import mongoose from "mongoose";

const MONEY_DECIMAL_PLACES = 3;
const WALLET_CURRENCY = "BHD";

const moneyField = {
  type: Number,
  min: 0,
  default: 0,
  set: (value) => Number(Number(value || 0).toFixed(MONEY_DECIMAL_PLACES)),
};

const walletSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: WALLET_CURRENCY,
    },

    balance: moneyField,
    holdBalance: moneyField,
    totalCredited: moneyField,
    totalDebited: moneyField,
    totalWithdrawn: moneyField,
    totalFees: moneyField,
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

const walletTransactionSchema = new mongoose.Schema(
  {
    transactionId: {
      type: String,
      unique: true,
      sparse: true,
      immutable: true,
      uppercase: true,
      trim: true,
    },

    wallet: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Wallet",
      required: true,
      index: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    type: {
      type: String,
      enum: [
        "ADVERTISEMENT_REFUND",
        "LISTING_REFUND",
        "PAYMENT",
        "WITHDRAWAL_REQUEST",
        "WITHDRAWAL_REJECTED",
        "ADMIN_ADJUSTMENT",
      ],
      required: true,
    },

    direction: {
      type: String,
      enum: ["CREDIT", "DEBIT"],
      required: true,
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: WALLET_CURRENCY,
    },

    amount: {
      ...moneyField,
      required: true,
    },

    feeAmount: moneyField,
    netAmount: moneyField,
    balanceAfter: moneyField,

    status: {
      type: String,
      enum: [
        "PENDING",
        "PROCESSING",
        "COMPLETED",
        "PARTIALLY_COMPLETED",
        "FAILED",
        "REJECTED",
        "CANCELLED",
      ],
      default: "COMPLETED",
    },

    referenceModel: {
      type: String,
      trim: true,
      default: "",
    },

    referenceId: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    translations: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    createdByAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

walletTransactionSchema.index({ user: 1, createdAt: -1 });
walletTransactionSchema.index(
  { user: 1, type: 1, direction: 1, referenceModel: 1, referenceId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      referenceId: { $type: "objectId" },
    },
  },
);

const withdrawalRequestSchema = new mongoose.Schema(
  {
    withdrawalId: {
      type: String,
      unique: true,
      sparse: true,
      immutable: true,
      uppercase: true,
      trim: true,
    },

    wallet: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Wallet",
      required: true,
      index: true,
    },

    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    transaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WalletTransaction",
      required: true,
    },

    amount: {
      ...moneyField,
      required: true,
    },

    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: WALLET_CURRENCY,
    },

    feeRate: {
      type: Number,
      min: 0,
      max: 1,
      default: 0,
    },

    feeAmount: moneyField,
    netAmount: moneyField,
    completedAmount: moneyField,
    failedAmount: moneyField,
    returnedAmount: moneyField,

    payoutMethod: {
      type: String,
      enum: ["BANK_TRANSFER", "CASH", "OTHER"],
      default: "BANK_TRANSFER",
    },

    payoutDetails: {
      accountHolderName: {
        type: String,
        trim: true,
        maxlength: 120,
        default: "",
      },
      bankName: {
        type: String,
        trim: true,
        maxlength: 120,
        default: "",
      },
      accountNumber: {
        type: String,
        trim: true,
        maxlength: 80,
        default: "",
      },
      iban: {
        type: String,
        trim: true,
        maxlength: 80,
        default: "",
      },
      note: {
        type: String,
        trim: true,
        maxlength: 500,
        default: "",
      },
    },

    status: {
      type: String,
      enum: [
        "PENDING",
        "PROCESSING",
        "COMPLETED",
        "PARTIALLY_COMPLETED",
        "FAILED",
        "APPROVED",
        "REJECTED",
        "PAID",
        "CANCELLED",
      ],
      default: "PENDING",
    },

    refundItems: {
      type: [
        {
          source: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "WalletRefundSource",
            default: null,
          },
          tapChargeId: {
            type: String,
            trim: true,
            default: "",
          },
          tapRefundId: {
            type: String,
            trim: true,
            default: "",
          },
          amount: moneyField,
          currency: {
            type: String,
            trim: true,
            uppercase: true,
            default: WALLET_CURRENCY,
          },
          status: {
            type: String,
            enum: ["PENDING", "PROCESSING", "SUCCEEDED", "FAILED"],
            default: "PENDING",
          },
          idempotencyKey: {
            type: String,
            trim: true,
            default: "",
          },
          failureReason: {
            type: String,
            trim: true,
            maxlength: 1000,
            default: "",
          },
          providerResponse: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
          },
          processedAt: {
            type: Date,
            default: null,
          },
        },
      ],
      default: [],
    },

    adminNote: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },

    paymentReference: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    reviewedAt: {
      type: Date,
      default: null,
    },

    translations: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    paidBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    paidAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

withdrawalRequestSchema.index({ user: 1, createdAt: -1 });
withdrawalRequestSchema.index({ status: 1, createdAt: -1 });

const walletRefundSourceSchema = new mongoose.Schema(
  {
    wallet: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Wallet",
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    sourceTransaction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "WalletTransaction",
      default: null,
      index: true,
    },
    advertisement: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Advertisement",
      default: null,
      index: true,
    },
    paymentIntent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PaymentIntent",
      default: null,
      index: true,
    },
    tapChargeId: {
      type: String,
      trim: true,
      required: true,
      index: true,
    },
    currency: {
      type: String,
      trim: true,
      uppercase: true,
      default: WALLET_CURRENCY,
    },
    amount: {
      ...moneyField,
      required: true,
    },
    availableAmount: moneyField,
    heldAmount: moneyField,
    refundedAmount: moneyField,
    status: {
      type: String,
      enum: ["ACTIVE", "EXHAUSTED"],
      default: "ACTIVE",
      index: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

walletRefundSourceSchema.index({ user: 1, currency: 1, status: 1, createdAt: 1 });
walletRefundSourceSchema.index(
  { sourceTransaction: 1, tapChargeId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      sourceTransaction: { $type: "objectId" },
      tapChargeId: { $type: "string" },
    },
  },
);

export const Wallet = mongoose.model("Wallet", walletSchema);
export const WalletTransaction = mongoose.model(
  "WalletTransaction",
  walletTransactionSchema,
);
export const WalletWithdrawalRequest = mongoose.model(
  "WalletWithdrawalRequest",
  withdrawalRequestSchema,
);
export const WalletRefundSource = mongoose.model(
  "WalletRefundSource",
  walletRefundSourceSchema,
);

export default Wallet;
