import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const dataPath = fileURLToPath(new URL("./data/missingCatalogData.json", import.meta.url));
const normalize = (value) => String(value ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
const key = (value) => normalize(value).toLowerCase();
const id = (value) => String(value);

export function validateData(data) {
  if (!Array.isArray(data.categories) || data.categories.length !== 6) throw new Error("Expected six catalog categories");
  const categories = new Set();
  return data.categories.map((category) => {
    if (categories.has(key(category.name))) throw new Error(`Duplicate category: ${category.name}`);
    categories.add(key(category.name));
    if (!["VEHICLE", "EQUIPMENT"].includes(category.parentCategory)) throw new Error(`Invalid parent: ${category.name}`);
    const brands = new Set(), models = new Set(), variants = new Set(), rows = new Set();
    for (const record of category.records) {
      const location = `${category.sheet}!row ${record.row}`;
      if (!Number.isInteger(record.row) || record.row < 1) throw new Error(`Invalid source row: ${location}`);
      for (const [field, max] of [["brand", 100], ["model", 100], ["variant", 150]]) {
        const value = record[field];
        if (field === "variant" && value === null) continue;
        if (typeof value !== "string" || !normalize(value) || value !== normalize(value) || value.length > max || /\ufffd|exclude\s*-/i.test(value)) {
          throw new Error(`Invalid ${field}: ${location}`);
        }
      }
      if (key(record.brand) === "riddara / radar") throw new Error(`Use Riddara: ${location}`);
      if (key(record.model) === "wr450f" && (category.vehicleFormType !== "MOTORBIKE" || record.variant !== null)) throw new Error(`WR450F must be a Motorcycle model without variants: ${location}`);
      const brandKey = key(record.brand);
      const modelKey = JSON.stringify([brandKey, key(record.model)]);
      const variantKey = JSON.stringify([brandKey, key(record.model), key(record.variant)]);
      if (rows.has(variantKey)) throw new Error(`Duplicate source record: ${location}`);
      rows.add(variantKey);
      brands.add(brandKey); models.add(modelKey);
      if (record.variant !== null) variants.add(variantKey);
    }
    return { category: category.name, brands: brands.size, models: models.size, variants: variants.size };
  });
}

// Pure planner: all matches are scoped to their parent IDs. No database writes here.
export function buildPlan(data, snapshot, makeId) {
  validateData(data);
  const operations = [], conflicts = [], summary = [];
  const indexes = {};
  const scopes = { categories: ["parentCategory"], brands: ["category"], models: ["category", "brand"], variants: ["category", "brand", "catalogModel"] };
  const scopeKey = (type, doc, name = doc.name) => JSON.stringify([...scopes[type].map((field) => id(doc[field])), key(name)]);
  for (const type of Object.keys(scopes)) {
    indexes[type] = new Map();
    for (const doc of snapshot[type] || []) {
      const lookup = scopeKey(type, doc);
      const bucket = indexes[type].get(lookup) || [];
      bucket.push(doc); indexes[type].set(lookup, bucket);
    }
  }
  for (const source of data.categories) {
    const counts = { category: source.name, newCategories: 0, newBrands: 0, newModels: 0, newVariants: 0, existingBrands: 0, existingModels: 0, existingVariants: 0 };
    summary.push(counts);
    const counted = new Set();
    const resolve = (type, doc, aliases, location) => {
      const matches = [...new Map([doc.name, ...aliases].flatMap((name) => indexes[type].get(scopeKey(type, doc, name)) || []).map((item) => [id(item._id), item])).values()];
      const live = matches.filter((item) => !item.isDeleted);
      if (live.length > 1 || (live.length === 0 && matches.length > 0) || (live.length === 1 && live[0].status !== "ACTIVE")) {
        conflicts.push({ location, type, name: doc.name, reason: live.length > 1 ? "Multiple matching records" : live.length === 0 ? "Only deleted matches found" : "Matching record is inactive", ids: matches.map((item) => id(item._id)) });
        return null;
      }
      let result = live[0];
      const plural = type[0].toUpperCase() + type.slice(1);
      if (!result) {
        result = { ...doc, _id: makeId(), status: "ACTIVE", isDeleted: false };
        indexes[type].set(scopeKey(type, result), [result]);
        operations.push({ type, document: result, source: location });
        counts[`new${plural}`] += 1;
        counted.add(`${type}:${id(result._id)}`);
      } else if (!counted.has(`${type}:${id(result._id)}`)) {
        if (type !== "categories") counts[`existing${plural}`] += 1;
        counted.add(`${type}:${id(result._id)}`);
      }
      return result;
    };
    const category = resolve("categories", { name: source.name, parentCategory: source.parentCategory, vehicleFormType: source.vehicleFormType }, source.aliases || [], source.sheet);
    if (!category) continue;
    if (category.vehicleFormType !== source.vehicleFormType) {
      conflicts.push({ location: source.sheet, type: "categories", name: category.name, reason: `Expected form type ${source.vehicleFormType}, found ${category.vehicleFormType ?? "empty"}` });
      continue;
    }
    for (const record of source.records) {
      const location = `${source.sheet}!row ${record.row}`;
      const brandAliases = key(record.brand) === "riddara" ? ["Radar", "Riddara / Radar"] : [];
      const brand = resolve("brands", { name: record.brand, category: category._id }, brandAliases, location);
      if (!brand) continue;
      const model = resolve("models", { name: record.model, category: category._id, brand: brand._id }, [], location);
      if (!model) continue;
      if (record.variant !== null) resolve("variants", { name: record.variant, category: category._id, brand: brand._id, catalogModel: model._id }, [], location);
    }
  }
  return { summary, conflicts, operations };
}

async function main() {
  const args = process.argv.slice(2);
  const allowed = new Set(["--apply", "--dry-run", "--validate-only", "--report"]);
  let reportPath;
  for (let index = 0; index < args.length; index += 1) {
    if (!allowed.has(args[index])) throw new Error(`Unknown argument: ${args[index]}`);
    if (args[index] === "--report") {
      reportPath = args[++index];
      if (!reportPath || reportPath.startsWith("--")) throw new Error("--report requires a file path");
    }
  }
  const apply = args.includes("--apply");
  if (apply && (args.includes("--dry-run") || args.includes("--validate-only"))) throw new Error("--apply cannot be combined with read-only flags");
  const data = JSON.parse(await fs.readFile(dataPath, "utf8"));
  console.table(validateData(data));
  if (args.includes("--validate-only")) {
    console.log("Source validation passed. No database connection made.");
    return;
  }
  const [{ default: mongoose }, { default: connectDB }, { default: Category }, { default: Brand }, { default: CatalogModel }, { default: Variant }] = await Promise.all([
    import("mongoose"), import("../config/database.js"), import("../modules/catalog/models/category.model.js"), import("../modules/catalog/models/brand.model.js"), import("../modules/catalog/models/catalogModel.model.js"), import("../modules/catalog/models/variant.model.js"),
  ]);
  const collections = { categories: Category, brands: Brand, models: CatalogModel, variants: Variant };
  let report;
  const saveReport = async () => {
    if (!reportPath || !report) return;
    const target = path.resolve(reportPath);
    if (target === dataPath || !target.toLowerCase().endsWith(".json")) throw new Error("Report must be a separate .json file");
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, JSON.stringify(report, null, 2) + "\n");
  };
  try {
    await connectDB();
    const snapshot = { categories: await Category.find({}).select("name parentCategory vehicleFormType status +isDeleted").lean() };
    const categoryIds = snapshot.categories.filter((category) => data.categories.some((source) => source.parentCategory === category.parentCategory && [source.name, ...source.aliases].some((name) => key(name) === key(category.name)))).map((category) => category._id);
    const entries = await Promise.all(["brands", "models", "variants"].map(async (type) => [type, await collections[type].find({ category: { $in: categoryIds } }).select("name category brand catalogModel status +isDeleted").lean()]));
    Object.assign(snapshot, Object.fromEntries(entries));
    const plan = buildPlan(data, snapshot, () => new mongoose.Types.ObjectId());
    // Validate every new document before the first write.
    for (const operation of plan.operations) await new collections[operation.type](operation.document).validate();
    report = { mode: apply ? "apply" : "dry-run", summary: plan.summary, conflicts: plan.conflicts, planned: plan.operations, inserted: [], completed: false };
    console.table(plan.summary);
    await saveReport();
    if (plan.conflicts.length) {
      console.error(JSON.stringify(plan.conflicts, null, 2));
      throw new Error(`${plan.conflicts.length} conflicts found. No catalog writes performed; resolve conflicts before retrying.`);
    }
    if (!apply) {
      console.log("Dry run complete. No catalog writes performed. Use --apply to insert missing records.");
      return;
    }
    for (const operation of plan.operations) {
      await collections[operation.type].create(operation.document);
      report.inserted.push({ type: operation.type, id: id(operation.document._id), name: operation.document.name, source: operation.source });
    }
    report.completed = true;
    await saveReport();
    console.log(`Import complete: ${report.inserted.length} records inserted. Existing records preserved.`);
  } catch (error) {
    if (report) {
      report.error = error.message;
      await saveReport();
      console.error(`Inserted before failure: ${report.inserted.length}. Re-run dry-run to inspect remaining records.`);
    }
    throw error;
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("[seedMissingCatalogData]", error.message);
    process.exitCode = 1;
  });
}
