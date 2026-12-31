import mongoose from "mongoose";

const blogSchema = new mongoose.Schema(
  {
    country: {
      type: String,
      required: true,
      trim: true,
    },

    countryCode: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },

    language: {
      type: String,
      enum: ["en", "ar"],
      default: "en",
    },

    category: {
      type: String,
      required: true,
      trim: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },

    coverImage: {
      type: String,
      default: "",
    },

    imageAlt: {
      type: String,
      default: "",
      trim: true,
    },

    summary: {
      type: String,
      default: "",
      trim: true,
    },

    content: {
      type: String,
      default: "",
    },

    author: {
      type: String,
      default: "GulfInCart Editorial Team",
      trim: true,
    },

    // English meta (the admin form calls these "Meta Title English" / "Meta Description English").
    metaTitle: {
      type: String,
      default: "",
      trim: true,
    },

    metaDescription: {
      type: String,
      default: "",
      trim: true,
    },

    // Arabic meta, entered manually in the admin.
    metaTitleAr: {
      type: String,
      default: "",
      trim: true,
    },

    metaDescriptionAr: {
      type: String,
      default: "",
      trim: true,
    },

    canonicalUrl: {
      type: String,
      default: "",
    },

    structuredData: {
      type: Object,
      default: null,
    },

    robots: {
      type: String,
      enum: ["index,follow", "noindex,follow"],
      default: "noindex,follow",
    },

    status: {
      type: String,
      enum: ["draft", "published"],
      default: "draft",
    },

    publishedAt: {
      type: Date,
      default: null,
    },

    // Stores cached translations without changing original content.
    translations: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
  }
);

// The same slug is allowed in a different country or language.
blogSchema.index(
  {
    countryCode: 1,
    language: 1,
    slug: 1,
  },
  {
    unique: true,
  }
);

blogSchema.index({ countryCode: 1, status: 1, publishedAt: -1, _id: -1 });

blogSchema.index({
  status: 1,
  publishedAt: -1,
});

export default mongoose.model("Blog", blogSchema);