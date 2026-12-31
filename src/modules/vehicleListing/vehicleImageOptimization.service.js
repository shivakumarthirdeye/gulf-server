import path from "node:path";
import sharp from "sharp";

import { buildStoragePublicUrl, readStorageObject, writeStorageWebp } from "../../utils/storage.service.js";

export const LISTING_IMAGE_VARIANT_WIDTHS = Object.freeze([480, 960, 1600]);
const LISTING_IMAGE_ROOTS = [
  "vehicle-listings/media/images/",
  "vehicle-listings/media/admin-direct/images/",
  "vehicle-listings/media/",
];

const isListingImageKey = (key) => LISTING_IMAGE_ROOTS.some((root) => key.startsWith(root))
  && !key.includes("\\")
  && !key.split("/").some((segment) => !segment || segment === "." || segment === "..")
  && !key.startsWith("vehicle-listings/media/videos/")
  && !key.startsWith("vehicle-listings/media/brochures/");

export const getListingImageVariantKey = (sourceKey, width) => {
  if (!Number.isInteger(width) || width < 1 || width > 8192) {
    throw new Error(`Unsupported listing image width: ${width}`);
  }
  if (typeof sourceKey !== "string" || !isListingImageKey(sourceKey)) {
    throw new Error("Listing image key is outside the supported storage folder");
  }

  const extension = path.posix.extname(sourceKey);
  const baseKey = extension ? sourceKey.slice(0, -extension.length) : sourceKey;
  return `${baseKey}.gic-${width}.webp`;
};

export const buildListingImageVariants = (sourceKey, widths = LISTING_IMAGE_VARIANT_WIDTHS) => widths.map((width) => {
  const key = getListingImageVariantKey(sourceKey, width);
  return { width, key, url: buildStoragePublicUrl(key) };
});

export const generateListingImageVariants = async (sourceKey) => {
  const source = await readStorageObject(sourceKey);
  const image = sharp(source, { limitInputPixels: 40_000_000 }).rotate();
  const metadata = await image.metadata();

  if (!metadata.width || !metadata.height || metadata.width * metadata.height > 40_000_000) {
    throw new Error("Listing image dimensions are invalid or exceed the safe processing limit");
  }

  const sourceWidth = Number(metadata.width);
  const outputWidths = [...new Set([
    ...LISTING_IMAGE_VARIANT_WIDTHS.filter((width) => width < sourceWidth),
    Math.min(sourceWidth, LISTING_IMAGE_VARIANT_WIDTHS.at(-1)),
  ])].sort((first, second) => first - second);
  const variants = [];
  for (const width of outputWidths) {
    const key = getListingImageVariantKey(sourceKey, width);
    const body = await image
      .clone()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 90, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    const stored = await writeStorageWebp({ key, body: body.data });
    variants.push({ width: body.info.width, key: stored.key, url: stored.url });
  }

  return variants;
};

const optimizationRequests = new Map();

export const optimizeListingImageBestEffort = async (image) => {
  if (!image?.key || !isListingImageKey(image.key)) return image;
  let request = optimizationRequests.get(image.key);
  if (!request) {
    request = generateListingImageVariants(image.key)
      .catch((error) => {
        console.error("[listing image optimization] Derivatives were not created; original remains available", {
          key: image.key,
          error: error?.message || error,
        });
        return null;
      })
      .finally(() => optimizationRequests.delete(image.key));
    optimizationRequests.set(image.key, request);
  }

  const variants = await request;
  return variants ? { ...image, variants } : image;
};

export const optimizeListingImagesBestEffort = async (images = [], concurrency = 3) => {
  const results = new Array(images.length);
  const requestsByKey = new Map();
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, images.length) }, async () => {
    while (next < images.length) {
      const index = next;
      next += 1;
      const image = images[index];
      if (image?.key && requestsByKey.has(image.key)) {
        results[index] = await requestsByKey.get(image.key);
        continue;
      }
      const request = optimizeListingImageBestEffort(image);
      if (image?.key) requestsByKey.set(image.key, request);
      results[index] = await request;
    }
  });
  await Promise.all(workers);
  return results;
};
