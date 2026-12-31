import Admin from "./admin.model.js";
import ApiError from "../../utils/ApiError.js";

export const createAdminService = async ({
  name,
  email,
  password,
  secret,
}) => {
  try {
    if (!process.env.ADMIN_CREATION_SECRET) {
      throw ApiError(
        500,
        "ADMIN_CREATION_SECRET is not configured"
      );
    }

    if (secret !== process.env.ADMIN_CREATION_SECRET) {
      throw ApiError(403, "Invalid admin creation secret");
    }

    const normalizedEmail = email.toLowerCase().trim();
    const adminCount = await Admin.countDocuments();

    if (adminCount > 0) {
      throw ApiError(403, "Admin creation is disabled after initial setup");
    }

    const existingAdmin = await Admin.findOne({
      email: normalizedEmail,
    });

    if (existingAdmin) {
      throw ApiError(409, "Admin already exists with this email");
    }

    const admin = await Admin.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: "SUPER_ADMIN",
      isActive: true,
    });

    return {
      id: admin._id,
      name: admin.name,
      email: admin.email,
      role: admin.role,
      isActive: admin.isActive,
      createdAt: admin.createdAt,
    };
  } catch (error) {
    console.error(error.stack || "[admin.service.js] Unknown error");
    throw error;
  }
};
