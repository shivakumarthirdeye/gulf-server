import mongoose from "mongoose";

const adminDealerPhoneVerificationSchema = new mongoose.Schema(
  {
    countryIso: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    countryCode: {
      type: String,
      required: true,
      trim: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    otpHash: {
      type: String,
      default: null,
      select: false,
    },
    verificationId: {
      type: String,
      default: null,
      select: false,
    },
    provider: {
      type: String,
      default: null,
      trim: true,
    },
    verifiedTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: {
        expires: 0,
      },
    },
    requestedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

adminDealerPhoneVerificationSchema.index({
  countryIso: 1,
  countryCode: 1,
  phone: 1,
  createdAt: -1,
});

const AdminDealerPhoneVerification = mongoose.model(
  "AdminDealerPhoneVerification",
  adminDealerPhoneVerificationSchema
);

export default AdminDealerPhoneVerification;
