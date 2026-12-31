import multer from "multer";
import ApiError from "../utils/ApiError.js";


const allowedMimeTypes = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/svg+xml",
  "application/pdf",
];


const storage = multer.memoryStorage();



const fileFilter = (req, file, callback) => {

  if (!allowedMimeTypes.includes(file.mimetype)) {

    return callback(
      new ApiError(
        400,
        "Only JPG, JPEG, PNG, WEBP, SVG and PDF files are allowed"
      )
    );

  }


  callback(null, true);

};



const upload = multer({

  storage,

  fileFilter,

  limits:{
    fileSize:
      5 * 1024 * 1024,
  },

});



export default upload;
