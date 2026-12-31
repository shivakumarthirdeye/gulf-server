
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";
import sanitizeHtml from "sanitize-html";

import ApiError from "../../utils/ApiError.js";
import {
  uploadFile,
  deleteFile,
  getStorageKeyFromPublicUrl,
} from "../../utils/storage.service.js";

import Blog from "./blog.model.js";

import {
  hasCachedTranslation,
  resolveLanguage,
  translateDocuments,
} from "../translation/translation.service.js";

const SITE_URL = (process.env.PUBLIC_SITE_URL || "").replace(/\/+$/, "")
  .replace(/^https:\/\/gulfincart\.com(?=\/|$)/, "https://www.gulfincart.com");
const ASSET_BASE_URL = (process.env.PUBLIC_ASSET_BASE_URL || "").replace(/\/+$/, "");
const COVER_DIR = path.join(process.cwd(), "public", "blogs");
const COVER_URL_PREFIX = "/blogs";

const COUNTRY_CODES = {
  bahrain: "bh",
  kuwait: "kw",
  oman: "om",
  qatar: "qa",
  "saudi arabia": "sa",
  "united arab emirates": "ae",
  uae: "ae",
};

const EXTENSIONS = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

/* ---------------- helpers ---------------- */

export const resolveCountryCode = (input) => {
  const value = String(input || "").trim().toLowerCase();

  if (!value) return null;

  if (Object.values(COUNTRY_CODES).includes(value)) return value;

  return COUNTRY_CODES[value] || null;
};

// Keeps Arabic and other letters, so Arabic titles produce a valid slug.
export const slugify = (value) =>
  String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

const SANITIZE_OPTIONS = {
  allowedTags: [
    "h2",
    "h3",
    "p",
    "br",
    "b",
    "strong",
    "i",
    "em",
    "u",
    "ul",
    "ol",
    "li",
    "a",
    "img",
    "span",
    "div",
  ],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "alt"],
    span: ["style"],
    div: ["style"],
    p: ["style"],
  },
  allowedStyles: {
    "*": {
      "font-style": [/^italic$/, /^normal$/],
      "font-weight": [/^bold$/, /^normal$/, /^[1-9]00$/],
      "text-decoration": [/^underline$/, /^none$/],
      "text-decoration-line": [/^underline$/, /^none$/],
    },
  },
  allowedSchemes: ["http", "https", "mailto"],
  allowedSchemesByTag: {
    img: ["http", "https"],
  },
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: {
        ...attribs,
        target: "_blank",
        rel: "noopener noreferrer",
      },
    }),
  },
};

const sanitizeContent = (html) =>
  sanitizeHtml(String(html || ""), SANITIZE_OPTIONS);

const plainText = (html) =>
  sanitizeHtml(String(html || ""), {
    allowedTags: [],
    allowedAttributes: {},
  }).trim();

const toAssetUrl = (value) => {
  if (!value) return "";

  if (/^https?:\/\//i.test(value)) return value;

  return `${ASSET_BASE_URL}${value}`;
};

const parseDate = (value) => {
  if (!value) return null;

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
};

const assertObjectId = (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(404, "Blog not found.");
  }
};

/* ---------------- language translation ---------------- */

// Blog card fields translated for public listing and homepage.
const PUBLIC_CARD_TRANSLATION_PATHS = [
  "title",
  "summary",
  "category",
  "imageAlt",
  "author",
];

// Additional fields translated when opening a complete blog.
// SEO metadata is deliberately excluded from this list.
const PUBLIC_DETAIL_TRANSLATION_PATHS = [
  ...PUBLIC_CARD_TRANSLATION_PATHS,
  "content",
];

