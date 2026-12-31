import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Category from "../modules/catalog/models/category.model.js";

dotenv.config();

const shouldApply = process.argv.includes("--apply");

const expectedFormTypes = [
  {
    names: ["Cars", "Car"],
    parentCategory: "VEHICLE",
    vehicleFormType: "CAR",
  },
  {
    names: ["Motorcycles", "Motorcycle", "Motercycle", "Motercycles"],
    parentCategory: "VEHICLE",
    vehicleFormType: "MOTORBIKE",
  },
  {
    names: ["Commercial Vehicles", "Commercial Vehicle"],
    parentCategory: "VEHICLE",
    vehicleFormType: "COMMERCIAL",
  },
  {
    names: ["Buggies", "Buggy"],
    parentCategory: "VEHICLE",
    vehicleFormType: "BUGGY",
  },
  {
    names: ["Special Numbers", "Special Number"],
    parentCategory: "VEHICLE",
    vehicleFormType: "SPECIAL_NUMBER",
  },
  {
    names: ["Heavy Equipment", "Heavy Equipments"],
    parentCategory: "EQUIPMENT",
    vehicleFormType: "HEAVY_EQUIPMENT",
  },
  {
    names: ["Caravans", "Caravan", "Carvaan"],
    parentCategory: "EQUIPMENT",
    vehicleFormType: "CARAVAN",
  },
];

const normalize = (value = "") => String(value).trim().toLowerCase();

const getExpectedConfig = (category) =>
  expectedFormTypes.find(
    (config) =>
      config.parentCategory === category.parentCategory &&
      config.names.map(normalize).includes(normalize(category.name)),
  );

const auditCategoryFormTypes = async () => {
  await connectDB();

  const categories = await Category.find({
    isDeleted: false,
    status: "ACTIVE",
    parentCategory: { $in: ["VEHICLE", "EQUIPMENT"] },
  }).select("name parentCategory vehicleFormType status");

  const mismatches = categories
    .map((category) => {
      const expected = getExpectedConfig(category);

      if (!expected || category.vehicleFormType === expected.vehicleFormType) {
        return null;
      }

      return {
        category,
        expectedVehicleFormType: expected.vehicleFormType,
      };
    })
    .filter(Boolean);

  if (mismatches.length === 0) {
    console.log("[auditCategoryFormTypes] OK: all known categories have valid form types");
    return;
  }

  console.table(
    mismatches.map(({ category, expectedVehicleFormType }) => ({
      id: String(category._id),
      name: category.name,
      parentCategory: category.parentCategory,
      currentVehicleFormType: category.vehicleFormType || "",
      expectedVehicleFormType,
    })),
  );

  if (!shouldApply) {
    console.log(
      "[auditCategoryFormTypes] Dry run only. Re-run with --apply to backfill these category form types.",
    );
    return;
  }

  for (const { category, expectedVehicleFormType } of mismatches) {
    category.vehicleFormType = expectedVehicleFormType;
    await category.save();
  }

  console.log(
    `[auditCategoryFormTypes] Updated ${mismatches.length} category form type(s)`,
  );
};

auditCategoryFormTypes()
  .catch((error) => {
    console.error("[auditCategoryFormTypes] Audit failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
