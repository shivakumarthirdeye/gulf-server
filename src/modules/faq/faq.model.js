import mongoose from "mongoose";

export const FAQ_SECTIONS = ["home", "become-dealer", "support"];

const faqSchema = new mongoose.Schema(
  {
    section: {
      type: String,
      enum: FAQ_SECTIONS,
      required: true,
      index: true,
    },
    question: { type: String, required: true, trim: true },
    answer: { type: String, required: true, trim: true },
    order: { type: Number, default: 0 },
    translations: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    status: {
      type: String,
      enum: ["published", "draft"],
      default: "published",
    },
  },
  { timestamps: true }
);

faqSchema.index({ section: 1, status: 1, order: 1 });

// The admin panel reads `faq.id`, so expose _id as id.
faqSchema.set("toJSON", {
  virtuals: true,
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret._id.toString();
    delete ret._id;
    return ret;
  },
});

export default mongoose.model("Faq", faqSchema);