// Translate multiple blog documents in one batch.
const translatePublicBlogs = async (
  blogs,
  language,
  paths = PUBLIC_CARD_TRANSLATION_PATHS,
) => {
  if (
    language === "en" ||
    !Array.isArray(blogs) ||
    blogs.length === 0
  ) {
    return blogs;
  }

  await translateDocuments({
    documents: blogs,
    model: Blog,
    language,
    paths,
    htmlPaths: paths.includes("content") ? ["content"] : [],
  });

  // Keep translated HTML safe before returning it to the frontend.
  for (const blog of blogs) {
    if (paths.includes("content") && blog.content) {
      blog.content = sanitizeContent(blog.content);
    }
  }

  return blogs;
};

/* ---------------- SEO ---------------- */

const getBlogPath = ({ slug, countryCode }, language = "en") => {
  const params = new URLSearchParams();
  if (countryCode && countryCode !== "bh") params.set("country", countryCode);
  if (language === "ar") params.set("lang", "ar");
  return `/blogs/${encodeURIComponent(slug)}${params.size ? `?${params}` : ""}`;
};

const isArabicReady = (blog) =>
  ["title", "summary", "content"].every((path) =>
    hasCachedTranslation(blog, "ar", path, path === "content"),
  ) && /[\p{Script=Arabic}]/u.test(
    plainText(blog.translations?.ar?.content?.value || blog.content),
  );

const buildSeo = (blog, language = "en", arabicReady = false) => {
  const canonicalUrl = `${SITE_URL}${getBlogPath(blog, language)}`;
  const isArabic = language === "ar";
  const headline = (isArabic ? blog.metaTitleAr : blog.metaTitle) || blog.title;
  const description = (isArabic ? blog.metaDescriptionAr : blog.metaDescription) || blog.summary;

  const published = (
    blog.publishedAt || new Date()
  ).toISOString();

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline,
    description,
    inLanguage: language,

    ...(blog.coverImage
      ? { image: [toAssetUrl(blog.coverImage)] }
      : {}),

    author: {
      "@type": "Organization",
      name: blog.author || "GulfInCart",
    },

    publisher: {
      "@type": "Organization",
      name: "GulfInCart",
      url: SITE_URL,
    },

    datePublished: published,

    dateModified: (
      blog.updatedAt || new Date()
    ).toISOString(),

    articleSection: blog.category,

    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": canonicalUrl,
    },
  };

  const eligible =
    blog.status === "published" &&
    Boolean(headline && description && blog.slug && blog.coverImage) &&
    Boolean(plainText(blog.content)) &&
    (!isArabic || arabicReady);

  return {
    canonicalUrl,
    structuredData,
    robots: eligible ? "index,follow" : "noindex,follow",
  };
};

/* ---------------- cover image ---------------- */

const saveCover = async (file) => {
  const extension = EXTENSIONS[file.mimetype];

  if (!extension) {
    throw new ApiError(
      400,
      "Cover image must be a JPG, PNG, WEBP or GIF file.",
    );
  }

  const uploaded = await uploadFile({
    file,
    folder: "blogs",
  });

  return uploaded.url;
};

const removeCover = async (coverPath) => {
  if (!coverPath) return;

  if (/^https?:\/\//i.test(coverPath)) {
    try {
      const storageKey = getStorageKeyFromPublicUrl(coverPath);

      if (storageKey) {
        await deleteFile(storageKey);
      }
    } catch (error) {
      console.error("[Blog] Failed to delete stored cover image:", error);
    }

    return;
  }

  if (coverPath.startsWith(`${COVER_URL_PREFIX}/`)) {
    try {
      await fs.unlink(
        path.join(COVER_DIR, path.basename(coverPath)),
      );
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.error("[Blog] Failed to delete legacy cover image:", error);
      }
    }
  }
};

/* ---------------- serializers ---------------- */

const serializeAdmin = (doc) => {
  const blog = doc.toObject ? doc.toObject() : doc;

  return {
    ...blog,
    id: String(blog._id),
    coverImage: toAssetUrl(blog.coverImage),
    coverImagePath: blog.coverImage,

    metaTitleEn: blog.metaTitle || "",
    metaDescriptionEn: blog.metaDescription || "",
    metaTitleAr: blog.metaTitleAr || "",
    metaDescriptionAr: blog.metaDescriptionAr || "",
  };
};

