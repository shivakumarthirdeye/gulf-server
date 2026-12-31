import { Router } from "express";
import { listPublicFaqs } from "./faq.controller.js";

const router = Router();

// GET /faqs?section=home  or  /faqs?section=become-dealer
router.get("/", listPublicFaqs);

export default router;