import { Router } from "express";

// Use the same admin auth import that blog.routes.js uses.
import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";

import {
  createFaq,
  createFaqsBulk,
  deleteFaq,
  listFaqs,
  setFaqStatus,
  updateFaq,
} from "./faq.controller.js";

const router = Router();

router.use(authenticateAdmin);

router.get("/", listFaqs);
router.post("/", createFaq);
router.post("/bulk", createFaqsBulk);
router.put("/:id", updateFaq);
router.patch("/:id/status", setFaqStatus);
router.delete("/:id", deleteFaq);

export default router;