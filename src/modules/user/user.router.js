import express from "express";
import {
  blockUser,
  deleteUserByAdmin,
  getDeletedAccounts,
  getUserById,
  getUsers,
  getUserStatistics,
} from "./user.controller.js";
import { authenticateAdmin } from "../../middlewares/authAdmin.middleware.js";


const router = express.Router();

router.use(authenticateAdmin);
router.get("/user-statistics", getUserStatistics);

router.get("/users", getUsers);

router.get("/users/deleted-accounts", getDeletedAccounts);

router.get("/user", getUserById);

router.patch("/user/block", blockUser);

router.delete("/user", deleteUserByAdmin);

export default router;
