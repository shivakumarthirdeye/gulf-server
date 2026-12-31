import { Router } from "express";

import * as controller from "./blog.controller.js";

const router = Router();

router.get("/", controller.listPublicBlogs);
router.get("/:slug", controller.getPublicBlog);

export default router;