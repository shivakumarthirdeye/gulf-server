import mongoose from "mongoose";

const { Schema, model } = mongoose;

const categoryImageSchema = new Schema(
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

const categorySchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    parentCategory: {
      type: String,
      enum: ["VEHICLE", "EQUIPMENT"],
      required: true,
    },
    vehicleFormType: {
      type: String,
      enum: ["CAR", "COMMERCIAL", "HEAVY_EQUIPMENT", "MOTORBIKE", "BUGGY", "CARAVAN", "SPECIAL_NUMBER"],
      default: null,
    },
    status: {
      type: String,
      enum: ["ACTIVE", "INACTIVE"],
      default: "ACTIVE",
    },

    categoryImage: {
      type: categoryImageSchema,
      default: null,
    },

    megaMenuImage: {
      type: categoryImageSchema,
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

categorySchema.index({
  name: 1,
  parentCategory: 1,
  isDeleted: 1,
});

const Category = model("Category", categorySchema);

export default Category;
