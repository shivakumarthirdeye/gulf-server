import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import Seo from "../src/modules/seo/seo.model.js";
import { getByPageType, updateByPageType, getAll } from "../src/modules/seo/seo.service.js";
import { seoCountryQuerySchema, updateSeoBodySchema } from "../src/modules/seo/seo.validation.js";
import publicRoutes from "../src/modules/seo/seo.public.routes.js";
import adminRoutes from "../src/modules/seo/seo.routes.js";
import Admin from "../src/modules/admin/admin.model.js";
import jwt from "jsonwebtoken";

const countries = ["AE", "SA", "BH", "KW", "OM", "QA"];
const fields = ["metaTitle", "metaDescription", "keywords", "schemaType"];
const base = () => ({ pageType: "homepage", metaTitle: "Global title", metaDescription: "Global description", keywords: "global", schemaType: "WebSite", countrySettings: {} });
const values = (scope) => Object.fromEntries(fields.map((field) => [field, `${scope} ${field}`]));

function mockStore(t, initial = base()) {
  const state = structuredClone(initial);
  const writes = [];
  t.mock.method(Seo, "findOne", async () => new Seo(state));
  t.mock.method(Seo, "find", async () => [new Seo(state)]);
  t.mock.method(Seo, "findOneAndUpdate", async (filter, update, options) => {
    assert.deepEqual(filter, { pageType: "homepage" });
    assert.equal(options.runValidators, true);
    writes.push(update);
    for (const [path, value] of Object.entries(update.$set)) {
      const parts = path.split(".");
      const last = parts.pop();
      let parent = state;
      for (const part of parts) parent = parent[part] ||= {};
      parent[last] = value;
    }
    return new Seo(state);
  });
  return { state, writes };
}

test("all country writes are isolated, preserve legacy global fields and use the existing unique index", async (t) => {
  const { state, writes } = mockStore(t);
  for (const country of countries) {
    const setting = await updateByPageType("homepage", values(country), country.toLowerCase());
    assert.equal(setting.countryIso, country);
    assert.equal(setting.metaTitle, `${country} metaTitle`);
    assert.deepEqual(Object.keys(writes.at(-1).$set), fields.map((field) => `countrySettings.${country}.${field}`));
  }
  assert.equal(state.metaTitle, "Global title");
  for (const country of countries) {
    const setting = await getByPageType("homepage", "en", country);
    for (const field of fields) assert.equal(setting[field], `${country} ${field}`);
    assert.equal(setting.countrySettings, undefined);
  }
  await updateByPageType("homepage", { metaTitle: "New global title" });
  assert.equal(state.metaTitle, "New global title");
  for (const country of countries) assert.equal(state.countrySettings[country].metaTitle, `${country} metaTitle`);
  assert.ok(Seo.schema.indexes().some(([keys, options]) => keys.pageType === 1 && options.unique));
});

test("blank country fields inherit individually while the admin sees only raw overrides", async (t) => {
  const { state } = mockStore(t);
  state.countrySettings.SA = { metaTitle: "Saudi title", metaDescription: "", keywords: "  ", schemaType: "Product" };
  const publicSetting = await getByPageType("homepage", "en", "SA");
  assert.deepEqual(fields.map((field) => publicSetting[field]), ["Saudi title", "Global description", "global", "Product"]);
  const raw = await getByPageType("homepage", "en", "SA", { inherit: false });
  assert.equal(raw.metaDescription, "");
  assert.equal(raw.keywords, "  ");
  const absent = await getByPageType("homepage", "en", "AE", { inherit: false });
  assert.equal(absent.hasCountrySettings, false);
  for (const field of fields) assert.equal(absent[field], "");
  assert.equal((await getAll("SA"))[0].metaTitle, "Saudi title");
  assert.equal((await getAll())[0].metaTitle, "Global title");
  await updateByPageType("homepage", { metaTitle: "" }, "SA");
  assert.equal((await getByPageType("homepage", "en", "SA")).metaTitle, "Global title");
});

test("invalid countries fail instead of writing global data, and payload identity cannot be injected", async (t) => {
  const { writes } = mockStore(t);
  for (const country of ["XX", "ALL", "UAE", "$set", "AE.metaTitle"]) {
    assert.ok(seoCountryQuerySchema.validate({ countryIso: country }).error);
    await assert.rejects(updateByPageType("homepage", values("bad"), country), /Unsupported SEO country/);
  }
  assert.equal(writes.length, 0);
  assert.equal(seoCountryQuerySchema.validate({ countryIso: "sa" }).value.countryIso, "SA");
  const body = updateSeoBodySchema.validate({ metaTitle: "Safe", countrySettings: { BH: values("bad") }, pageType: "footer", countryIso: "BH" }, { stripUnknown: true });
  assert.deepEqual(body.value, { metaTitle: "Safe" });
  await updateByPageType("homepage", body.value, "SA");
  assert.deepEqual(writes[0].$set, { "countrySettings.SA.metaTitle": "Safe" });
});

