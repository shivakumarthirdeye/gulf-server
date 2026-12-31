import mongoose from "mongoose";

const { Schema, model } = mongoose;

/*
| Links one car in a vendor feed (its feed id) to the GulfInCart listing we
| created for it. Kept separate from vehicle_listings so the listing model is
| unchanged.
*/
const feedListingLinkSchema = new Schema(
  {
    source: { type: Schema.Types.ObjectId, ref: "FeedSource", required: true },
    externalId: { type: String, required: true, trim: true, maxlength: 200 },
    listing: { type: Schema.Types.ObjectId, ref: "VehicleListing", required: true },
    // Hash of the mapped listing content; unchanged hash = nothing to update.
    contentHash: { type: String, default: "" },
    state: { type: String, enum: ["ACTIVE", "REMOVED"], default: "ACTIVE" },
    // True only when WE hid the listing because it left the feed, so we never
    // re-activate a listing the dealer or an admin turned off themselves.
    hiddenByFeed: { type: Boolean, default: false },
    firstSeenAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },
    missingSince: { type: Date, default: null },
  },
  { timestamps: true, collection: "feed_listing_links" },
);

feedListingLinkSchema.index({ source: 1, externalId: 1 }, { unique: true });
feedListingLinkSchema.index({ source: 1, state: 1 });
feedListingLinkSchema.index({ listing: 1 });

const FeedListingLink = mongoose.models.FeedListingLink || model("FeedListingLink", feedListingLinkSchema);

export default FeedListingLink;
