import { Router } from "express";
import multer from "multer";

import ApiError from "../../utils/ApiError.js";
import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";
import * as controller from "./blog.controller.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("coverImage");

const uploadCover = (req, res, next) =>
  upload(req, res, (error) => {
    if (!error) return next();
    next(new ApiError(400, error.code === "LIMIT_FILE_SIZE" ? "Cover image must be 5 MB or smaller." : "Cover image upload failed."));
  });

const router = Router();
router.use(authenticateAdmin);

router.get("/", controller.listAdminBlogs);
router.post("/", uploadCover, controller.createBlog);
router.get("/:id", controller.getAdminBlog);
router.put("/:id", uploadCover, controller.updateBlog);
router.patch("/:id/status", controller.setBlogStatus);
router.delete("/:id", controller.deleteBlog);

export default router;