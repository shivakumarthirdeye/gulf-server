import mongoose from "mongoose";

const { Schema, model } = mongoose;

const variantSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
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

    catalogModel: {
      type: Schema.Types.ObjectId,
      ref: "CatalogModel",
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

variantSchema.index({
  name: 1,
  category: 1,
  brand: 1,
  catalogModel: 1,
  isDeleted: 1,
});

const Variant = model("Variant", variantSchema);

export default Variant;
