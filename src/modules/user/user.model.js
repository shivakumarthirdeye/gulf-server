import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import {
  MIDDLE_EAST_COUNTRY_CODES,
  MIDDLE_EAST_COUNTRY_ISOS,
  USER_ACCOUNT_TYPES,
} from "../../../constant/user.constants.js";

const userSchema = new mongoose.Schema(
  {
    userId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      uppercase: true,
      trim: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    countryCode: {
      type: String,
      required: true,
      enum: MIDDLE_EAST_COUNTRY_CODES,
      trim: true,
    },

    countryIso: {
      type: String,
      required: true,
      enum: MIDDLE_EAST_COUNTRY_ISOS,
      uppercase: true,
      trim: true,
    },

    phone: {
      type: String,
      required: true,
      trim: true,
    },

    profileImage: {
      url: {
        type: String,
        trim: true,
        default: "",
      },
      key: {
        type: String,
        trim: true,
        default: "",
      },
    },

    nationality: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },

    preferredLanguage: {
      type: String,
      trim: true,
      maxlength: 40,
      default: "English",
    },

    locationCity: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },

    currentCountryIso: {
      type: String,
      trim: true,
      uppercase: true,
      default: "",
    },

    currentCountryCode: {
      type: String,
      trim: true,
      default: "",
    },

    currentCity: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },

    accountType: {
      type: String,
      enum: USER_ACCOUNT_TYPES,
      default: "BUYER",
    },

dealerProfile: {
  businessName: {
    type: String,
    trim: true,
    maxlength: 120,
    default: "",
  },

  dealer: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Dealer",
    default: undefined,
  },

  tradeLicenseNumber: {
    type: String,
    trim: true,
    maxlength: 80,
    default: "",
  },

  tradeLicenseDocumentUrl: {
    type: String,
    trim: true,
    default: "",
  },
},

    password: {
      type: String,
      required: true,
      select: false,
    },

    registrationTokenHash: { type: String, select: false, default: null },

    passwordSetupRequired: {
      type: Boolean,
      default: false,
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    accountDeletion: {
      isDeleted: {
        type: Boolean,
        default: false,
      },
      requestedAt: {
        type: Date,
        default: null,
      },
      confirmedAt: {
        type: Date,
        default: null,
      },
      deletedAt: {
        type: Date,
        default: null,
      },
      reason: {
        type: String,
        trim: true,
        maxlength: 500,
        default: "",
      },
      originalEmail: {
        type: String,
        trim: true,
        lowercase: true,
        default: "",
      },
      originalPhone: {
        type: String,
        trim: true,
        default: "",
      },
      originalCountryCode: {
        type: String,
        trim: true,
        default: "",
      },
      originalCountryIso: {
        type: String,
        trim: true,
        uppercase: true,
        default: "",
      },
      snapshot: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
      },
      cleanupSummary: {
        type: mongoose.Schema.Types.Mixed,
        default: null,
      },
    },

    blockedAt: {
      type: Date,
      default: null,
    },

    blockedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Admin",
      default: null,
    },

    blockReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },

    isEmailVerified: {
      type: Boolean,
      default: false,
    },

    isPhoneVerified: {
      type: Boolean,
      default: false,
    },

    emailVerificationTokenHash: {
      type: String,
      select: false,
      default: null,
    },

    emailVerificationExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },

    phoneOtpHash: {
      type: String,
      select: false,
      default: null,
    },

    phoneOtpVerificationId: {
      type: String,
      select: false,
      default: null,
    },

    phoneOtpProvider: {
      type: String,
      select: false,
      default: null,
      trim: true,
    },

    phoneOtpExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },

    passwordResetOtpHash: {
      type: String,
      select: false,
      default: null,
    },

    passwordResetOtpVerificationId: {
      type: String,
      select: false,
      default: null,
    },

    passwordResetOtpExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },

    passwordResetTokenHash: {
      type: String,
      select: false,
      default: null,
    },

    passwordResetTokenExpiresAt: {
      type: Date,
      select: false,
      default: null,
    },

    lastLoginAt: {
      type: Date,
      default: null,
    },

  },
  {
    timestamps: true,
    versionKey: false,
  }
);

userSchema.index({ countryCode: 1, phone: 1 }, { unique: true });
userSchema.index({ countryIso: 1, accountType: 1, isActive: 1 });
userSchema.index({ "accountDeletion.isDeleted": 1, "accountDeletion.deletedAt": -1 });

userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  this.password = await bcrypt.hash(this.password, 12);
});

userSchema.methods.comparePassword = function (password) {
  return bcrypt.compare(password, this.password);
};

const User = mongoose.model("User", userSchema);

export default User;
