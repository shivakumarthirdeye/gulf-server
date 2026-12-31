import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import Admin from "../modules/admin/admin.model.js";

dotenv.config();

const isDryRun = process.argv.includes("--dry-run");

const adminSeed = {
  name: process.env.SEED_ADMIN_NAME || "Super Admin",
  email: (process.env.SEED_ADMIN_EMAIL || "admin@yahoo.com").toLowerCase().trim(),
  password: process.env.SEED_ADMIN_PASSWORD || "Pass#12345",
  role: "SUPER_ADMIN",
  isActive: true,
};

const seedAdmin = async () => {
  if (isDryRun) {
    console.table([
      {
        name: adminSeed.name,
        email: adminSeed.email,
        role: adminSeed.role,
        isActive: adminSeed.isActive,
      },
    ]);
    console.log("[seedAdmin] Dry run OK: admin prepared");
    return;
  }

  await connectDB();

  const admin = (await Admin.findOne({ email: adminSeed.email }).select("+password")) || new Admin();

  admin.name = adminSeed.name;
  admin.email = adminSeed.email;
  admin.role = adminSeed.role;
  admin.isActive = adminSeed.isActive;

  if (admin.isNew || process.env.SEED_ADMIN_RESET_PASSWORD === "true") {
    admin.password = adminSeed.password;
  }

  await admin.save();

  console.log(
    `[seedAdmin] Seed complete: ${admin.email} (${admin.role}) ${
      process.env.SEED_ADMIN_RESET_PASSWORD === "true" ? "password reset" : "ready"
    }`,
  );
};

seedAdmin()
  .catch((error) => {
    console.error("[seedAdmin] Seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  });
