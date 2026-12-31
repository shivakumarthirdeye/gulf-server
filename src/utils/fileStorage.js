import crypto from "crypto";
import path from "path";

import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

import ApiError from "../utils/ApiError.js";

let s3ClientInstance = null;

const getS3Client = () => {
  if (!s3ClientInstance) {
    s3ClientInstance = new S3Client({
      region: process.env.AWS_REGION,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      },
    });
  }

  return s3ClientInstance;
};

const getBucketName = () => {
  const bucketName = process.env.S3_BUCKET_NAME;

  if (!bucketName) {
    throw new ApiError(500, "S3_BUCKET_NAME is not configured");
  }

  return bucketName;
};

const getFileExtension = (fileName = "") => {
  const extension = path.extname(fileName).replace(".", "").toLowerCase();
  return extension || "jpg";
};

const normalizeFolder = (folder = "") => {
  return String(folder)
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .replace(/\.\./g, "");
};

const normalizeFileKey = (key = "") => {
  return String(key)
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\.\./g, "");
};

const getPublicUrl = (key) => {
  return `https://${getBucketName()}.s3.${process.env.AWS_REGION}.amazonaws.com/${key}`;
};

export const uploadFile = async ({ file, folder }) => {
  if (!file?.buffer) {
    throw new ApiError(400, "Valid image file is required");
  }

  const normalizedFolder = normalizeFolder(folder);

  if (!normalizedFolder) {
    throw new ApiError(400, "Valid upload folder is required");
  }

  const extension = getFileExtension(file.originalname);
  const uniqueName = `${Date.now()}-${crypto.randomUUID()}.${extension}`;
  const key = `${normalizedFolder}/${uniqueName}`;

  try {
    await getS3Client().send(
      new PutObjectCommand({
        Bucket: getBucketName(),
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
      })
    );
  } catch (error) {
    console.error("[fileStorage.js: uploadFile]", error);
    throw new ApiError(500, "Failed to upload file to storage");
  }

  return {
    url: getPublicUrl(key),
    key,
  };
};

export const deleteFile = async (key) => {
  if (!key) {
    return;
  }

  const normalizedKey = normalizeFileKey(key);

  if (!normalizedKey) {
    return;
  }

  try {
    await getS3Client().send(
      new DeleteObjectCommand({
        Bucket: getBucketName(),
        Key: normalizedKey,
      })
    );
  } catch (error) {
    console.error("[fileStorage.js: deleteFile]", error);
  }
};

export const replaceFile = async ({ file, folder, oldKey }) => {
  const newFile = await uploadFile({ file, folder });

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