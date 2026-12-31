import mongoose from "mongoose";

// One document per browser. The unique _id makes retries idempotent,
// including concurrent requests and requests whose response was lost.
const siteVisitorSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    countryIsos: { type: [String], default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

siteVisitorSchema.index({ countryIsos: 1 }, { sparse: true });

export default mongoose.model("SiteVisitor", siteVisitorSchema);
