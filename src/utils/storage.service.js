import crypto from "crypto";
import fs from "fs/promises";
import path from "path";

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  CopyObjectCommand,
  PutObjectCommand,
  UploadPartCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import ApiError from "../utils/ApiError.js";

const getBucketName = () =>
  process.env.AWS_S3_BUCKET_NAME ||
  process.env.S3_BUCKET_NAME ||
  process.env.AWS_BUCKET_NAME;

const hasS3Config = () =>
  Boolean(
    process.env.AWS_REGION &&
      process.env.AWS_ACCESS_KEY_ID &&
      process.env.AWS_SECRET_ACCESS_KEY &&
      getBucketName()
  );

const createS3Client = () =>
  new S3Client({
    region: process.env.AWS_REGION,

    credentials: {
      accessKeyId:
        process.env.AWS_ACCESS_KEY_ID,

      secretAccessKey:
        process.env.AWS_SECRET_ACCESS_KEY,
    },
  });

const requireS3Config = () => {
  if (!hasS3Config()) {
    throw ApiError(
      500,
      "S3 direct upload is not configured"
    );
  }
};

const getPublicBaseUrl = () => {
  const configuredBaseUrl = process.env.AWS_S3_PUBLIC_URL?.replace(
    /\/$/,
    ""
  );

  if (configuredBaseUrl) {
    return configuredBaseUrl;
  }

  const bucketName = getBucketName();
  const region = process.env.AWS_REGION;

  if (!bucketName || !region) {
    throw ApiError(
      500,
      "S3 bucket and region are required to build public image URLs"
    );
  }

  return `https://${bucketName}.s3.${region}.amazonaws.com`;
};

const getFileExtension = (fileName = "") => {
  const extension = fileName
    .split(".")
    .pop()
    ?.toLowerCase();

  return extension || "jpg";
};

const uploadLocalFile = async ({
  file,
  folder,
  uniqueName,
}) => {
  const normalizedFolder = folder
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");

  const key = `${normalizedFolder}/${uniqueName}`;
  const targetDirectory = path.resolve(
    process.cwd(),
    "public",
    normalizedFolder
  );
  const targetPath = path.join(targetDirectory, uniqueName);

  await fs.mkdir(targetDirectory, { recursive: true });
  await fs.writeFile(targetPath, file.buffer);

  return {
    url: `/${key}`,
    key,
  };
};

export const uploadFile = async ({
  file,
  folder,
}) => {
  if (!file?.buffer) {
    throw ApiError(
      400,
      "Valid image file is required"
    );
  }

  const extension = getFileExtension(
    file.originalname
  );

  const uniqueName = `${Date.now()}-${crypto.randomUUID()}.${extension}`;

  const key = `${folder}/${uniqueName}`;

  if (!hasS3Config()) {
    return uploadLocalFile({
      file,
      folder,
      uniqueName,
    });
  }

  const s3Client = createS3Client();

  await s3Client.send(
    new PutObjectCommand({
      Bucket:
        getBucketName(),

      Key: key,

      Body: file.buffer,

      ContentType: file.mimetype,

      CacheControl:
        "public, max-age=31536000, immutable",
    })
  );

  const baseUrl = getPublicBaseUrl();

  return {
    url: `${baseUrl}/${key}`,
    key,
  };
};

