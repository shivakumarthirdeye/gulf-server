import dotenv from "dotenv";
import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { PutObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";

const serverRoot = fileURLToPath(new URL("../../", import.meta.url));
dotenv.config({ path: path.join(serverRoot, ".env"), quiet: true });
const argv = process.argv.slice(2);
const flags = new Set(["--apply", "--upload-s3"]);
const options = new Set(["--source", "--output", "--report", "--manifest", "--quality"]);
for (const arg of argv) {
  if (!flags.has(arg) && !(options.has(arg.split("=")[0]) && arg.includes("="))) {
    throw new Error(`Unknown argument: ${arg}. Options use --name=value.`);
  }
}
const value = (name, fallback) => argv.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1) ?? fallback;
const apply = argv.includes("--apply");
const upload = argv.includes("--upload-s3");
if (upload && !apply) throw new Error("--upload-s3 requires --apply");
const quality = Number(value("--quality", process.env.AD_FALLBACK_WEBP_QUALITY || 88));
if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new Error("Quality must be an integer from 1 to 100");
const resolve = (name, fallback) => path.resolve(serverRoot, value(name, fallback));
const sourceRoot = resolve("--source", "public/ui");
const outputRoot = resolve("--output", "public/ui/advertisement-fallbacks");
const reportPath = resolve("--report", "advertisement-fallback-upload-report.md");
const manifestPath = resolve("--manifest", "advertisement-fallback-manifest.json");
const keyPrefix = "ui/advertisement-fallbacks";
const bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || process.env.AWS_BUCKET_NAME;
const publicBase = (process.env.AWS_S3_PUBLIC_URL || (bucket && process.env.AWS_REGION ? `https://${bucket}.s3.${process.env.AWS_REGION}.amazonaws.com` : "")).replace(/\/+$/, "");
const groups = [
  { name: "home-page-banner", count: 6, directories: { desktop: "homepage banner desktop size", tablet: "homepage banner tab", mobile: "homepage banner phone" } },
  { name: "listing-banner", count: 5, directories: { desktop: "listing page banner desktop", tablet: "listing page banner tab", mobile: "listing page phone" } },
  { name: "small-ad-banner", count: 5, directories: { desktop: "small advertisement desktop", tablet: "small advertisement tab", mobile: "small advertisement phone" } },
];

