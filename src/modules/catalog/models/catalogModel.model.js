import mongoose from "mongoose";

const { Schema, model } = mongoose;

const CatalogModelSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    category: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },

    brand: {
      type: Schema.Types.ObjectId,
      ref: "Brand",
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
      select: false,
    },

    translations: {
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

CatalogModelSchema.index({
  name: 1,
  category: 1,
  brand: 1,
  isDeleted: 1,
});

const CatalogModel = model("CatalogModel", CatalogModelSchema);

export default CatalogModel;
