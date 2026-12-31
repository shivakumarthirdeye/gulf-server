import mongoose from "mongoose";

const dealerRatingSchema = new mongoose.Schema(
  {
    dealer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Dealer",
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

dealerRatingSchema.index({ dealer: 1, user: 1 }, { unique: true });

const DealerRating = mongoose.model("DealerRating", dealerRatingSchema);

export default DealerRating;
