import { Router } from "express";

import {
  authenticateAdmin,
  authorizeAdminRoles,
} from "../../middlewares/authAdmin.middleware.js";
import upload from "../../middlewares/upload.middleware.js";
import validateRequest from "../../middlewares/validateRequest.middleware.js";
import {
  approveAdvertisement,
  createAdvertisement,
  deleteAdvertisement,
  getAdvertisementBehalfDealerAvailability,
  getAdvertisementById,
  getAdvertisements,
  rejectAdvertisement,
  searchAdvertisementBehalfDealers,
  updateAdvertisement,
} from "./advertisement.controller.js";
import {
  advertisementBehalfDealerSearchQuerySchema,
  advertisementBehalfUserParamSchema,
  advertisementIdParamSchema,
  advertisementListQuerySchema,
  createAdvertisementSchema,
  rejectAdvertisementSchema,
  updateAdvertisementSchema,
} from "./advertisement.validation.js";

const router = Router();

router.use(authenticateAdmin);

const allowAdvertisementWrite = authorizeAdminRoles("SUPER_ADMIN", "ADMIN");
const creativeUpload = upload.fields([
  { name: "desktop", maxCount: 1 },
  { name: "tablet", maxCount: 1 },
  { name: "mobile", maxCount: 1 },
]);

router
  .route("/")
  .get(validateRequest(advertisementListQuerySchema, "query"), getAdvertisements)
  .post(
    allowAdvertisementWrite,
    creativeUpload,
    validateRequest(createAdvertisementSchema, "body"),
    createAdvertisement,
  );

router.get(
  "/behalf/dealers",
  allowAdvertisementWrite,
  validateRequest(advertisementBehalfDealerSearchQuerySchema, "query"),
  searchAdvertisementBehalfDealers,
);

router.get(
  "/behalf/dealer/:userId/availability",
  allowAdvertisementWrite,
  validateRequest(advertisementBehalfUserParamSchema, "params"),
  getAdvertisementBehalfDealerAvailability,
);

router
  .route("/:advertisementId/approve")
  .patch(
    allowAdvertisementWrite,
    validateRequest(advertisementIdParamSchema, "params"),
    approveAdvertisement,
  );

router
  .route("/:advertisementId/reject")
  .patch(
    allowAdvertisementWrite,
    validateRequest(advertisementIdParamSchema, "params"),
    validateRequest(rejectAdvertisementSchema, "body"),
    rejectAdvertisement,
  );

router
  .route("/:advertisementId")
  .get(
    validateRequest(advertisementIdParamSchema, "params"),
    getAdvertisementById,
  )
  .patch(
    allowAdvertisementWrite,
    validateRequest(advertisementIdParamSchema, "params"),
    creativeUpload,
    validateRequest(updateAdvertisementSchema, "body"),
    updateAdvertisement,
  )
  .delete(
    allowAdvertisementWrite,
    validateRequest(advertisementIdParamSchema, "params"),
    deleteAdvertisement,
  );

export default router;
