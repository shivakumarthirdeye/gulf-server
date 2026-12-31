import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Category from "../modules/catalog/models/category.model.js";
import Brand from "../modules/catalog/models/brand.model.js";
import CatalogModel from "../modules/catalog/models/catalogModel.model.js";
import Variant from "../modules/catalog/models/variant.model.js";

dotenv.config();

const isDryRun = process.argv.includes("--dry-run");
const userProfile = process.env.USERPROFILE || process.env.HOME || "";

const csvSources = [
  {
    key: "cars",
    categoryName: "Cars",
    categoryAliases: ["Car"],
    parentCategory: "VEHICLE",
    vehicleFormType: "CAR",
    filePath:
      process.env.CATALOG_CAR_CSV ||
      path.join(userProfile, "Downloads", "GIC Master file.xlsx - Car's brands Models, Variants.csv"),
  },
  {
    key: "motorcycles",
    categoryName: "Motorcycles",
    categoryAliases: ["Motorcycle", "Motercycle", "Motercycles"],
    parentCategory: "VEHICLE",
    vehicleFormType: "MOTORBIKE",
    filePath:
      process.env.CATALOG_BIKE_CSV ||
      path.join(userProfile, "Downloads", "GIC Master file.xlsx - Bike's brands Models, Variants.csv"),
  },
  {
    key: "commercial",
    categoryName: "Commercial Vehicles",
    categoryAliases: ["Commercial Vehicle"],
    parentCategory: "VEHICLE",
    vehicleFormType: "COMMERCIAL",
    filePath:
      process.env.CATALOG_COMMERCIAL_CSV ||
      path.join(userProfile, "Downloads", "GIC Master file.xlsx - Commercial vehicle's brands .csv"),
  },
  {
    key: "heavy",
    categoryName: "Heavy Equipment",
    categoryAliases: ["Heavy Equipments"],
    parentCategory: "EQUIPMENT",
    vehicleFormType: "HEAVY_EQUIPMENT",
    filePath:
      process.env.CATALOG_HEAVY_CSV ||
      path.join(userProfile, "Downloads", "GIC Master file.xlsx - Heavy Equipment's brands.csv"),
  },
  {
    key: "buggy",
    categoryName: "Buggies",
    categoryAliases: ["Buggy"],
    parentCategory: "VEHICLE",
    vehicleFormType: "BUGGY",
    filePath:
      process.env.CATALOG_BUGGY_CSV ||
      path.join(userProfile, "Downloads", "GIC Master file - Buggy brands.csv"),
  },
  {
    key: "caravan",
    categoryName: "Caravans",
    categoryAliases: ["Caravan", "Carvaan"],
    parentCategory: "EQUIPMENT",
    vehicleFormType: "CARAVAN",
    filePath:
      process.env.CATALOG_CARAVAN_CSV ||
      path.join(userProfile, "Downloads", "GIC Master file - Caravan brands.csv"),
  },
];

const categoryOnlySeeds = [
  {
    categoryName: "Special Numbers",
    categoryAliases: ["Special Number"],
    parentCategory: "VEHICLE",
    vehicleFormType: "SPECIAL_NUMBER",
  },
];

const normalize = (value) => String(value || "").trim().replace(/\s+/g, " ");

const parseCsvLine = (line) => {
  const cells = [];
  let current = "";
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];

    if (char === '"' && next === '"') {
      current += '"';
      index += 1;
      continue;
    }

    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }

    if (char === "," && !inQuotes) {
      cells.push(current);
      current = "";
      continue;
    }

    current += char;
  }

  cells.push(current);
  return cells.map((cell) => normalize(cell.replace(/^\uFEFF/, "")));
};

const isHeaderOrTitleRow = (cells) => {
  const joined = cells.join(" ").toLowerCase();
  return (
    joined.includes("sl no") ||
    joined.includes("sl.no") ||
    joined.includes("brand model variant") ||
    /^\D+\(\d+\s+brands\)/i.test(cells[0] || "")
  );
};

const parseMasterCsv = (filePath) => {
  if (!fs.existsSync(filePath)) {
    throw new Error(`CSV file not found: ${filePath}`);
  }

  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  const records = [];
  let currentBrand = "";
  let currentModel = "";

  for (const line of lines) {
    const cells = parseCsvLine(line);

    if (!cells.some(Boolean) || isHeaderOrTitleRow(cells)) {
      continue;
    }

    const brand = cells[1] || currentBrand;
    const model = cells[2] || currentModel;
    const variant = cells[3] || "";

    if (!brand || !model) {
      continue;
    }

    currentBrand = brand;
    currentModel = model;

    records.push({
      brand,
      model,
      variant,
    });
  }

  return records;
};

