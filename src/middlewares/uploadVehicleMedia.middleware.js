import multer from "multer";
import ApiError from "../utils/ApiError.js";

const allowedImageTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const allowedVideoTypes = ["video/mp4", "video/quicktime", "video/webm"];
const allowedBrochureTypes = ["application/pdf"];

const storage = multer.memoryStorage();
const fileFilter = (req, file, callback) => {
  if (file.fieldname === "video") {
    if (!allowedVideoTypes.includes(file.mimetype)) {
      callback(ApiError(400, "Only MP4, MOV or WEBM videos are allowed"));
      return;
    }
  } else if (file.fieldname === "brochure") {
    if (!allowedBrochureTypes.includes(file.mimetype)) {
      callback(ApiError(400, "Brochure must be a PDF file"));
      return;
    }
  } else {
    if (!allowedImageTypes.includes(file.mimetype)) {
      callback(ApiError(400, "Only JPG, JPEG, PNG and WEBP images are allowed"));
      return;
    }
  }

  callback(null, true);
};

const uploadVehicleMedia = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB — accommodates the video field
  },
});

export default uploadVehicleMedia;