import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Category from "../modules/catalog/models/category.model.js";
import FacetOption from "../modules/catalog/models/facetOption.model.js";
import {
  CATALOG_MENU_GROUPS,
} from "../modules/catalog/catalog.service.js";

const isDryRun = process.argv.includes("--dry-run");

const commercialBodyTypeOptions = [
  "Ambulance Body",
  "Box Body",
  "Bus Body",
  "Cargo Body",
  "Car Carrier",
  "Car Transporter",
  "Chassis Cab",
  "Coach Body",
  "Container Body",
  "Crew Cab",
  "Curtain Side",
  "Dropside",
  "Dump Body",
  "Flatbed",
  "Food Truck Body",
  "High Roof Van",
  "Insulated Body",
  "Low Roof Van",
  "Luton Body",
  "Mixer Body",
  "Panel Van",
  "Passenger Van",
  "Platform Body",
  "Refrigerated Body",
  "Service Body",
  "Sleeper Cab",
  "Stake Body",
  "Standard Cab",
  "Wheel Lift Body",
];

const facetSeedGroups = CATALOG_MENU_GROUPS.map((group) => ({
  ...group,
  facets: group.key === "commercial-vehicles" ? commercialBodyTypeOptions : [],
})).filter((group) => group.facets.length);

const normalizeLookupValue = (value = "") =>
  value.trim().toLowerCase().replace(/&/g, "and").replace(/\s+/g, " ");

const createSearchValue = (value = "") =>
  value
    .trim()
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\([^)]*\)/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const getCategoryNames = (group) => [
  group.categoryName,
  ...(group.categoryAliases || []),
];

const findCategoryForGroup = async (group) => {
  const categories = await Category.find({
    isDeleted: false,
    parentCategory: group.parentCategory,
  })
    .select("name parentCategory")
    .lean();

  const names = new Set(getCategoryNames(group).map(normalizeLookupValue));

  return categories.find((category) =>
    names.has(normalizeLookupValue(category.name)),
  );
};

const seedGroup = async (group) => {
  const category = await findCategoryForGroup(group);

  if (!category) {
    console.log(`[seedCatalogFacetOptions] Skipped ${group.label}: category not found`);
    return 0;
  }

  if (isDryRun) {
    console.log(
      `[seedCatalogFacetOptions] Dry run: ${group.label} -> ${group.facets.length} options`,
    );
    return group.facets.length;
  }

  let processed = 0;

  for (const label of group.facets) {
    const value = createSearchValue(label);

    await FacetOption.updateOne(
      {
        category: category._id,
        facetKey: "type",
        value,
        isDeleted: false,
      },
      {
        $set: {
          label,
          status: "ACTIVE",
        },
        $setOnInsert: {
          category: category._id,
          facetKey: "type",
          value,
          isDeleted: false,
        },
      },
      { upsert: true },
    );

    processed += 1;
  }

  const activeValues = group.facets.map(createSearchValue);

  await FacetOption.updateMany(
    {
      category: category._id,
      facetKey: "type",
      isDeleted: false,
      value: { $nin: activeValues },
    },
    {
      $set: {
        status: "INACTIVE",
        isDeleted: true,
      },
    },
  );

  return processed;
};

const seedCatalogFacetOptions = async () => {
  if (isDryRun) {
    const total = CATALOG_MENU_GROUPS.reduce(
      (sum, group) => sum + (group.facets || []).length,
      0,
    );
    const commercialTotal = facetSeedGroups.reduce(
      (sum, group) => sum + group.facets.length,
      0,
    );
    console.log(`[seedCatalogFacetOptions] Dry run OK: ${commercialTotal || total} options prepared`);
    return;
  }

  await connectDB();

  let total = 0;

  for (const group of facetSeedGroups) {
    total += await seedGroup(group);
  }

  console.log(`[seedCatalogFacetOptions] Seed complete: ${total} body type options processed`);
};

seedCatalogFacetOptions()
  .catch((error) => {
    console.error("[seedCatalogFacetOptions] Seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  });
