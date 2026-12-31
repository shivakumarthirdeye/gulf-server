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

const listingAttributeMasterSchema = new Schema(
  {
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
      index: true,
    },

    key: {
      type: String,
      required: true,
      trim: true,
    },

    label: {
      type: String,
      required: true,
      trim: true,
    },

    inputType: {
      type: String,
      enum: ["select", "multi_select"],
      default: "select",
    },

    isRequired: {
      type: Boolean,
      default: false,
    },

    showInCreateListing: {
      type: Boolean,
      default: true,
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
  {
    timestamps: true,
  },
);

listingAttributeMasterSchema.index(
  { categoryId: 1, key: 1 },
  { unique: true },
);

const ListingAttributeMaster = model(
  "ListingAttributeMaster",
  listingAttributeMasterSchema,
  "listing_attribute_masters",
);

export default ListingAttributeMaster;
