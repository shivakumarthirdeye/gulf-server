import mongoose from "mongoose";

import Category from "../models/category.model.js";
import Brand from "../models/brand.model.js";
import CatalogModel from "../models/catalogModel.model.js";
import Variant from "../models/variant.model.js";

const seedCatalog = [
  {
    name: "Cars",
    parentCategory: "VEHICLE",
    brands: [
      { name: "Toyota", models: ["Corolla", "Camry", "Land Cruiser"] },
      { name: "Nissan", models: ["Patrol", "Sunny", "Altima"] },
      { name: "BMW", models: ["X5", "3 Series", "7 Series"] },
      { name: "Mercedes-Benz", models: ["C-Class", "E-Class", "G-Class"] },
      { name: "Lexus", models: ["LX", "RX", "ES"] },
      { name: "Ford", models: ["Mustang", "Explorer", "F-150"] },
      { name: "Audi", models: ["A6", "Q5", "Q7"] },
      { name: "Hyundai", models: ["Sonata", "Tucson", "Elantra"] },
      { name: "Kia", models: ["Sportage", "Sorento", "K5"] },
      { name: "Porsche", models: ["Cayenne", "Macan", "911"] },
      { name: "Tesla", models: ["Model 3", "Model Y", "Model S"] },
      { name: "Volkswagen", models: ["Golf", "Touareg", "Tiguan"] },
    ],
  },
  {
    name: "Motorcycles",
    parentCategory: "VEHICLE",
    brands: [
      { name: "Honda", models: ["CBR 600RR", "Africa Twin", "Gold Wing"] },
      { name: "Yamaha", models: ["R1", "MT-07", "Tenere 700"] },
      { name: "Suzuki", models: ["Hayabusa", "GSX-R1000", "V-Strom"] },
      { name: "Kawasaki", models: ["Ninja ZX-10R", "Z900", "Versys 650"] },
      { name: "KTM", models: ["Duke 390", "Adventure 890", "RC 390"] },
      { name: "Ducati", models: ["Panigale V4", "Monster", "Multistrada"] },
      { name: "BMW Motorrad", models: ["R 1250 GS", "S 1000 RR", "G 310 R"] },
      { name: "Harley-Davidson", models: ["Sportster S", "Fat Boy", "Street Glide"] },
      { name: "Royal Enfield", models: ["Classic 350", "Himalayan", "Interceptor 650"] },
      { name: "Triumph", models: ["Street Triple", "Tiger 900", "Bonneville T120"] },
      { name: "Vespa", models: ["Primavera", "Sprint", "GTS"] },
      { name: "TVS", models: ["Apache RR 310", "Ntorq", "Ronin"] },
    ],
  },
  {
    name: "Commercial Vehicles",
    parentCategory: "VEHICLE",
    brands: [
      { name: "Ashok Leyland", models: ["Dost", "Boss", "Captain"] },
      { name: "Chevrolet", models: ["Express", "Silverado HD", "N-Series"] },
      { name: "Ford", models: ["Transit", "F-550", "Ranger Commercial"] },
      { name: "Hino", models: ["300 Series", "500 Series", "700 Series"] },
      { name: "Hyundai", models: ["H-100", "Mighty", "County"] },
      { name: "Isuzu", models: ["N-Series", "F-Series", "D-Max"] },
      { name: "Iveco", models: ["Daily", "Eurocargo", "S-Way"] },
      { name: "MAN", models: ["TGM", "TGS", "TGX"] },
      { name: "Mercedes-Benz", models: ["Actros", "Atego", "Sprinter"] },
      { name: "Mitsubishi", models: ["Fuso Canter", "Fighter", "Rosa"] },
      { name: "Nissan", models: ["Urvan", "NT400", "Civilian"] },
      { name: "Scania", models: ["P-Series", "G-Series", "R-Series"] },
      { name: "Tata", models: ["Prima", "Ultra", "Ace"] },
      { name: "Toyota", models: ["Hiace", "Coaster", "Hilux Commercial"] },
      { name: "Volkswagen", models: ["Crafter", "Transporter", "Amarok"] },
      { name: "Volvo", models: ["FH", "FM", "FMX"] },
    ],
  },
  {
    name: "Heavy Equipment",
    parentCategory: "EQUIPMENT",
    brands: [
      { name: "Caterpillar", models: ["320 Excavator", "D8 Dozer", "950 Wheel Loader"] },
      { name: "Komatsu", models: ["PC200", "WA380", "D65EX"] },
      { name: "Volvo CE", models: ["EC220E", "L120H", "A40G"] },
      { name: "JCB", models: ["3CX", "JS220", "540-170"] },
      { name: "Hitachi", models: ["ZX200", "ZW180", "EX1200"] },
      { name: "Liebherr", models: ["LTM 1100", "R 920", "L 566"] },
      { name: "Bobcat", models: ["S650", "T770", "E35"] },
      { name: "Doosan", models: ["DX225", "DL420", "DA30"] },
      { name: "Case", models: ["580N", "CX210D", "821G"] },
      { name: "Sany", models: ["SY215C", "STC500", "SYL956H"] },
      { name: "XCMG", models: ["XE215C", "QY50K", "LW500KN"] },
      { name: "Zoomlion", models: ["ZE215E", "QY25V", "ZTC800"] },
    ],
  },
];

