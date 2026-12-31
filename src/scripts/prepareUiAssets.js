import dotenv from "dotenv";
import fs from "fs/promises";
import path from "path";
import process from "process";

import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import mongoose from "mongoose";
import sharp from "sharp";

import connectDB from "../config/database.js";
import FacetOption from "../modules/catalog/models/facetOption.model.js";
import {
  CATALOG_MENU_GROUPS,
} from "../modules/catalog/catalog.service.js";

dotenv.config();

const IMAGE_EXTENSIONS = new Set([
  ".avif",
  ".gif",
  ".jfif",
  ".jpeg",
  ".jpg",
  ".png",
  ".svg",
  ".webp",
]);

const args = new Set(process.argv.slice(2));
const getArgValue = (name, fallback) => {
  const prefix = `${name}=`;
  const match = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
};

const shouldApply = args.has("--apply");
const shouldUpload = args.has("--upload-s3");
const shouldIncludeDbFacets = args.has("--include-db-facets");
const shouldDeleteOriginals = args.has("--delete-originals");
const webpQuality = Number(getArgValue("--quality", process.env.UI_ASSET_WEBP_QUALITY || 88));

const sourceRoot = path.resolve(
  process.cwd(),
  getArgValue("--source", process.env.UI_ASSET_SOURCE_DIR || "public/ui"),
);
const targetRoot = path.resolve(
  process.cwd(),
  getArgValue("--target", process.env.UI_ASSET_TARGET_DIR || "public/ui"),
);
const reportPath = path.resolve(
  process.cwd(),
  getArgValue("--report", "ui-asset-prepare-report.md"),
);

const getBucketName = () =>
  process.env.AWS_S3_BUCKET_NAME ||
  process.env.S3_BUCKET_NAME ||
  process.env.AWS_BUCKET_NAME;

const getS3Client = () =>
  new S3Client({
    region: process.env.AWS_REGION,
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
  });

const slug = (value = "") =>
  String(value)
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\+/g, " ")
    .replace(/[_/\\]+/g, " ")
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/\bpng\b/g, "")
    .replace(/\bsapace\b/g, "space")
    .replace(/\brouring\b/g, "touring")
    .replace(/\bwheeloader\b/g, "wheel loader")
    .replace(/\bbotton\b/g, "button")
    .replace(/\bwindoe\b/g, "window")
    .replace(/\bclustor\b/g, "cluster")
    .replace(/\bcolour\b/g, "color")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

const extname = (filePath) => path.extname(filePath).toLowerCase();

const bodyColorSlugs = [
  "white",
  "pearl-white",
  "silver",
  "grey",
  "dark-grey",
  "black",
  "blue",
  "light-blue",
  "dark-blue",
  "red",
  "maroon",
  "orange",
  "yellow",
  "gold",
  "champagne",
  "brown",
  "beige",
  "green",
  "dark-green",
  "purple",
  "pink",
  "turquoise",
  "copper",
  "bronze",
  "matte-grey",
  "two-tone",
  "other",
];

const countrySlugs = [
  "capital-governorate",
  "muharraq-governorate",
  "northern-governorate",
  "southern-governorate",
  "riyadh",
  "makkah",
  "madinah",
  "eastern-province",
  "al-qassim",
  "asir",
  "tabuk",
  "ha-il",
  "northern-borders",
  "jazan",
  "najran",
  "al-bahah",
  "al-jouf",
  "abu-dhabi",
  "dubai",
  "sharjah",
  "ajman",
  "umm-al-quwain",
  "ras-al-khaimah",
  "fujairah",
  "al-asimah",
  "hawalli",
  "farwaniya",
  "ahmadi",
  "jahra",
  "mubarak-al-kabeer",
  "muscat",
  "dhofar",
  "musandam",
  "al-buraimi",
  "al-dakhiliyah",
  "north-al-batinah",
  "south-al-batinah",
  "north-al-sharqiyah",
  "south-al-sharqiyah",
  "al-dhahirah",
  "al-wusta",
  "doha",
  "al-rayyan",
  "al-wakrah",
  "al-khor",
  "al-daayen",
  "umm-salal",
  "al-shamal",
  "al-shahaniya",
];

