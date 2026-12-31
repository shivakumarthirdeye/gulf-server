import mongoose from "mongoose";

const countrySeoSchema = new mongoose.Schema({
  metaTitle: { type: String, default: "" },
  metaTitleAr: { type: String, default: "" },
  metaDescription: { type: String, default: "" },
  metaDescriptionAr: { type: String, default: "" },
  keywords: { type: String, default: "" },
  schemaType: { type: String, default: "" },
}, { _id: false });

const seoSettingSchema = new mongoose.Schema(
  {
    pageType: {
      type: String,
      enum: [
        "homepage",
        "category",
        "categoryCars",
        "categoryMotorcycles",
        "categoryCommercialVehicles",
        "categoryHeavyEquipment",
        "categoryBuggies",
        "categoryCaravans",
        "categorySpecialNumber",
        "categoryShowroomDealer",
        "categoryAdvertisement",
        "vehicle",
        "dealerProfile",
        "footer",
        "dealerListing",
      ],
      required: true,
      unique: true,
    },
    metaTitle: { type: String, default: "" },
    metaTitleAr: { type: String, default: "" },
    metaDescription: { type: String, default: "" },
    metaDescriptionAr: { type: String, default: "" },
    keywords: { type: String, default: "" },
    schemaType: { type: String, default: "" },
    // Preserve the existing pageType index and global values. Country writes
    // update only their own map paths, so concurrent edits cannot replace peers.
    countrySettings: { type: Map, of: countrySeoSchema, default: undefined },
    translations: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

const SeoSetting = mongoose.model("SeoSetting", seoSettingSchema);

export default SeoSetting;