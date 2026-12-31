import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { buildPlan, validateData, dataPath } from "../src/scripts/seedMissingCatalogData.js";

const data = JSON.parse(await fs.readFile(dataPath, "utf8"));
const empty = () => ({ categories: [], brands: [], models: [], variants: [] });
let sequence = 0;
const makeId = () => `test-${++sequence}`;
const materialize = (plan) => {
  const snapshot = empty();
  for (const operation of plan.operations) snapshot[operation.type].push(structuredClone(operation.document));
  return snapshot;
};

test("reviewed workbook totals and requested exceptions", () => {
  const totals = validateData(data);
  assert.equal(totals.reduce((sum, row) => sum + row.models, 0), 1541);
  assert.equal(totals.reduce((sum, row) => sum + row.variants, 0), 2334);
  const records = data.categories.flatMap((category) => category.records.map((record) => ({ ...record, category: category.name })));
  const wr = records.filter((record) => record.model === "WR450F");
  assert.equal(wr.length, 1);
  assert.equal(wr[0].category, "Motorcycles");
  assert.equal(wr[0].variant, null);
  assert.ok(records.some((record) => record.brand === "Riddara"));
  assert.ok(!records.some((record) => record.brand.includes("Radar")));
});

test("empty catalog creates hierarchy, repeat run adds nothing", () => {
  const plan = buildPlan(data, empty(), makeId);
  assert.deepEqual(plan.conflicts, []);
  const snapshot = materialize(plan);
  assert.equal(snapshot.categories.length, 6);
  assert.equal(snapshot.brands.length, 209);
  assert.equal(snapshot.models.length, 1541);
  assert.equal(snapshot.variants.length, 2334);
  for (const variant of snapshot.variants) {
    const model = snapshot.models.find((item) => item._id === variant.catalogModel);
    assert.equal(model.brand, variant.brand);
    assert.equal(model.category, variant.category);
  }
  const rerun = buildPlan(data, snapshot, makeId);
  assert.deepEqual(rerun.conflicts, []);
  assert.equal(rerun.operations.length, 0);
});

test("reuses aliases and normalized names without changing existing data", () => {
  const snapshot = materialize(buildPlan(data, empty(), makeId));
  snapshot.categories.find((item) => item.name === "Motorcycles").name = "Motorbikes";
  const brand = snapshot.brands.find((item) => item.name === "Riddara");
  brand.name = "Radar";
  brand.brandLogo = { url: "keep-logo" };
  snapshot.brands.find((item) => item.name === "Mahindra").name = "  MAHINDRA  ";
  const before = JSON.stringify(snapshot);
  const plan = buildPlan(data, snapshot, makeId);
  assert.equal(plan.operations.length, 0);
  assert.equal(plan.conflicts.length, 0);
  assert.equal(JSON.stringify(snapshot), before);
});

test("adds missing models and variants under existing parents in correct category", () => {
  const snapshot = materialize(buildPlan(data, empty(), makeId));
  const cars = snapshot.categories.find((item) => item.name === "Cars");
  const model = snapshot.models.find((item) => item.category === cars._id);
  const variant = snapshot.variants.find((item) => item.category !== cars._id);
  const missing = snapshot.variants.filter((item) => item.catalogModel === model._id);
  snapshot.models = snapshot.models.filter((item) => item._id !== model._id);
  snapshot.variants = snapshot.variants.filter((item) => item.catalogModel !== model._id && item._id !== variant._id);
  const plan = buildPlan(data, snapshot, makeId);
  assert.equal(plan.conflicts.length, 0);
  assert.equal(plan.operations.filter((item) => item.type === "brands").length, 0);
  assert.equal(plan.operations.filter((item) => item.type === "models").length, 1);
  assert.equal(plan.operations.filter((item) => item.type === "variants").length, missing.length + 1);
});

test("duplicate, inactive, deleted and category form conflicts are reported", () => {
  const base = materialize(buildPlan(data, empty(), makeId));
  for (const scenario of ["duplicate", "inactive", "deleted", "form"]) {
    const snapshot = structuredClone(base);
    if (scenario === "duplicate") snapshot.brands.push({ ...snapshot.brands[0], _id: makeId() });
    if (scenario === "inactive") snapshot.brands[0].status = "INACTIVE";
    if (scenario === "deleted") snapshot.brands[0].isDeleted = true;
    if (scenario === "form") snapshot.categories[0].vehicleFormType = "BUGGY";
    assert.ok(buildPlan(data, snapshot, makeId).conflicts.length > 0, scenario);
  }
});

test("interrupted import can resume with existing IDs", () => {
  const first = buildPlan(data, empty(), makeId);
  const partial = materialize({ operations: first.operations.slice(0, 100) });
  const next = buildPlan(data, partial, makeId);
  assert.equal(next.conflicts.length, 0);
  assert.equal(next.operations.length, first.operations.length - 100);
  const combined = structuredClone(partial);
  for (const operation of next.operations) combined[operation.type].push(operation.document);
  assert.equal(buildPlan(data, combined, makeId).operations.length, 0);
});
