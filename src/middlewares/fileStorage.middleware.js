import {
  uploadFile,
  deleteFile,
} from "../utils/storage.service.js";
import ApiError from "../utils/ApiError.js";

const BROCHURE_MAX_SIZE_BYTES = 20 * 1024 * 1024;

/**
 * Uploads the file received from Multer to permanent storage.
 *
 * Multer must run before this middleware so that req.file is available.
 *
 * Uploaded file information will be available as:
 * req.uploadedFile
 */
export const uploadSingleFile =
  ({ folder }) =>
  async (req, res, next) => {
    try {
      if (!folder) {
        throw new Error(
          "Storage folder is required in uploadSingleFile middleware",
        );
      }

      if (!req.file) {
        req.uploadedFile = null;
        return next();
      }

      const uploadedFile = await uploadFile({
        file: req.file,
        folder,
      });

      req.uploadedFile = uploadedFile;

      return next();
    } catch (error) {
      return next(error);
    }
  };

export const uploadNamedFiles =
  ({ folder, fieldNames = [] }) =>
  async (req, res, next) => {
    try {
      if (!folder) {
        throw new Error(
          "Storage folder is required in uploadNamedFiles middleware",
        );
      }

      req.uploadedFiles = {};

      await Promise.all(
        fieldNames.map(async (fieldName) => {
          const file = req.files?.[fieldName]?.[0];

          if (!file) {
            req.uploadedFiles[fieldName] = null;
            return;
          }

          req.uploadedFiles[fieldName] = await uploadFile({
            file,
            folder,
          });
        }),
      );

      return next();
    } catch (error) {
      return next(error);
    }
  };

/**
 * Deletes a newly uploaded file when any middleware,
 * controller or service after uploadSingleFile fails.
 *
 * This must be registered after all routes.
 */
export const cleanupUploadedFileOnError = async (
  error,
  req,
  res,
  next,
) => {
  if (req.uploadedFile?.key) {
    try {
      await deleteFile(req.uploadedFile.key);
    } catch (cleanupError) {
      console.error(
        "[cleanupUploadedFileOnError]",
        cleanupError,
      );
    }
  }

  if (req.uploadedFiles) {
    const uploadedFiles = Object.values(req.uploadedFiles).filter(Boolean);

    await Promise.all(
      uploadedFiles.map((file) =>
        file?.key
          ? deleteFile(file.key).catch((cleanupError) => {
              console.error(
                "[cleanupUploadedFileOnError]",
                cleanupError,
              );
            })
          : Promise.resolve(),
      ),
    );
  }

  return next(error);
};

/**
 * Uploads multiple files received from Multer's .fields() config
 * to permanent storage. Used for Step 7 (featuredImage + images[] + video).
 *
 * Multer must run before this middleware so req.files is available.
 *
 * Uploaded file info will be available as:
 * req.uploadedFeaturedImage, req.uploadedImages (array), req.uploadedVideo
 */
export const uploadMultipleFiles =
  ({ folder }) =>
  async (req, res, next) => {
    try {
      if (!folder) {
        throw new Error("Storage folder is required in uploadMultipleFiles middleware");
      }

      const files = req.files || {};

      if (files.featuredImage?.[0]) {
        req.uploadedFeaturedImage = await uploadFile({
          file: files.featuredImage[0],
          folder,
        });
      }

      if (files.images?.length) {
        req.uploadedImages = await Promise.all(
          files.images.map((file) => uploadFile({ file, folder }))
        );
      }

      if (files.secondaryImages?.length) {
        req.uploadedSecondaryImages = await Promise.all(
          files.secondaryImages.map((file) => uploadFile({ file, folder }))
        );
      }

      if (files.video?.[0]) {
        req.uploadedVideo = await uploadFile({
          file: files.video[0],
          folder: `${folder}/videos`,
        });
      }

      if (files.brochure?.[0]) {
        if (files.brochure[0].size > BROCHURE_MAX_SIZE_BYTES) {
          throw ApiError(400, "Brochure must be 20MB or smaller");
        }

        req.uploadedBrochure = await uploadFile({
          file: files.brochure[0],
          folder: `${folder}/brochures`,
        });
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };

/**
 * Cleanup for uploadMultipleFiles — deletes any of the newly
 * uploaded files (featuredImage/images/video) if something
 * downstream fails. Must be registered after all routes.
 */
export const cleanupMultipleUploadsOnError = async (error, req, res, next) => {
  const keysToDelete = [];

  if (req.uploadedFeaturedImage?.key) {
    keysToDelete.push(req.uploadedFeaturedImage.key);
  }
  if (req.uploadedImages?.length) {
    keysToDelete.push(...req.uploadedImages.map((image) => image.key).filter(Boolean));
  }

  if (req.uploadedSecondaryImages?.length) {
    keysToDelete.push(...req.uploadedSecondaryImages.map((image) => image.key).filter(Boolean));
  }

  if (req.uploadedVideo?.key) {
    keysToDelete.push(req.uploadedVideo.key);
  }

  if (req.uploadedBrochure?.key) {
    keysToDelete.push(req.uploadedBrochure.key);
  }

  await Promise.all(
    keysToDelete.map((key) =>
      deleteFile(key).catch((cleanupError) => {
        console.error("[cleanupMultipleUploadsOnError]", cleanupError);
      })
    )
  );

  return next(error);
};
