import mongoose from "mongoose";

const { Schema, model } = mongoose;

const brandLogoSchema = new Schema(
  {
    url: {
      type: String,
      trim: true,
      default: null,
    },

    key: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    _id: false,
  }
);

const brandSchema = new Schema(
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

    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
    },

    brandLogo: {
      type: brandLogoSchema,
      default: null,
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

brandSchema.index({
  name: 1,
  category: 1,
  isDeleted: 1,
});

const Brand = model("Brand", brandSchema);

export default Brand;
