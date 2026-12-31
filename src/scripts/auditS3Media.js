import dotenv from "dotenv";
import fs from "fs/promises";
import path from "path";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Advertisement from "../modules/advertisement/advertisement.model.js";
import Category from "../modules/catalog/models/category.model.js";
import Brand from "../modules/catalog/models/brand.model.js";
import Dealer from "../modules/dealer/dealer.model.js";
import User from "../modules/user/user.model.js";
import VehicleListing from "../modules/vehicleListing/vehicleListing.model.js";

dotenv.config();

const REPORT_PATH = path.resolve(process.cwd(), "s3-media-audit.md");
const CSV_REPORT_PATH = path.resolve(process.cwd(), "s3-media-audit.csv");

const S3_URL_PATTERN = /\.s3[.-][a-z0-9-]+\.amazonaws\.com\/|\.s3\.amazonaws\.com\/|amazonaws\.com\//i;

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasMediaReference = (value) => {
  if (!isObject(value)) return false;
  return Boolean(value.key || value.url);
};

const getByPath = (source, dottedPath) =>
  dottedPath.split(".").reduce((value, segment) => value?.[segment], source);

const pushMedia = (items, doc, fieldPath, value, meta = {}) => {
  if (!hasMediaReference(value)) return;

  const key = String(value.key || "").trim();
  const url = String(value.url || "").trim();

  if (!key && !S3_URL_PATTERN.test(url)) return;

  const normalizedKey = (key || url.split("amazonaws.com/")[1] || "").replace(/^\/+/, "");
  const folder = normalizedKey.includes("/")
    ? normalizedKey.split("/").slice(0, -1).join("/")
    : "(url-only)";

  items.push({
    collection: meta.collection,
    recordId: String(doc._id),
    publicId: meta.publicId ? String(meta.publicId) : "",
    title: meta.title ? String(meta.title) : "",
    fieldPath,
    folder,
    key: normalizedKey,
    url,
  });
};

const pushMediaPair = (items, doc, fieldPath, { urlPath, keyPath }, meta = {}) => {
  const url = getByPath(doc, urlPath);
  const key = getByPath(doc, keyPath);

  pushMedia(items, doc, fieldPath, { url, key }, meta);
};

const addSinglePath = (items, doc, fieldPath, meta) => {
  pushMedia(items, doc, fieldPath, getByPath(doc, fieldPath), meta);
};

const addArrayPath = (items, doc, fieldPath, meta) => {
  const value = getByPath(doc, fieldPath);
  if (!Array.isArray(value)) return;

  value.forEach((item, index) => {
    pushMedia(items, doc, `${fieldPath}.${index}`, item, meta);
  });
};

const addPairPath = (items, doc, pair, meta) => {
  pushMediaPair(items, doc, pair.fieldPath, pair, meta);
};

const auditCollection = async ({
  model,
  collection,
  select,
  makeMeta,
  paths = [],
  arrayPaths = [],
  pairPaths = [],
}) => {
  const items = [];
  const cursor = model.find({}).select(select).lean().cursor();

  for await (const doc of cursor) {
    const meta = {
      collection,
      ...(makeMeta ? makeMeta(doc) : {}),
    };

    paths.forEach((fieldPath) => addSinglePath(items, doc, fieldPath, meta));
    arrayPaths.forEach((fieldPath) => addArrayPath(items, doc, fieldPath, meta));
    pairPaths.forEach((pair) => addPairPath(items, doc, pair, meta));
  }

  return items;
};

const createFolderTree = (items) => {
  const groups = new Map();

  items.forEach((item) => {
    const folder = item.folder || "(url-only)";
    if (!groups.has(folder)) groups.set(folder, []);
    groups.get(folder).push(item);
  });

  return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
};

const escapeCell = (value) =>
  String(value || "")
    .replace(/\r?\n/g, " ")
    .replace(/\|/g, "\\|");

