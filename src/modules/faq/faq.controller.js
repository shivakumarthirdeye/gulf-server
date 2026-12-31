import mongoose from "mongoose";
import Faq, { FAQ_SECTIONS } from "./faq.model.js";

import { resolveLanguage, translateDocuments } from "../translation/translation.service.js";

const MAX_BULK_ITEMS = 50;

const pickBody = (body = {}) => ({
  section: body.section,
  question: body.question,
  answer: body.answer,
  order: Number(body.order) || 0,
  status: body.status === "draft" ? "draft" : "published",
});

const validate = (data) => {
  if (!FAQ_SECTIONS.includes(data.section)) return "Invalid FAQ section.";
  if (typeof data.question !== "string" || !data.question.trim()) return "Question is required.";
  if (typeof data.answer !== "string" || !data.answer.trim()) return "Answer is required.";
  return null;
};

const validId = (id) => mongoose.Types.ObjectId.isValid(id);

/* ======================= ADMIN ======================= */

export const listFaqs = async (req, res) => {
  try {
    const filter = {};

    if (req.query.section) {
      if (!FAQ_SECTIONS.includes(req.query.section)) {
        return res.status(400).json({ message: "Invalid FAQ section." });
      }
      filter.section = req.query.section;
    }

    const items = await Faq.find(filter).sort({ order: 1, createdAt: 1, _id: 1 });
    return res.json({ items });
  } catch (err) {
    console.error("[faq.controller:listFaqs]", err);
    return res.status(500).json({ message: "Could not load FAQs." });
  }
};

export const createFaq = async (req, res) => {
  try {
    const data = pickBody(req.body);
    const error = validate(data);
    if (error) return res.status(400).json({ message: error });

    const faq = await Faq.create(data);
    return res.status(201).json({ data: faq });
  } catch (err) {
    console.error("[faq.controller:createFaq]", err);
    return res.status(500).json({ message: "Could not save the FAQ." });
  }
};

export const createFaqsBulk = async (req, res) => {
  try {
    const { section, status, items } = req.body || {};

    if (!FAQ_SECTIONS.includes(section)) {
      return res.status(400).json({ message: "Invalid FAQ section." });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: "Add at least one FAQ." });
    }
    if (items.length > MAX_BULK_ITEMS) {
      return res.status(400).json({
        message: `You can add up to ${MAX_BULK_ITEMS} FAQs at a time.`,
      });
    }

    const cleaned = items.map((item) => ({
      question: String(item?.question || "").trim(),
      answer: String(item?.answer || "").trim(),
    }));

    if (cleaned.some((item) => !item.question || !item.answer)) {
      return res
        .status(400)
        .json({ message: "Every FAQ needs a question and an answer." });
    }

    // New FAQs go after the existing ones in this section.
    const last = await Faq.findOne({ section })
      .sort({ order: -1 })
      .select("order");
    const startOrder = (last?.order ?? -1) + 1;

    const docs = await Faq.insertMany(
      cleaned.map((item, index) => ({
        section,
        question: item.question,
        answer: item.answer,
        order: startOrder + index,
        status: status === "draft" ? "draft" : "published",
      }))
    );

    return res.status(201).json({ data: docs });
  } catch (err) {
    console.error("[faq.controller:createFaqsBulk]", err);
    return res.status(500).json({ message: "Could not save the FAQs." });
  }
};

export const updateFaq = async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ message: "Invalid FAQ id." });
    }

    const data = pickBody(req.body);
    const error = validate(data);
    if (error) return res.status(400).json({ message: error });

    const faq = await Faq.findByIdAndUpdate(req.params.id, data, {
      new: true,
      runValidators: true,
    });
    if (!faq) return res.status(404).json({ message: "FAQ not found." });

    return res.json({ data: faq });
  } catch (err) {
    console.error("[faq.controller:updateFaq]", err);
    return res.status(500).json({ message: "Could not update the FAQ." });
  }
};

export const setFaqStatus = async (req, res) => {
  try {
    const { status } = req.body || {};

    if (!validId(req.params.id) || !["published", "draft"].includes(status)) {
      return res.status(400).json({ message: "Invalid request." });
    }

    const faq = await Faq.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!faq) return res.status(404).json({ message: "FAQ not found." });

    return res.json({ data: faq });
  } catch (err) {
    console.error("[faq.controller:setFaqStatus]", err);
    return res
      .status(500)
      .json({ message: "Could not change the FAQ status." });
  }
};

export const deleteFaq = async (req, res) => {
  try {
    if (!validId(req.params.id)) {
      return res.status(400).json({ message: "Invalid FAQ id." });
    }

    const faq = await Faq.findByIdAndDelete(req.params.id);
    if (!faq) return res.status(404).json({ message: "FAQ not found." });

    return res.json({ message: "FAQ deleted." });
  } catch (err) {
    console.error("[faq.controller:deleteFaq]", err);
    return res.status(500).json({ message: "Could not delete the FAQ." });
  }
};

/* ================= PUBLIC (user website) ================= */

export const listPublicFaqs = async (req, res) => {
  try {
    const { section } = req.query;

    if (!FAQ_SECTIONS.includes(section)) {
      return res.status(400).json({ message: "Invalid FAQ section." });
    }

    const language = resolveLanguage(req);
    const items = await Faq.find({ section, status: "published" })
      .sort({ order: 1, createdAt: 1, _id: 1 })
      .select(language === "ar" ? "question answer order translations.ar" : "question answer order")
      .lean();

    await translateDocuments({ documents: items, model: Faq, language, paths: ["question", "answer"] });
    return res.json({
      items: items.map(({ _id, question, answer, order }) => ({ id: String(_id), question, answer, order })),
    });
  } catch (err) {
    console.error("[faq.controller:listPublicFaqs]", err);
    return res.status(500).json({ message: "Could not load FAQs." });
  }
};