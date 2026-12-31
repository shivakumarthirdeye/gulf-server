import mongoose from "mongoose";

const { Schema, model } = mongoose;

const facetOptionSchema = new Schema(
  {
    category: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
      index: true,
    },
    facetKey: {
      type: String,
      trim: true,
      required: true,
      default: "type",
    },
    label: {
      type: String,
      trim: true,
      required: true,
    },
    value: {
      type: String,
      trim: true,
      lowercase: true,
      required: true,
    },
    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    translations: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

facetOptionSchema.index(
  { category: 1, facetKey: 1, value: 1, isDeleted: 1 },
  { unique: true },
);

const FacetOption = model("FacetOption", facetOptionSchema);

export default FacetOption;