async function main() {
  if (upload && (!bucket || !process.env.AWS_REGION || !publicBase)) {
    throw new Error("Upload requires AWS_REGION, an S3 bucket and a public asset base URL.");
  }
  // Preflight every source before writing or uploading any asset. Numbered designs
  // must match across all devices; never infer devices from ambiguous filenames.
  const assets = [];
  for (const group of groups) {
    for (const [device, directory] of Object.entries(group.directories)) {
      const folder = path.join(sourceRoot, directory);
      const entries = (await fs.readdir(folder, { withFileTypes: true }))
        .filter((entry) => entry.isFile() && /\.(png|jpe?g|webp)$/i.test(entry.name));
      if (entries.length !== group.count) throw new Error(`${folder}: expected ${group.count} images, found ${entries.length}`);
      const numbers = new Set();
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))) {
        const match = /^(\d+)\.(png|jpe?g|webp)$/i.exec(entry.name);
        const design = Number(match?.[1]);
        if (!match || design < 1 || design > group.count || numbers.has(design)) throw new Error(`Invalid or duplicate design number: ${folder}/${entry.name}`);
        numbers.add(design);
        const source = path.join(folder, entry.name);
        const { data, info } = await sharp(source).rotate().webp({ quality }).toBuffer({ resolveWithObject: true });
        const sha256 = createHash("sha256").update(data).digest("hex");
        const fileName = `${group.name}-${String(design).padStart(2, "0")}-${sha256.slice(0, 12)}.webp`;
        const key = `${keyPrefix}/${group.name}/${device}/${fileName}`;
        const target = path.join(outputRoot, group.name, device, fileName);
        if (path.resolve(source) === path.resolve(target)) throw new Error("Source and target must differ");
        assets.push({ group: group.name, device, design, fileName, key, url: publicBase ? `${publicBase}/${key}` : null,
          source: path.relative(serverRoot, source).replace(/\\/g, "/"), width: info.width, height: info.height,
          sourceBytes: (await fs.stat(source)).size, bytes: data.length, sha256, data, target });
      }
    }
  }
  const s3 = upload ? new S3Client({ region: process.env.AWS_REGION }) : null;
  try {
    if (apply) {
      for (const asset of assets) {
        await fs.mkdir(path.dirname(asset.target), { recursive: true });
        await fs.writeFile(asset.target, asset.data);
        if (upload) {
          await s3.send(new PutObjectCommand({ Bucket: bucket, Key: asset.key, Body: asset.data,
            ContentType: "image/webp", CacheControl: "public, max-age=31536000, immutable",
            Metadata: { sha256: asset.sha256 } }));
          const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: asset.key }));
          if (head.ContentLength !== asset.bytes || head.ContentType !== "image/webp" || head.Metadata?.sha256 !== asset.sha256) {
            throw new Error(`S3 verification failed: ${asset.key}`);
          }
          const response = await fetch(asset.url, { method: "HEAD", signal: AbortSignal.timeout(30000) });
          if (!response.ok || !response.headers.get("content-type")?.startsWith("image/webp")) {
            throw new Error(`Public asset verification failed (${response.status}): ${asset.url}`);
          }
        }
        console.log(`${upload ? "Uploaded and verified" : "Prepared"}: ${asset.key}`);
      }
    }
  } finally {
    s3?.destroy();
  }
  // Publish manifests only after the entire run succeeds. No frontend source or
  // existing S3 object is changed/deleted; a failed run can safely be retried.
  const banners = Object.fromEntries(groups.map((group) => [group.name,
    Object.fromEntries(Object.keys(group.directories).map((device) => [device,
      assets.filter((asset) => asset.group === group.name && asset.device === device).map((asset) => asset.fileName)]))]));
  const manifest = { schemaVersion: 1, mode: apply ? upload ? "uploaded" : "prepared" : "dry-run", quality, keyPrefix, publicBaseUrl: publicBase || null, banners,
    assets: assets.map(({ data, target, ...asset }) => asset) };
  const total = assets.reduce((sum, asset) => sum + asset.bytes, 0);
  const original = assets.reduce((sum, asset) => sum + asset.sourceBytes, 0);
  const report = ["# Advertisement fallback upload report", "", `Mode: ${manifest.mode}`, `Assets: ${assets.length}`, `WebP quality: ${quality}`,
    `Original bytes: ${original}`, `WebP bytes: ${total}`, `Reduction: ${(100 * (1 - total / original)).toFixed(1)}%`, "",
    "| Group | Device | Design | Dimensions | Bytes | S3 key |", "| --- | --- | --- | --- | --- | --- |",
    ...assets.map((asset) => `| ${asset.group} | ${asset.device} | ${asset.design} | ${asset.width}x${asset.height} | ${asset.bytes} | ${asset.key} |`), "",
    "See advertisement-fallback-manifest.json for the device-specific filename map and asset URLs.", ""].join("\n");
  for (const [file, content] of [[manifestPath, JSON.stringify(manifest, null, 2) + "\n"], [reportPath, report]]) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content, "utf8");
  }
  console.log(`${manifest.mode}: ${assets.length} banners, ${(total / 1024 / 1024).toFixed(2)} MiB; ${(100 * (1 - total / original)).toFixed(1)}% smaller.`);
  console.log(`Manifest: ${manifestPath}`);
  if (!apply) console.log("Dry run: no WebP files or S3 objects written. Use --apply to prepare, --apply --upload-s3 to upload.");
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
