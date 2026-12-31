import express from "express";
import { getSitemapUrls } from "./sitemap.controller.js";

const router = express.Router();

router.get("/urls", getSitemapUrls);

export default router;