const featuredIconSlugs = [
  "air-conditioning",
  "climate-control",
  "rear-ac",
  "leather-seats",
  "fabric-seats",
  "power-seats",
  "heated-seats",
  "ventilated-seats",
  "memory-seats",
  "keyless-entry",
  "push-button",
  "remote-engine",
  "power-window",
  "power-door",
  "power-tailgate",
  "sunroof",
  "panoramic-sunroof",
  "cruise-control",
  "adaptive-cruise-control",
  "steering-control",
  "wireless-charger",
  "traffic-sign-recognition",
  "apple-carplay",
  "android-auto",
  "bluetooth",
  "touchscreen-display",
  "digital-cluster",
  "sound-system",
  "rear-entertainment",
  "head-up-display",
];

const searchBodyTypeSlugs = [
  "chassis-cab",
  "convertible",
  "coupe",
  "crossover",
  "fastback",
  "hatchback",
  "liftback",
  "minivan",
  "mvp",
  "pickup",
  "roadster",
  "sedan",
  "suv",
  "targa",
  "van",
  "waggon",
];

const preferredSourceByExpectedPath = {
  "ui/home/body-type/touring-bike.webp": "home/bike-category/rouringbike.png",
  "ui/home/categories/cars.webp": "home/categories/car.png",
  "ui/home/categories/special_number.webp": "home/categories/spacial-number.png",
};

const staticExpectedPaths = [
  "ui/user-home-hero.webp",
  "ui/ads-form/homepage-banner-preview.webp",
  "ui/ads-form/listingpage-banner-preview.webp",
  "ui/ads-form/small-ad-space-preview.webp",
  "ui/home/categories/cars.webp",
  "ui/home/categories/bike.webp",
  "ui/home/categories/commercial-vehicle.webp",
  "ui/home/categories/heavy-equipment.webp",
  "ui/home/categories/buggy.webp",
  "ui/home/categories/carvaan.webp",
  "ui/home/categories/special_number.webp",
  "ui/home/categories/showroom-and-dealer.webp",
  "ui/home/body-type/suv-car.webp",
  "ui/home/body-type/sedan.webp",
  "ui/home/body-type/hatchback-car.webp",
  "ui/home/body-type/crossover-car.webp",
  "ui/home/body-type/coupe-car.webp",
  "ui/home/body-type/convertible-car.webp",
  "ui/home/body-type/cruiser.webp",
  "ui/home/body-type/sportbike.webp",
  "ui/home/body-type/touring-bike.webp",
  "ui/home/body-type/adventure-bike.webp",
  "ui/home/body-type/scooter.webp",
  "ui/home/body-type/nakedbike.webp",
  "ui/home/body-type/buses.webp",
  "ui/home/body-type/trucks.webp",
  "ui/home/body-type/vans.webp",
  "ui/home/body-type/pickup-trucks.webp",
  "ui/home/body-type/trailers.webp",
  "ui/home/body-type/box-trucks.webp",
  "ui/home/body-type/he-excavator.webp",
  "ui/home/body-type/he-wheel-loader.webp",
  "ui/home/body-type/he-bulldozer.webp",
  "ui/home/body-type/he-backhoe-loader.webp",
  "ui/home/body-type/he-forklift.webp",
  "ui/home/body-type/he-mobile-crane.webp",
  "ui/search/fuel-type/diesel.webp",
  "ui/search/fuel-type/petrol.webp",
  "ui/search/fuel-type/electric.webp",
  "ui/search/fuel-type/hybrid.webp",
  "ui/search/fuel-type/plug-in-hybrid.webp",
  "ui/search/fuel-type/cng.webp",
  "ui/search/fuel-type/lng.webp",
  ...searchBodyTypeSlugs.map((item) => `ui/search/body-type/${item}.webp`),
  ...featuredIconSlugs.map((item) => `ui/search/featured/${item}.webp`),
  ...bodyColorSlugs.map((item) => `ui/search/body-color/${item}.webp`),
  ...countrySlugs.map((item) => `ui/country/${item}.webp`),
];

