import mongoose from "mongoose";

const careerApplicationSchema = new mongoose.Schema(
  {
    applicationId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    position: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CareerPosition",
      required: false, // applicant can enter a role that isn't a listed opening
    },
    positionTitle: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    mobile: { type: String, trim: true },
    governmentId: { type: String, required: true, trim: true },
    message: { type: String, trim: true },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

const CareerApplication = mongoose.model("CareerApplication", careerApplicationSchema);

export default CareerApplication;
