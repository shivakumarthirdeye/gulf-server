import mongoose from "mongoose";
const { Schema, model } = mongoose;

const leadSchema = new Schema(
  {
    sellerId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    dealerId: { type: Schema.Types.ObjectId, ref: "Dealer", default: null, index: true },
    buyerId: { type: Schema.Types.ObjectId, ref: "User", index: true },
    listingId: { type: Schema.Types.ObjectId, ref: "VehicleListing", default: null, index: true },
    advertisementId: { type: Schema.Types.ObjectId, ref: "Advertisement", default: null, index: true },
    inquiryType: {
      type: String,
      enum: ["listing", "seller_profile", "advertisement"],
      default: "listing",
      index: true,
    },
    contactMethod: {
      type: String,
      enum: ["CALL", "WHATSAPP", ""],
      default: "",
      index: true,
    },
    advertisementName: { type: String, trim: true, default: "" },
    businessName: { type: String, trim: true, default: "" },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true },
    countryIso: { type: String, trim: true, uppercase: true },
    countryCode: { type: String, trim: true },
    city: { type: String, trim: true },
    message: { type: String, trim: true },
    translations: {
      type: Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ["new", "contacted", "closed"],
      default: "new",
    },
  },
  { timestamps: true }
);

leadSchema.index({ sellerId: 1, createdAt: -1 });
leadSchema.index({ dealerId: 1, createdAt: -1 });
leadSchema.index({ buyerId: 1, createdAt: -1 });
leadSchema.index({ advertisementId: 1, createdAt: -1 });
leadSchema.index({ countryIso: 1, createdAt: -1 });
leadSchema.index(
  { buyerId: 1, listingId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      buyerId: { $type: "objectId" },
      listingId: { $type: "objectId" },
    },
  }
);

export default model("Lead", leadSchema);