const variantNames = ["Standard", "Premium", "Full Option"];

const findOrCreateCategory = async ({ name, parentCategory }) => {
  const category = await Category.findOneAndUpdate(
    {
      name,
      parentCategory,
      isDeleted: false,
    },
    {
      $set: {
        name,
        parentCategory,
        status: "ACTIVE",
      },
    },
    {
      new: true,
      returnDocument: "after",
      upsert: true,
      setDefaultsOnInsert: true,
    },
  );

  return category;
};

const findOrCreateBrand = async ({ name, category }) => {
  const brand = await Brand.findOneAndUpdate(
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
      returnDocument: "after",
      upsert: true,
      setDefaultsOnInsert: true,
    },
  );

  return brand;
};

const findOrCreateModel = async ({ name, category, brand }) => {
  const catalogModel = await CatalogModel.findOneAndUpdate(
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
      returnDocument: "after",
      upsert: true,
      setDefaultsOnInsert: true,
    },
  );

  return catalogModel;
};

const findOrCreateVariant = async ({ name, category, brand, catalogModel }) => {
  await Variant.findOneAndUpdate(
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
      returnDocument: "after",
      upsert: true,
      setDefaultsOnInsert: true,
    },
  );
};

let hasStarted = false;

const runSeed = async () => {
  if (hasStarted) {
    return;
  }

  hasStarted = true;

  try {
    let categoryCount = 0;
    let brandCount = 0;
    let modelCount = 0;
    let variantCount = 0;

    for (const categorySeed of seedCatalog) {
      const category = await findOrCreateCategory(categorySeed);
      categoryCount += 1;

      for (const brandSeed of categorySeed.brands) {
        const brand = await findOrCreateBrand({
          name: brandSeed.name,
          category,
        });
        brandCount += 1;

        for (const modelName of brandSeed.models) {
          const catalogModel = await findOrCreateModel({
            name: modelName,
            category,
            brand,
          });
          modelCount += 1;

          for (const variantName of variantNames) {
            await findOrCreateVariant({
              name: variantName,
              category,
              brand,
              catalogModel,
            });
            variantCount += 1;
          }
        }
      }
    }

    console.log(
      `[TEMP_seedCatalogForMegaMenu] Seed complete: ${categoryCount} categories, ${brandCount} brands, ${modelCount} models, ${variantCount} variants`,
    );
  } catch (error) {
    console.error("[TEMP_seedCatalogForMegaMenu] Seed failed", error);
  }
};

const seedCatalogForMegaMenu = () => {
  if (mongoose.connection.readyState === 1) {
    runSeed();
    return;
  }

  console.log("[TEMP_seedCatalogForMegaMenu] Waiting for MongoDB connection");
  mongoose.connection.once("open", runSeed);
};

export default seedCatalogForMegaMenu;