const serializePublicCard = (blog) => ({
  id: String(blog._id),
  slug: blog.slug,
  title: blog.title,
  summary: blog.summary,
  category: blog.category,
  coverImage: toAssetUrl(blog.coverImage),
  imageAlt: blog.imageAlt || blog.title,
  author: blog.author,
  country: blog.country,
  countryCode: blog.countryCode,
  publishedAt: blog.publishedAt,
});

const serializePublicDetail = (blog, language, arabicReady) => {
  const seo = buildSeo(blog, language, arabicReady);

  return {
    ...serializePublicCard(blog),

    content: blog.content,
    arabicReady,

    // Original English SEO fields.
    metaTitle: blog.metaTitle || "",
    metaDescription: blog.metaDescription || "",
    metaTitleEn: blog.metaTitle || "",
    metaDescriptionEn: blog.metaDescription || "",

    // Arabic SEO fields entered by the admin.
    metaTitleAr: blog.metaTitleAr || "",
    metaDescriptionAr: blog.metaDescriptionAr || "",

    canonicalUrl: seo.canonicalUrl,
    structuredData: seo.structuredData,
    robots: seo.robots,
    updatedAt: blog.updatedAt,
  };
};

/* ---------------- validation ---------------- */

const buildFields = (body, existing = null) => {
  const pick = (key, fallback = "") =>
    body[key] !== undefined
      ? String(body[key]).trim()
      : existing?.[key] ?? fallback;

  // English meta stays in metaTitle / metaDescription.
  // The admin form sends metaTitleEn / metaDescriptionEn.
  const pickMeta = (enKey, legacyKey) => {
    if (body[enKey] !== undefined) return String(body[enKey]).trim();
    if (body[legacyKey] !== undefined) return String(body[legacyKey]).trim();
    return existing?.[legacyKey] ?? "";
  };

  const country = pick("country");
  const countryCode = resolveCountryCode(country);

  if (!countryCode) {
    throw new ApiError(400, "Please select a valid country.");
  }

  const title = pick("title");

  if (!title) {
    throw new ApiError(400, "Blog title is required.");
  }

  const category = pick("category");

  if (!category) {
    throw new ApiError(400, "Blog category is required.");
  }

  const slug = slugify(
    body.slug !== undefined && String(body.slug).trim()
      ? body.slug
      : existing?.slug || title,
  );

  if (!slug) {
    throw new ApiError(
      400,
      "A URL slug could not be generated. Please enter one manually.",
    );
  }

  return {
    country,
    countryCode,
    category,
    title,
    slug,
    imageAlt: pick("imageAlt"),
    summary: pick("summary"),

    content:
      body.content !== undefined
        ? sanitizeContent(body.content)
        : existing?.content || "",

    author: pick("author", "GulfInCart Editorial Team"),

    metaTitle: pickMeta("metaTitleEn", "metaTitle"),
    metaDescription: pickMeta("metaDescriptionEn", "metaDescription"),
    metaTitleAr: pick("metaTitleAr"),
    metaDescriptionAr: pick("metaDescriptionAr"),
  };
};

const assertPublishable = (fields, coverImage) => {
  if (!coverImage) {
    throw new ApiError(400, "Cover image is required to publish.");
  }

  if (!fields.summary) {
    throw new ApiError(400, "Short summary is required to publish.");
  }

  if (!plainText(fields.content)) {
    throw new ApiError(400, "Article content is required to publish.");
  }
};

const handleDuplicate = (error) => {
  if (error?.code === 11000) {
    throw new ApiError(
      409,
      "A blog with this slug already exists for this country.",
    );
  }

  throw error;
};

/* ---------------- admin ---------------- */