export const copyStoredFile = async ({
  source,
  folder,
}) => {
  if (!source?.key || !source?.url) {
    throw ApiError(400, "Source file is required");
  }

  const extension = getFileExtension(source.key);
  const uniqueName = `${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const normalizedFolder = folder
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  const key = `${normalizedFolder}/${uniqueName}`;

  if (!hasS3Config()) {
    const sourcePath = path.resolve(process.cwd(), "public", source.key);
    const targetDirectory = path.resolve(process.cwd(), "public", normalizedFolder);
    const targetPath = path.join(targetDirectory, uniqueName);

    await fs.mkdir(targetDirectory, { recursive: true });
    await fs.copyFile(sourcePath, targetPath);

    return {
      url: `/${key}`,
      key,
    };
  }

  const bucketName = getBucketName();
  await createS3Client().send(
    new CopyObjectCommand({
      Bucket: bucketName,
      CopySource: `${bucketName}/${encodeURIComponent(source.key).replace(/%2F/g, "/")}`,
      Key: key,
      CacheControl: "public, max-age=31536000, immutable",
    })
  );

  return {
    url: `${getPublicBaseUrl()}/${key}`,
    key,
  };
};

export const buildStoragePublicUrl = (key) => {
  if (!key) {
    throw ApiError(400, "Storage key is required");
  }

  return `${getPublicBaseUrl()}/${String(key).replace(/^\/+/, "")}`;
};

export const getStorageKeyFromPublicUrl = (url) => {
  if (typeof url !== "string" || !url) return null;
  const baseUrl = getPublicBaseUrl();
  if (!url.startsWith(`${baseUrl}/`)) return null;

  try {
    return decodeURIComponent(new URL(url).pathname.slice(new URL(baseUrl).pathname.replace(/\/$/, "").length + 1));
  } catch {
    return null;
  }
};

export const readStorageObject = async (key) => {
  requireS3Config();
  const response = await createS3Client().send(new GetObjectCommand({
    Bucket: getBucketName(),
    Key: key,
  }));

  if (!response.Body) {
    throw ApiError(404, "Stored image was not found");
  }

  return Buffer.from(await response.Body.transformToByteArray());
};

export const writeStorageWebp = async ({ key, body }) => {
  requireS3Config();
  await createS3Client().send(new PutObjectCommand({
    Bucket: getBucketName(),
    Key: key,
    Body: body,
    ContentType: "image/webp",
    CacheControl: "public, max-age=31536000, immutable",
  }));

  return { key, url: buildStoragePublicUrl(key) };
};

export const createMultipartUpload = async ({
  key,
  contentType,
  cacheControl = "public, max-age=31536000, immutable",
}) => {
  requireS3Config();

  const response = await createS3Client().send(
    new CreateMultipartUploadCommand({
      Bucket: getBucketName(),
      Key: key,
      ContentType: contentType,
      CacheControl: cacheControl,
    })
  );

  return {
    uploadId: response.UploadId,
    key,
    url: buildStoragePublicUrl(key),
  };
};

export const getMultipartPartUploadUrl = async ({
  key,
  uploadId,
  partNumber,
  expiresIn = 900,
}) => {
  requireS3Config();

  const command = new UploadPartCommand({
    Bucket: getBucketName(),
    Key: key,
    UploadId: uploadId,
    PartNumber: partNumber,
  });

  return getSignedUrl(createS3Client(), command, { expiresIn });
};

export const getDirectPutUploadUrl = async ({
  key,
  contentType,
  expiresIn = 900,
}) => {
  requireS3Config();

  const command = new PutObjectCommand({
    Bucket: getBucketName(),
    Key: key,
    ContentType: contentType,
    CacheControl: "public, max-age=31536000, immutable",
  });

  return getSignedUrl(createS3Client(), command, { expiresIn });
};

export const completeMultipartUpload = async ({
  key,
  uploadId,
  parts,
}) => {
  requireS3Config();

  await createS3Client().send(
    new CompleteMultipartUploadCommand({
      Bucket: getBucketName(),
      Key: key,
      UploadId: uploadId,
      MultipartUpload: {
        Parts: parts.map((part) => ({
          ETag: part.eTag,
          PartNumber: part.partNumber,
        })),
      },
    })
  );

  return {
    key,
    url: buildStoragePublicUrl(key),
  };
};

export const abortMultipartUpload = async ({
  key,
  uploadId,
}) => {
  requireS3Config();

  await createS3Client().send(
    new AbortMultipartUploadCommand({
      Bucket: getBucketName(),
      Key: key,
      UploadId: uploadId,
    })
  );
};

export const deleteFile = async (key) => {
  if (!key) {
    return;
  }

  if (!hasS3Config()) {
    const targetPath = path.resolve(
      process.cwd(),
      "public",
      key
    );

    try {
      await fs.unlink(targetPath);
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
    }

    return;
  }

  const s3Client = createS3Client();

  await s3Client.send(
    new DeleteObjectCommand({
      Bucket:
        getBucketName(),

      Key: key,
    })
  );
};

export const replaceFile = async ({
  file,
  folder,
  oldKey,
}) => {
  const newFile = await uploadFile({
    file,
    folder,
  });

  if (oldKey) {
    try {
      await deleteFile(oldKey);
    } catch (error) {
      console.error(
        "[storage.service.js: replaceFile old-file cleanup]",
        error
      );
    }
  }

  return newFile;
};
