import mongoose from "mongoose";

const { Schema, model } = mongoose;

const listingReportSchema = new Schema(
  {
    listing: {
      type: Schema.Types.ObjectId,
      ref: "VehicleListing",
      required: true,
      index: true,
    },
    reporter: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    message: {
      type: String,
      trim: true,
      maxlength: 1200,
      default: "",
    },
    contactEmail: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 160,
      default: "",
    },
    status: {
      type: String,
      enum: ["OPEN", "REVIEWED", "DISMISSED"],
      default: "OPEN",
      index: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

listingReportSchema.index({ listing: 1, reporter: 1, createdAt: -1 });

export default model("ListingReport", listingReportSchema);