export const createBlog = async (body, file) => {
  const fields = buildFields(body);

  const status =
    body.status === "published" ? "published" : "draft";

  const coverImage = file ? await saveCover(file) : "";

  try {
    if (status === "published") {
      assertPublishable(fields, coverImage);
    }

    const publishedAt =
      status === "published"
        ? parseDate(body.publicationDate) || new Date()
        : parseDate(body.publicationDate);

    const draft = {
      ...fields,
      coverImage,
      status,
      publishedAt,
    };

    const blog = await Blog.create({
      ...draft,
      ...buildSeo(draft),
    });

    return serializeAdmin(blog);
  } catch (error) {
    await removeCover(coverImage);

    return handleDuplicate(error);
  }
};

export const updateBlog = async (id, body, file) => {
  assertObjectId(id);

  const existing = await Blog.findById(id);

  if (!existing) {
    throw new ApiError(404, "Blog not found.");
  }

  const fields = buildFields(body, existing);

  const status = body.status
    ? body.status === "published"
      ? "published"
      : "draft"
    : existing.status;

  const newCover = file ? await saveCover(file) : "";

  const coverImage = newCover || existing.coverImage;

  const previousCover = existing.coverImage;

  try {
    if (status === "published") {
      assertPublishable(fields, coverImage);
    }

    let publishedAt = existing.publishedAt;

    if (body.publicationDate !== undefined) {
      publishedAt = parseDate(body.publicationDate);
    }

    if (status === "published" && !publishedAt) {
      publishedAt = new Date();
    }

    const draft = {
      ...fields,
      coverImage,
      status,
      publishedAt,
      updatedAt: new Date(),
    };

    existing.set({
      ...draft,
      ...buildSeo(draft),
    });

    await existing.save();
  } catch (error) {
    await removeCover(newCover);

    return handleDuplicate(error);
  }

  if (newCover) {
    await removeCover(previousCover);
  }

  return serializeAdmin(existing);
};

export const setBlogStatus = async (id, status) => {
  assertObjectId(id);

  if (!["draft", "published"].includes(status)) {
    throw new ApiError(
      400,
      "Status must be draft or published.",
    );
  }

  const blog = await Blog.findById(id);

  if (!blog) {
    throw new ApiError(404, "Blog not found.");
  }

  if (status === "published") {
    assertPublishable(blog, blog.coverImage);

    blog.publishedAt = blog.publishedAt || new Date();
  }

  blog.status = status;

  blog.set(buildSeo(blog.toObject()));

  await blog.save();

  return serializeAdmin(blog);
};

export const deleteBlog = async (id) => {
  assertObjectId(id);

  const blog = await Blog.findByIdAndDelete(id);

  if (!blog) {
    throw new ApiError(404, "Blog not found.");
  }

  await removeCover(blog.coverImage);
};

export const getAdminBlog = async (id) => {
  assertObjectId(id);

  const blog = await Blog.findById(id);

  if (!blog) {
    throw new ApiError(404, "Blog not found.");
  }

  return serializeAdmin(blog);
};

