import assert from "node:assert/strict";
import test from "node:test";
import Blog from "../src/modules/blog/blog.model.js";
import { getPublicBlogBySlug } from "../src/modules/blog/blog.service.js";
import Faq from "../src/modules/faq/faq.model.js";
import { listPublicFaqs } from "../src/modules/faq/faq.controller.js";

const mockTranslationKey = (t) => {
  const previous = process.env.GOOGLE_TRANSLATE_API_KEY;
  process.env.GOOGLE_TRANSLATE_API_KEY = "test-key";
  t.after(() => {
    if (previous === undefined) delete process.env.GOOGLE_TRANSLATE_API_KEY;
    else process.env.GOOGLE_TRANSLATE_API_KEY = previous;
  });
};

const collectCache = (t, model, row) => t.mock.method(model, "updateOne", async (filter, update, options) => {
  assert.deepEqual(filter, { _id: row._id });
  assert.equal(options.timestamps, false);
  for (const [path, entry] of Object.entries(update.$set)) {
    const [, language, field] = path.split(".");
    (row.translations[language] ??= {})[field] = entry;
  }
});

test("Arabic blog preserves HTML, retries failure, shares concurrent calls and caches only successful fields", async (t) => {
  mockTranslationKey(t);
  const article = {
    _id: "507f1f77bcf86cd799439011", slug: "regional-guide", status: "published", countryCode: "ae",
    coverImage: "https://example.com/cover.jpg", title: "Regional guide", summary: "Market overview",
    content: `<p>${"Buying advice ".repeat(500)}<a href="https://example.com/source">Source guide</a></p>`,
    publishedAt: new Date("2026-10-10T00:00:00Z"), updatedAt: new Date("2026-10-11T00:00:00Z"), translations: {},
  };
  t.mock.method(Blog, "findOne", (match) => {
    assert.equal(match.countryCode, "ae");
    assert.equal(match.status, "published");
    return { sort() { return this; }, async lean() { return structuredClone(article); } };
  });
  const write = collectCache(t, Blog, article);
  let failHtml = true;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (_url, { body }) => {
    const request = JSON.parse(body);
    requests.push(request);
    if (request.format === "html" && failHtml) return new Response(null, { status: 503 });
    return Response.json({ data: { translations: request.q.map(() => ({ translatedText: "ترجمة" })) } });
  });

  const fetchArticle = (lang) => getPublicBlogBySlug(article.slug, { lang, country: "ae" });
  assert.equal((await fetchArticle("en")).content, article.content);
  assert.equal(requests.length, 0);

  const first = await fetchArticle("ar");
  assert.ok(first.content.includes("Buying advice"));
  assert.equal(first.robots, "noindex,follow");
  assert.equal(article.translations.ar.content, undefined);
  assert.equal(write.mock.callCount(), 1);

  failHtml = false;
  const [second, concurrent] = await Promise.all([fetchArticle("ar"), fetchArticle("ar")]);
  assert.deepEqual(second, concurrent);
  assert.equal(requests.length, 3);
  assert.equal(second.robots, "index,follow");
  assert.match(second.content, /^<p>ترجمة ترجمة <a href="https:\/\/example\.com\/source"/);
  assert.match(second.content, />ترجمة<\/a><\/p>$/);
  assert.ok(requests[2].q.every((text) => text.length <= 5000 && !text.includes("<a")));
  assert.equal(second.structuredData.inLanguage, "ar");

  await fetchArticle("ar");
  assert.equal(requests.length, 3);
  article.summary = "An edited market overview";
  await fetchArticle("ar");
  assert.deepEqual(requests[3].q, [article.summary]);
});

test("support FAQ endpoint serves published localized content without leaking its cache", async (t) => {
  mockTranslationKey(t);
  const item = {
    _id: "507f1f77bcf86cd799439012", question: "Where can I get help?",
    answer: "Contact the GulfInCart support team.", order: 1, translations: {},
  };
  t.mock.method(Faq, "find", (filter) => {
    assert.deepEqual(filter, { section: "support", status: "published" });
    return { sort() { return this; }, select() { return this; }, async lean() { return [structuredClone(item)]; } };
  });
  collectCache(t, Faq, item);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ data: { translations: [
    { translatedText: "أين يمكنني الحصول على المساعدة؟" },
    { translatedText: "تواصل مع فريق الدعم." },
  ] } }));

  const response = { json: (body) => body };
  const req = { query: { section: "support", lang: "ar" } };
  const first = await listPublicFaqs(req, response);
  assert.deepEqual(first.items[0], {
    id: item._id, question: "أين يمكنني الحصول على المساعدة؟", answer: "تواصل مع فريق الدعم.", order: 1,
  });
  assert.deepEqual(await listPublicFaqs(req, response), first);
  assert.equal(fetch.mock.callCount(), 1);
});