test("missing SEO is read-only and concurrent first saves retry without replacing another country", async (t) => {
  t.mock.method(Seo, "findOne", async () => null);
  const create = t.mock.method(Seo, "create", () => { throw new Error("Read attempted a write"); });
  const setting = await getByPageType("homepage", "en", "SA");
  assert.equal(setting.metaTitle, "");
  assert.equal(create.mock.callCount(), 0);
  const optionsSeen = [];
  t.mock.method(Seo, "findOneAndUpdate", async (filter, update, options) => {
    optionsSeen.push(options.upsert);
    if (options.upsert) throw Object.assign(new Error("Concurrent upsert"), { code: 11000, keyPattern: { pageType: 1 } });
    assert.deepEqual(update.$set, { "countrySettings.SA.metaTitle": "Saudi" });
    return new Seo({ ...base(), countrySettings: { SA: { metaTitle: "Saudi" }, AE: { metaTitle: "UAE" } } });
  });
  assert.equal((await updateByPageType("homepage", { metaTitle: "Saudi" }, "SA")).metaTitle, "Saudi");
  assert.deepEqual(optionsSeen, [true, false]);
});

test("Arabic translations and their cached sources stay isolated by country", async (t) => {
  const data = base();
  data.countrySettings = { SA: { metaTitle: "Saudi title" }, AE: { metaTitle: "Emirates title" } };
  data.translations = { ar: {
    metaDescription: { source: "Global description", value: "وصف عام" },
    keywords: { source: "global", value: "عام" },
    countrySettings: {
      SA: { metaTitle: { source: "Saudi title", value: "عنوان السعودية" } },
      AE: { metaTitle: { source: "Emirates title", value: "عنوان الإمارات" } },
    },
  } };
  const { state } = mockStore(t, data);
  assert.equal((await getByPageType("homepage", "ar", "SA")).metaTitle, "عنوان السعودية");
  assert.equal((await getByPageType("homepage", "ar", "AE")).metaTitle, "عنوان الإمارات");
  assert.equal((await getByPageType("homepage", "ar", "SA")).schemaType, "WebSite");
  assert.equal(state.countrySettings.SA.metaTitle, "Saudi title");
  assert.equal((await getByPageType("homepage", "en", "SA", { inherit: false })).metaTitle, "Saudi title");
  const previousKey = process.env.GOOGLE_TRANSLATE_API_KEY;
  process.env.GOOGLE_TRANSLATE_API_KEY = "seo-country-test-key";
  t.after(() => {
    if (previousKey === undefined) delete process.env.GOOGLE_TRANSLATE_API_KEY;
    else process.env.GOOGLE_TRANSLATE_API_KEY = previousKey;
  });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.match(url, /translation\.googleapis\.com/);
    assert.deepEqual(JSON.parse(options.body).q, ["New Saudi title"]);
    return Response.json({ data: { translations: [{ translatedText: "عنوان جديد" }] } });
  });
  const cached = t.mock.method(Seo, "updateOne", async (filter, update) => {
    assert.deepEqual(Object.keys(update.$set), ["translations.ar.countrySettings.SA.metaTitle"]);
  });
  state.countrySettings.SA.metaTitle = "New Saudi title";
  assert.equal((await getByPageType("homepage", "ar", "SA")).metaTitle, "عنوان جديد");
  assert.equal(cached.mock.callCount(), 1);
  assert.equal((await getByPageType("homepage", "ar", "AE")).metaTitle, "عنوان الإمارات");
});

test("public routes resolve country queries, reject bad scopes, and admin writes retain authentication", async (t) => {
  const data = base();
  data.countrySettings.SA = { metaTitle: "Saudi title" };
  data.countrySettings.AE = { metaTitle: "Emirates title" };
  const { state } = mockStore(t, data);
  const previousSecret = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = "seo-country-auth-test-only";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = previousSecret;
  });
  t.mock.method(Admin, "findById", () => ({ select: async () => ({ _id: "507f1f77bcf86cd799439011", role: "SUPER_ADMIN", isActive: true }) }));
  const token = jwt.sign({ accountType: "ADMIN", adminId: "507f1f77bcf86cd799439011" }, process.env.JWT_ACCESS_SECRET);
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const app = express();
  app.use(express.json());
  app.use("/seo", publicRoutes);
  app.use("/admin/seo", adminRoutes);
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const response = await fetch(`${origin}/seo/homepage?countryIso=sa`);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.metaTitle, "Saudi title");
  assert.equal((await fetch(`${origin}/seo/homepage?countryIso=XX`)).status, 400);
  assert.equal((await fetch(`${origin}/seo/not-a-page?countryIso=SA`)).status, 400);
  assert.equal((await fetch(`${origin}/admin/seo/homepage?countryIso=SA`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ metaTitle: "Unauthorized" }) })).status, 401);
  const raw = await fetch(`${origin}/admin/seo/homepage?countryIso=SA`, { headers: { ...headers, "Accept-Language": "ar" } });
  assert.equal(raw.status, 200);
  const rawSetting = (await raw.json()).data;
  assert.equal(rawSetting.metaTitle, "Saudi title");
  assert.equal(rawSetting.metaDescription, "");
  const saved = await fetch(`${origin}/admin/seo/homepage?countryIso=SA`, { method: "PUT", headers, body: JSON.stringify({
    metaTitle: "New Saudi title", keywords: "Saudi keywords", countryIso: "AE", countrySettings: { AE: values("Injected") },
  }) });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).data.metaTitle, "New Saudi title");
  assert.equal(state.countrySettings.AE.metaTitle, "Emirates title");
  assert.equal(state.metaTitle, "Global title");
  const reloaded = await fetch(`${origin}/seo/homepage?countryIso=SA`);
  assert.equal((await reloaded.json()).data.metaTitle, "New Saudi title");
  assert.equal((await fetch(`${origin}/admin/seo/homepage?countryIso=XX`, { method: "PUT", headers, body: '{}' })).status, 400);
});