const escapeCsvCell = (value) => {
  const text = String(value || "");
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const renderCsv = (items) => {
  const headers = ["folder", "collection", "recordId", "publicId", "title", "fieldPath", "key", "url"];
  const rows = items.map((item) =>
    headers.map((header) => escapeCsvCell(item[header])).join(","),
  );

  return `${headers.join(",")}\n${rows.join("\n")}\n`;
};

const renderReport = (items) => {
  const byFolder = createFolderTree(items);
  const uniqueKeys = new Set(items.map((item) => item.key).filter(Boolean));
  const lines = [
    "# S3 Media Audit",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Total media references: ${items.length}`,
    `Unique storage keys: ${uniqueKeys.size}`,
    "",
    "## Folder Summary",
    "",
    "| Folder | References | Unique keys |",
    "| - | -: | -: |",
    ...byFolder.map(([folder, folderItems]) => {
      const folderUniqueKeys = new Set(folderItems.map((item) => item.key).filter(Boolean));
      return `| ${escapeCell(folder)} | ${folderItems.length} | ${folderUniqueKeys.size} |`;
    }),
    "",
    "## Folder Structure",
    "",
  ];

  for (const [folder, folderItems] of byFolder) {
    lines.push(`### ${folder}`);
    lines.push("");
    lines.push("| # | Collection | Record | Field | Key | URL |");
    lines.push("| - | - | - | - | - | - |");

    folderItems.forEach((item, index) => {
      const record = [item.publicId, item.title, item.recordId].filter(Boolean).join(" / ");
      lines.push(
        `| ${index + 1} | ${escapeCell(item.collection)} | ${escapeCell(record)} | ${escapeCell(
          item.fieldPath,
        )} | ${escapeCell(item.key)} | ${escapeCell(item.url)} |`,
      );
    });

    lines.push("");
  }

  return `${lines.join("\n")}\n`;
};

const run = async () => {
  await connectDB();

  const groups = await Promise.all([
    auditCollection({
      model: VehicleListing,
      collection: "vehiclelistings",
      select: "listingId vehicleInfo.title media vehicleInfo.images360",
      makeMeta: (doc) => ({
        publicId: doc.listingId,
        title: doc.vehicleInfo?.title,
      }),
      paths: ["media.featuredImage", "media.video", "media.brochure"],
      arrayPaths: ["media.images", "media.secondaryImages", "vehicleInfo.images360"],
    }),
    auditCollection({
      model: Dealer,
      collection: "dealers",
      select: "appId business.name business.tradeLicenseUrl branding documents",
      makeMeta: (doc) => ({
        publicId: doc.appId,
        title: doc.business?.name,
      }),
      paths: ["branding.showroomTourVideo"],
      arrayPaths: ["branding.showroomGallery", "documents"],
      pairPaths: [
        {
          fieldPath: "branding.logo",
          urlPath: "branding.logoUrl",
          keyPath: "branding.logoKey",
        },
        {
          fieldPath: "branding.coverBanner",
          urlPath: "branding.coverBannerUrl",
          keyPath: "branding.coverBannerKey",
        },
        {
          fieldPath: "business.tradeLicenseUrl",
          urlPath: "business.tradeLicenseUrl",
          keyPath: "documents.0.key",
        },
      ],
    }),
    auditCollection({
      model: Advertisement,
      collection: "advertisements",
      select: "advertisementId name creatives bundleSlotDrafts",
      makeMeta: (doc) => ({
        publicId: doc.advertisementId,
        title: doc.name,
      }),
      paths: ["creatives.desktop", "creatives.tablet", "creatives.mobile"],
    }),
    auditCollection({
      model: Category,
      collection: "categories",
      select: "name categoryImage megaMenuImage",
      makeMeta: (doc) => ({ title: doc.name }),
      paths: ["categoryImage", "megaMenuImage"],
    }),
    auditCollection({
      model: Brand,
      collection: "brands",
      select: "name brandLogo",
      makeMeta: (doc) => ({ title: doc.name }),
      paths: ["brandLogo"],
    }),
    auditCollection({
      model: User,
      collection: "users",
      select: "userId fullName profileImage dealerProfile.tradeLicenseDocumentUrl",
      makeMeta: (doc) => ({
        publicId: doc.userId,
        title: doc.fullName,
      }),
      paths: ["profileImage"],
      pairPaths: [
        {
          fieldPath: "dealerProfile.tradeLicenseDocumentUrl",
          urlPath: "dealerProfile.tradeLicenseDocumentUrl",
          keyPath: "dealerProfile.tradeLicenseDocumentKey",
        },
      ],
    }),
  ]);

  const items = groups.flat();

  for (const advertisement of await Advertisement.find({})
    .select("advertisementId name bundleSlotDrafts")
    .lean()) {
    const meta = {
      collection: "advertisements",
      publicId: advertisement.advertisementId,
      title: advertisement.name,
    };

    (advertisement.bundleSlotDrafts || []).forEach((slot, slotIndex) => {
      ["desktop", "tablet", "mobile"].forEach((device) => {
        pushMedia(
          items,
          advertisement,
          `bundleSlotDrafts.${slotIndex}.creatives.${device}`,
          slot.creatives?.[device],
          meta,
        );
      });
    });
  }

  items.sort((left, right) =>
    [left.folder, left.collection, left.publicId, left.fieldPath, left.key]
      .join("|")
      .localeCompare([right.folder, right.collection, right.publicId, right.fieldPath, right.key].join("|")),
  );

  await fs.writeFile(REPORT_PATH, renderReport(items), "utf8");
  await fs.writeFile(CSV_REPORT_PATH, renderCsv(items), "utf8");

  console.log(`S3 media audit complete: ${items.length} references`);
  console.log(REPORT_PATH);
  console.log(CSV_REPORT_PATH);
};

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
