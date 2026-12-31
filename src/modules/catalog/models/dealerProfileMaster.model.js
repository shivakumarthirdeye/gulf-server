import mongoose from "mongoose";

const { Schema, model } = mongoose;

const optionSchema = new Schema(
  {
    value: {
      type: String,
      required: true,
      trim: true,
    },

    label: {
      type: String,
      required: true,
      trim: true,
    },

    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { _id: false },
);

const dealerProfileMasterSchema = new Schema(
  {
    key: {
      type: String,
      enum: ["businessCategory", "businessType"],
      required: true,
      unique: true,
      index: true,
    },

    label: {
      type: String,
      required: true,
      trim: true,
    },

    isRequired: {
      type: Boolean,
      default: false,
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    options: {
      type: [optionSchema],
      default: [],
    },
  },
  { timestamps: true },
);

const DealerProfileMaster = model(
  "DealerProfileMaster",
  dealerProfileMasterSchema,
  "dealer_profile_masters",
);

export default DealerProfileMaster;
