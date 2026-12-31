import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import sharp from "sharp";

dotenv.config({ path: fileURLToPath(new URL("../../.env", import.meta.url)), quiet: true });

// Add ONLY the currently right-facing body types, or pass their names as arguments.
// Example: ["Cruiser", "Sport Bike", "Touring", "Adventure Bike", "Scooter", "Naked Bike"]
// Each run flips the selected images again; it does not detect their direction.
const bodyTypesToFlip = [];

const images = {
  "suv": "suv-car.webp",
  "sedan": "sedan.webp",
  "hatchback": "hatchback-car.webp",
  "pick-up": "suv-car.webp",
  "crossover": "crossover-car.webp",
  "coupe": "coupe-car.webp",
  "convertible": "convertible-car.webp",
  "cruiser": "cruiser.webp",
  "sport bike": "sportbike.webp",
  "touring": "touring-bike.webp",
  "adventure bike": "adventure-bike.webp",
  "scooter": "scooter.webp",
  "naked bike": "nakedbike.webp",
  "buses": "buses.webp",
  "trucks": "trucks.webp",
  "vans": "vans.webp",
  "pickup trucks": "pickup-trucks.webp",
  "trailers": "trailers.webp",
  "box trucks": "box-trucks.webp",
  "excavator": "he-excavator.webp",
  "loader": "he-wheel-loader.webp",
  "bulldozer": "he-bulldozer.webp",
  "backhoe loader": "he-backhoe-loader.webp",
  "forklift": "he-forklift.webp",
  "crane": "he-mobile-crane.webp",
};

async function main() {
  const names = process.argv.length > 2 ? process.argv.slice(2) : bodyTypesToFlip;
  if (!names.length) throw new Error('Add body types to bodyTypesToFlip or pass names, e.g. "Sport Bike" "Scooter".');
  const files = names.map((name) => {
    const normalized = name.trim().toLowerCase();
    if (!Object.hasOwn(images, normalized)) throw new Error(`Unknown body type: ${name}`);
    return images[normalized];
  });
  const Bucket = process.env.AWS_S3_BUCKET_NAME || process.env.S3_BUCKET_NAME || process.env.AWS_BUCKET_NAME;
  if (!Bucket || !process.env.AWS_REGION) throw new Error("Set an S3 bucket and AWS_REGION in gulf-server/.env.");

  const s3 = new S3Client({ region: process.env.AWS_REGION });
  try {
    // SUV and Pick-up share an image; flip each S3 key only once per run.
    for (const file of new Set(files)) {
      const Key = `ui/home/body-type/${file}`;
      const original = await s3.send(new GetObjectCommand({ Bucket, Key }));
      const bytes = await original.Body.transformToByteArray();
      const Body = await sharp(bytes).flop().webp({ lossless: true }).toBuffer();
      const Metadata = { ...original.Metadata };
      if (Metadata.sha256) Metadata.sha256 = createHash("sha256").update(Body).digest("hex");
      await s3.send(new PutObjectCommand({
        Bucket, Key, Body,
        ContentType: original.ContentType || "image/webp",
        CacheControl: original.CacheControl || "public, max-age=31536000",
        Metadata,
        IfMatch: original.ETag,
      }));
      console.log(`Flipped and uploaded: s3://${Bucket}/${Key}`);
    }
  } finally {
    s3.destroy();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