const fileExists = async (filePath) => {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
};

const walkFiles = async (directory) => {
  if (!(await fileExists(directory))) return [];

  const entries = await fs.readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return walkFiles(fullPath);
      if (!entry.isFile()) return [];
      return IMAGE_EXTENSIONS.has(extname(fullPath)) ? [fullPath] : [];
    }),
  );

  return files.flat();
};

const getFacetBodyTypePaths = async () => {
  if (!shouldIncludeDbFacets) return [];

  try {
    await connectDB();
    const categoryNames = CATALOG_MENU_GROUPS.flatMap((group) => [
      group.categoryName,
      ...(group.categoryAliases || []),
    ]);

    const options = await FacetOption.find({
      facetKey: "type",
      status: "ACTIVE",
      isDeleted: false,
    })
      .populate("category", "name")
      .select("value category")
      .lean();

    return options
      .filter((option) => categoryNames.includes(option.category?.name))
      .map((option) => `ui/search/body-type/${slug(option.value)}.webp`);
  } catch (error) {
    console.warn(`[prepareUiAssets] DB facet lookup skipped: ${error.message}`);
    return [];
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
};

const getMatchKeys = (relativePath) => {
  const normalizedRelative = relativePath.replace(/\\/g, "/");
  const parsed = path.posix.parse(normalizedRelative);
  const parent = parsed.dir.split("/").pop() || "";
  const grandParent = parsed.dir.split("/").slice(-2).join("-");
  const base = slug(parsed.name);

  return new Set([
    base,
    slug(`${parent}-${parsed.name}`),
    slug(`${grandParent}-${parsed.name}`),
    slug(normalizedRelative),
  ]);
};

const findBestMatch = (expectedPath, candidates, usedFiles) => {
  const preferredSource = preferredSourceByExpectedPath[expectedPath];
  if (preferredSource) {
    const preferredMatch = candidates.find(
      (candidate) =>
        !usedFiles.has(candidate.fullPath) &&
        candidate.sourceRelative.toLowerCase() === preferredSource.toLowerCase(),
    );

    if (preferredMatch) {
      return {
        match: preferredMatch,
        ambiguous: [],
      };
    }
  }

  const expectedRelative = expectedPath.replace(/^ui\//, "");
  const expectedKeys = getMatchKeys(expectedRelative);
  const expectedBase = slug(path.posix.basename(expectedPath, ".webp"));
  const expectedFolder = path.posix.dirname(expectedRelative).split("/").pop();

  const scored = candidates
    .filter((candidate) => !usedFiles.has(candidate.fullPath))
    .map((candidate) => {
      let score = 0;
      for (const key of candidate.keys) {
        if (expectedKeys.has(key)) score += 100;
      }
      if (candidate.base === expectedBase) score += 120;
      if (candidate.parent === slug(expectedFolder)) score += 25;
      if (candidate.fullPath.toLowerCase().endsWith(".webp")) score += 5;
      return { candidate, score };
    })
    .filter((item) => item.score > 0)
    .sort((first, second) => second.score - first.score);

  if (!scored.length) return { match: null, ambiguous: [] };

  const [best, second] = scored;
  const ambiguous = second && best.score === second.score ? scored.filter((item) => item.score === best.score) : [];

  return {
    match: ambiguous.length ? null : best.candidate,
    ambiguous,
  };
};

const convertToWebp = async (sourcePath, targetPath) => {
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  const extension = extname(sourcePath);

  if (path.resolve(sourcePath) === path.resolve(targetPath) && extension === ".webp") {
    return;
  }

  if (extension === ".svg") {
    await sharp(sourcePath, { density: 192 })
      .webp({ quality: webpQuality })
      .toFile(targetPath);
    return;
  }

  await sharp(sourcePath)
    .rotate()
    .webp({ quality: webpQuality })
    .toFile(targetPath);
};

const uploadToS3 = async (targetPath, key) => {
  const bucket = getBucketName();
  if (!bucket) {
    throw new Error("S3 bucket env is missing. Set AWS_S3_BUCKET_NAME, S3_BUCKET_NAME, or AWS_BUCKET_NAME.");
  }

  const body = await fs.readFile(targetPath);
  await getS3Client().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: "image/webp",
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
};

const renderReport = ({ matched, missing, ambiguous, leftovers, expectedCount }) => {
  const lines = [
    "# UI Asset Prepare Report",
    "",
    `Mode: ${shouldApply ? "apply" : "dry-run"}`,
    `Upload S3: ${shouldUpload ? "yes" : "no"}`,
    `Include DB facets: ${shouldIncludeDbFacets ? "yes" : "no"}`,
    `Source: ${sourceRoot}`,
    `Target: ${targetRoot}`,
    `Expected assets: ${expectedCount}`,
    `Matched: ${matched.length}`,
    `Missing: ${missing.length}`,
    `Ambiguous: ${ambiguous.length}`,
    `Leftover source images: ${leftovers.length}`,
    "",
    "## Matched",
    "",
    "| Source | Target |",
    "| - | - |",
    ...matched.map((item) => `| ${item.sourceRelative} | ${item.targetRelative} |`),
    "",
    "## Missing",
    "",
    ...missing.map((item) => `- ${item}`),
    "",
    "## Ambiguous",
    "",
    ...ambiguous.map(
      (item) =>
        `- ${item.expected}: ${item.candidates.map((candidate) => candidate.sourceRelative).join(", ")}`,
    ),
    "",
    "## Leftover Source Images",
    "",
    ...leftovers.map((item) => `- ${item.sourceRelative}`),
    "",
  ];

  return `${lines.join("\n")}\n`;
};

const main = async () => {
  const expected = Array.from(new Set([...staticExpectedPaths, ...(await getFacetBodyTypePaths())])).sort();
  const sourceFiles = await walkFiles(sourceRoot);
  const candidates = sourceFiles.map((fullPath) => {
    const sourceRelative = path.relative(sourceRoot, fullPath).replace(/\\/g, "/");
    const parsed = path.posix.parse(sourceRelative);
    return {
      fullPath,
      sourceRelative,
      parent: slug(parsed.dir.split("/").pop() || ""),
      base: slug(parsed.name),
      keys: getMatchKeys(sourceRelative),
    };
  });

  const usedFiles = new Set();
  const matched = [];
  const missing = [];
  const ambiguous = [];

  for (const expectedPath of expected) {
    const { match, ambiguous: ambiguousMatches } = findBestMatch(expectedPath, candidates, usedFiles);

    if (ambiguousMatches.length) {
      ambiguous.push({
        expected: expectedPath,
        candidates: ambiguousMatches.map((item) => item.candidate),
      });
      continue;
    }

    if (!match) {
      missing.push(expectedPath);
      continue;
    }

    usedFiles.add(match.fullPath);
    const targetPath = path.join(targetRoot, expectedPath.replace(/^ui\//, ""));

    matched.push({
      source: match.fullPath,
      target: targetPath,
      sourceRelative: match.sourceRelative,
      targetRelative: expectedPath,
    });
  }

  if (shouldApply) {
    for (const item of matched) {
      await convertToWebp(item.source, item.target);
      if (shouldUpload) {
        await uploadToS3(item.target, item.targetRelative);
      }
      if (shouldDeleteOriginals && path.resolve(item.source) !== path.resolve(item.target)) {
        await fs.unlink(item.source).catch(() => {});
      }
    }
  }

  const leftovers = candidates.filter((candidate) => !usedFiles.has(candidate.fullPath));
  await fs.writeFile(
    reportPath,
    renderReport({
      matched,
      missing,
      ambiguous,
      leftovers,
      expectedCount: expected.length,
    }),
    "utf8",
  );

  console.log(`UI asset report written: ${reportPath}`);
  console.log(`Matched ${matched.length}/${expected.length}, missing ${missing.length}, ambiguous ${ambiguous.length}, leftovers ${leftovers.length}`);

  if (!shouldApply) {
    console.log("Dry run only. Re-run with --apply to write converted WebP files.");
  }
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
