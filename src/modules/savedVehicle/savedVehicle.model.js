import mongoose from "mongoose";

const { Schema, model } = mongoose;

const savedVehicleSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    listing: {
      type: Schema.Types.ObjectId,
      ref: "VehicleListing",
      required: true,
    },
  },
  { timestamps: true }
);

savedVehicleSchema.index({ user: 1, listing: 1 }, { unique: true });
savedVehicleSchema.index({ user: 1, createdAt: -1 });

const SavedVehicle = model("SavedVehicle", savedVehicleSchema);

export default SavedVehicle;