const summarizeRecords = (records) => {
  const brands = new Set();
  const models = new Set();
  const variants = new Set();

  records.forEach((record) => {
    brands.add(record.brand.toLowerCase());
    models.add(`${record.brand.toLowerCase()}::${record.model.toLowerCase()}`);

    if (record.variant) {
      variants.add(
        `${record.brand.toLowerCase()}::${record.model.toLowerCase()}::${record.variant.toLowerCase()}`,
      );
    }
  });

  return {
    brands: brands.size,
    models: models.size,
    variants: variants.size,
  };
};

const upsertCategory = ({ categoryName, categoryAliases = [], parentCategory, vehicleFormType }) =>
  Category.findOneAndUpdate(
    {
      name: {
        $in: [categoryName, ...categoryAliases].map((name) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i")),
      },
      parentCategory,
      isDeleted: false,
    },
    {
      $set: {
        name: categoryName,
        parentCategory,
        vehicleFormType,
        status: "ACTIVE",
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
      runValidators: true,
    },
  );

const upsertBrand = ({ name, category }) =>
  Brand.findOneAndUpdate(
    {
      name,
      category: category._id,
      isDeleted: false,
    },
    {
      $set: {
        name,
        category: category._id,
        status: "ACTIVE",
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
      runValidators: true,
    },
  );

const upsertModel = ({ name, category, brand }) =>
  CatalogModel.findOneAndUpdate(
    {
      name,
      category: category._id,
      brand: brand._id,
      isDeleted: false,
    },
    {
      $set: {
        name,
        category: category._id,
        brand: brand._id,
        status: "ACTIVE",
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
      runValidators: true,
    },
  );

const upsertVariant = ({ name, category, brand, catalogModel }) =>
  Variant.findOneAndUpdate(
    {
      name,
      category: category._id,
      brand: brand._id,
      catalogModel: catalogModel._id,
      isDeleted: false,
    },
    {
      $set: {
        name,
        category: category._id,
        brand: brand._id,
        catalogModel: catalogModel._id,
        status: "ACTIVE",
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
      runValidators: true,
    },
  );

const seedCatalogMasterData = async () => {
  const parsedSources = csvSources.map((source) => ({
    ...source,
    records: parseMasterCsv(source.filePath),
  }));

  if (isDryRun) {
    console.table(
      parsedSources.map((source) => ({
        category: source.categoryName,
        file: source.filePath,
        rows: source.records.length,
        ...summarizeRecords(source.records),
      })),
    );
    console.log(
      `[seedCatalogMasterData] Dry run OK: ${parsedSources.length + categoryOnlySeeds.length} categories prepared`,
    );
    return;
  }

  await connectDB();

  const totals = {
    categories: 0,
    brands: 0,
    models: 0,
    variants: 0,
  };

  for (const categorySeed of [...parsedSources, ...categoryOnlySeeds]) {
    await upsertCategory(categorySeed);
    totals.categories += 1;
  }

  for (const source of parsedSources) {
    const category = await upsertCategory(source);
    const brandCache = new Map();
    const modelCache = new Map();

    for (const record of source.records) {
      const brandKey = record.brand.toLowerCase();
      let brand = brandCache.get(brandKey);

      if (!brand) {
        brand = await upsertBrand({ name: record.brand, category });
        brandCache.set(brandKey, brand);
        totals.brands += 1;
      }

      const modelKey = `${brandKey}::${record.model.toLowerCase()}`;
      let catalogModel = modelCache.get(modelKey);

      if (!catalogModel) {
        catalogModel = await upsertModel({
          name: record.model,
          category,
          brand,
        });
        modelCache.set(modelKey, catalogModel);
        totals.models += 1;
      }

      if (record.variant) {
        await upsertVariant({
          name: record.variant,
          category,
          brand,
          catalogModel,
        });
        totals.variants += 1;
      }
    }
  }

  console.log(
    `[seedCatalogMasterData] Seed complete: ${totals.categories} categories, ${totals.brands} brands, ${totals.models} models, ${totals.variants} variants processed`,
  );
};

seedCatalogMasterData()
  .catch((error) => {
    console.error("[seedCatalogMasterData] Seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