export const listAdminBlogs = async (query = {}) => {
  const page = Math.max(
    parseInt(query.page, 10) || 1,
    1,
  );

  const limit = Math.min(
    Math.max(parseInt(query.limit, 10) || 20, 1),
    100,
  );

  const filter = {};

  if (query.status) {
    filter.status = query.status;
  }

  if (query.category) {
    filter.category = query.category;
  }

  const countryCode = resolveCountryCode(query.country);

  if (countryCode) {
    filter.countryCode = countryCode;
  }

  if (query.search) {
    filter.title = {
      $regex: String(query.search).replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&",
      ),
      $options: "i",
    };
  }

  const [items, total] = await Promise.all([
    Blog.find(filter)
      .select("-content")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),

    Blog.countDocuments(filter),
  ]);

  return {
    items: items.map(serializeAdmin),

    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

/* ---------------- public ---------------- */

const publishedFilter = () => ({
  status: "published",
  publishedAt: { $lte: new Date() },
});

// Public blog listing.
// English returns original fields.
// Arabic translates card fields using the existing translation service.

export const listPublicBlogs = async (query = {}, headers = {}) => {
  const page = Math.max(
    parseInt(query.page, 10) || 1,
    1,
  );

  const limit = Math.min(
    Math.max(parseInt(query.limit, 10) || 12, 1),
    50,
  );

  const language = resolveLanguage({ query, headers });

  const filter = publishedFilter();

  const countryCode = resolveCountryCode(query.country);

  if (countryCode) {
    filter.countryCode = countryCode;
  }

  if (query.category) {
    filter.category = String(query.category);
  }

  const cardFields = "slug title summary category coverImage imageAlt author country countryCode publishedAt";
  const cacheFields = PUBLIC_CARD_TRANSLATION_PATHS.map((field) => `translations.ar.${field}`).join(" ");
  const [items, total] = await Promise.all([
    Blog.find(filter)
      .select(language === "ar" ? `${cardFields} ${cacheFields}` : cardFields)
      .sort({ publishedAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),

    Blog.countDocuments(filter),
  ]);

  const sources = language === "ar"
    ? items.map((blog) => ({ ...blog, translations: blog.translations ??= {} }))
    : [];
  await translatePublicBlogs(items, language, PUBLIC_CARD_TRANSLATION_PATHS);
  const localized = sources.every((blog) =>
    ["title", "summary"].every((key) => hasCachedTranslation(blog, "ar", key)),
  );

  return {
    items: items.map(serializePublicCard),
    localized,

    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
};

// Public blog details.
// Article content and display fields can be translated.
// Use editorial metadata when available and localized article fields as the fallback.

export const getPublicBlogBySlug = async (slug, query = {}, headers = {}) => {
  const language = resolveLanguage({ query, headers });
  const countryCode = resolveCountryCode(query.country);
  if (query.country && !countryCode) throw new ApiError(404, "Blog not found.");

  const base = { ...publishedFilter(), slug: String(slug).toLowerCase() };
  const find = (filter) => Blog.findOne(filter).sort({ language: -1, publishedAt: -1, _id: -1 }).lean();
  // Legacy article links have no country. Prefer Bahrain, then resolve consistently.
  const blog = await find({ ...base, countryCode: countryCode || "bh" })
    || (!countryCode && await find(base));

  if (!blog) throw new ApiError(404, "Blog not found.");

  const source = { ...blog, translations: blog.translations ??= {} };
  await translatePublicBlogs([blog], language, PUBLIC_DETAIL_TRANSLATION_PATHS);

  return serializePublicDetail(blog, language, isArabicReady(source));
};

export const listPublishedBlogsForSitemap = async () => {
  const published = await Blog.find(publishedFilter())
    .select("slug language countryCode title summary content coverImage metaTitle metaDescription metaTitleAr metaDescriptionAr translations.ar status publishedAt updatedAt")
    .sort({ language: -1, publishedAt: -1, _id: -1 })
    .lean();

  const urls = [];
  const seen = new Set();
  const markets = new Set();
  for (const blog of published) {
    const path = getBlogPath(blog);
    if (seen.has(path)) continue;
    seen.add(path);
    if (buildSeo(blog).robots !== "index,follow") continue;
    const lastModified = (blog.updatedAt || blog.publishedAt)?.toISOString();
    urls.push({ path, lastModified, type: "blog" });
    const indexPath = `/blogs${new URL(path, "https://routing.invalid").search}`;
    markets.add(indexPath);

    if (isArabicReady(blog)) {
      const arabicPath = getBlogPath(blog, "ar");
      urls.push({ path: arabicPath, lastModified, type: "blog" });
    }
  }
  return [...markets].map((path) => ({ path, type: "blogIndex" })).concat(urls);
};
