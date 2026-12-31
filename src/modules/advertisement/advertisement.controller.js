import sharp from "sharp";
import ApiResponse from "../../utils/ApiResponse.js";
import asyncHandler from "../../utils/asyncHandler.js";
import ApiError from "../../utils/ApiError.js";
import { deleteFile, uploadFile } from "../../utils/storage.service.js";
import { resolveLanguage } from "../translation/translation.service.js";
import {
  createAdvertisementService,
  approveAdvertisementService,
  deleteDealerAdvertisementDraftService,
  deleteAdvertisementService,
  getAdvertisementBehalfDealerAvailabilityService,
  getAdvertisementByIdService,
  getAdvertisementsService,
  getPublicAdvertisementsService,
  getDealerAdvertisementSummaryService,
  getUserAdvertisementByIdService,
  getUserAdvertisementsService,
  incrementAdvertisementClickService,
  incrementAdvertisementViewService,
  rejectAdvertisementService,
  endUserAdvertisementService,
  renewDealerCycleAdvertisementService,
  renewAdvertisementService,
  saveAdvertisementDraftService,
  searchAdvertisementBehalfDealersService,
  submitAdvertisementDraftService,
  updateAdvertisementService,
} from "./advertisement.service.js";
import {
  grantAdvertisementPaymentByAdminService,
  initiateAdvertisementPaymentService,
} from "../payment/payment.service.js";
import {
  notifySafely,
  sendNotificationToUser,
} from "../notifications/notification.service.js";

const creativeDevices = ["desktop", "tablet", "mobile"];
const homepageCreativeSizes = {
  desktop: { width: 1440, height: 300 },
  tablet: { width: 1024, height: 213 },
  mobile: { width: 816, height: 300 },
};
const optimizableCreativeTypes = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

const optimizeHomepageCreative = async (file, device, category) => {
  if (category !== "HOME_PAGE_BANNER" || !optimizableCreativeTypes.has(file.mimetype)) {
    return file;
  }

  try {
    const image = sharp(file.buffer, { limitInputPixels: 32_000_000 });
    const { width, height, orientation, pages } = await image.metadata();
    if (pages > 1) return file;

    // Fit within the slot without changing the creative's aspect ratio or crop.
    const bounds = homepageCreativeSizes[device];
    const buffer = await image.autoOrient()
      .resize({ ...bounds, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 90, alphaQuality: 100, smartSubsample: true })
      .toBuffer();
    const displayWidth = orientation >= 5 ? height : width;
    const displayHeight = orientation >= 5 ? width : height;
    const fits = displayWidth <= bounds.width && displayHeight <= bounds.height;
    if (fits && buffer.length >= file.buffer.length) return file;

    return {
      ...file,
      buffer,
      mimetype: "image/webp",
      originalname: file.originalname.replace(/(?:\.[^.]+)?$/, ".webp"),
    };
  } catch {
    // Keep uploads compatible with existing formats and files the encoder cannot process.
    return file;
  }
};

const getFilesByField = (files = {}) => {
  if (Array.isArray(files)) {
    return files.reduce((acc, file) => {
      acc[file.fieldname] = acc[file.fieldname] || [];
      acc[file.fieldname].push(file);
      return acc;
    }, {});
  }

  return files || {};
};

const uploadCreatives = async (files = {}, isRequired = false, category) => {
  const filesByField = getFilesByField(files);
  const creatives = {};

  try {
    for (const device of creativeDevices) {
      const file = filesByField[device]?.[0];

      if (!file) {
        if (isRequired) {
          throw ApiError(400, `${device} creative image is required`);
        }

        continue;
      }

      creatives[device] = await uploadFile({
        file: await optimizeHomepageCreative(file, device, category),
        folder: `advertisements/${device}`,
      });
    }

    return creatives;
  } catch (error) {
    await cleanupCreatives(creatives);
    throw error;
  }
};

const uploadBundleSlotCreatives = async (files = {}, slots = []) => {
  const filesByField = getFilesByField(files);
  const slotCreatives = {};

  try {
    for (const [fieldName, fieldFiles] of Object.entries(filesByField)) {
      const match = /^bundleSlot_(\d+)_(desktop|tablet|mobile)$/.exec(fieldName);
      if (!match) continue;

      const [, index, device] = match;
      const file = fieldFiles?.[0];
      if (!file) continue;

      slotCreatives[index] = slotCreatives[index] || {};
      slotCreatives[index][device] = await uploadFile({
        file: await optimizeHomepageCreative(file, device, slots[index]?.category),
        folder: `advertisements/${device}`,
      });
    }

    return slotCreatives;
  } catch (error) {
    await Promise.all(
      Object.values(slotCreatives).map((creatives) => cleanupCreatives(creatives)),
    );
    throw error;
  }
};

const mergeBundleSlotCreatives = (bundleSlots = [], slotCreatives = {}) =>
  bundleSlots.map((slot, index) => ({
    ...slot,
    creatives: slotCreatives[index] || {},
  }));

const cleanupCreatives = async (creatives = {}) => {
  await Promise.all(
    Object.values(creatives).map(async (creative) => {
      if (!creative?.key) {
        return;
      }

      try {
        await deleteFile(creative.key);
      } catch (error) {
        console.error("[advertisement.controller.js: cleanup creative]", error);
      }
    }),
  );
};

const getAdvertisementSourceFromRequest = (req) => {
  if (req.auth?.adminId && req.validated?.body?.behalfUserType === "DEALER") {
    return "DEALER_DASHBOARD";
  }
  if (req.auth?.adminId) return "ADMIN";
  if (String(req.baseUrl || "").includes("/dealer/advertisements")) {
    return "DEALER_DASHBOARD";
  }
  return "USER_INDIVIDUAL";
};

export const createAdvertisement = asyncHandler(async (req, res) => {
  const isBundlePackage = req.validated.body.packageType === "BUNDLE";
  const creatives = await uploadCreatives(req.files, !isBundlePackage, req.validated.body.category);
  const bundleSlotCreatives = await uploadBundleSlotCreatives(req.files, req.validated.body.bundleSlots);
  const behalfUserId = req.validated.body.behalfUserId || null;
  const ownerUserId = behalfUserId || req.auth?.userId || null;

  let advertisement;

  try {
    advertisement = await createAdvertisementService({
      ...req.validated.body,
      useDealerPlanBenefit:
        req.validated.body.behalfUserType === "DEALER"
          ? true
          : req.validated.body.useDealerPlanBenefit,
      creatives,
      bundleSlots: mergeBundleSlotCreatives(
        req.validated.body.bundleSlots,
        bundleSlotCreatives,
      ),
      createdByAdmin: req.auth?.adminId,
      createdByUser: ownerUserId,
      advertisementSource: getAdvertisementSourceFromRequest(req),
    });
  } catch (error) {
    await cleanupCreatives(creatives);
    await Promise.all(
      Object.values(bundleSlotCreatives).map((slotCreatives) =>
        cleanupCreatives(slotCreatives),
      ),
    );
    throw error;
  }

  let payment = null;

  if (ownerUserId && advertisement.paymentStatus !== "PAID") {
    if (req.auth?.adminId && behalfUserId) {
      const adminGrant = await grantAdvertisementPaymentByAdminService({
        advertisementId: advertisement._id,
        userId: ownerUserId,
        adminUserId: req.auth.adminId,
      });

      if (adminGrant?.advertisement) {
        advertisement = adminGrant.advertisement;
      }

      payment = adminGrant?.payment || null;
    } else {
      payment = await initiateAdvertisementPaymentService({
        advertisementId: advertisement._id,
        userId: ownerUserId,
        paymentMethod: req.validated.body.paymentMethod,
        useWalletBalance: req.validated.body.useWalletBalance,
      });
    }
  }

  if (req.auth?.adminId && behalfUserId && ownerUserId) {
    await notifySafely(
      () =>
        sendNotificationToUser({
          userId: ownerUserId,
          type: "ADVERTISEMENT_CREATED_BY_ADMIN",
          title: "Advertisement created for you",
          body: `${
            advertisement.name || "Your advertisement"
          } has been created by GulfInCart admin.`,
          link: `/profile/advertisements/${advertisement._id}`,
          data: {
            advertisementId: advertisement._id,
            publicAdvertisementId: advertisement.advertisementId,
            status: advertisement.status,
            createdByAdmin: true,
          },
        }),
      "notification:advertisements:created-by-admin",
    );
  }

  return ApiResponse(
    res,
    201,
    payment ? { advertisement, payment } : advertisement,
    "Advertisement created successfully",
  );
});

export const getAdvertisementBehalfDealerAvailability = asyncHandler(async (req, res) => {
  const result = await getAdvertisementBehalfDealerAvailabilityService({
    userId: req.validated.params.userId,
  });

  return ApiResponse(
    res,
    200,
    result,
    "Dealer advertisement availability fetched successfully",
  );
});

export const searchAdvertisementBehalfDealers = asyncHandler(async (req, res) => {
  const dealers = await searchAdvertisementBehalfDealersService({
    query: req.validated.query,
  });

  return ApiResponse(
    res,
    200,
    { dealers },
    "Dealer accounts fetched successfully",
  );
});

export const getAdvertisements = asyncHandler(async (req, res) => {
  const result = await getAdvertisementsService(req.validated.query);

  return ApiResponse(
    res,
    200,
    result,
    "Advertisements fetched successfully",
  );
});

export const saveAdvertisementDraft = asyncHandler(async (req, res) => {
  const creatives = await uploadCreatives(req.files, false, req.validated.body.category);
  const bundleSlotCreatives = await uploadBundleSlotCreatives(req.files, req.validated.body.bundleSlots);

  let advertisement;

  try {
    advertisement = await saveAdvertisementDraftService({
      advertisementId: req.validated.params?.advertisementId,
      userId: req.auth?.userId,
      payload: {
        ...req.validated.body,
        advertisementSource: getAdvertisementSourceFromRequest(req),
        creatives: Object.keys(creatives).length ? creatives : undefined,
        bundleSlots: mergeBundleSlotCreatives(
          req.validated.body.bundleSlots,
          bundleSlotCreatives,
        ),
      },
    });
  } catch (error) {
    await cleanupCreatives(creatives);
    await Promise.all(
      Object.values(bundleSlotCreatives).map((slotCreatives) =>
        cleanupCreatives(slotCreatives),
      ),
    );
    throw error;
  }

  return ApiResponse(
    res,
    req.validated.params?.advertisementId ? 200 : 201,
    advertisement,
    "Advertisement draft saved successfully",
  );
});

export const deleteDealerAdvertisementDraft = asyncHandler(async (req, res) => {
  const result = await deleteDealerAdvertisementDraftService({
    advertisementId: req.validated.params.advertisementId,
    userId: req.auth?.userId,
  });

  return ApiResponse(
    res,
    200,
    result,
    "Advertisement draft deleted successfully",
  );
});

export const submitAdvertisementDraft = asyncHandler(async (req, res) => {
  const creatives = await uploadCreatives(req.files, false, req.validated.body.category);
  const bundleSlotCreatives = await uploadBundleSlotCreatives(req.files, req.validated.body.bundleSlots);

  let advertisement;

  try {
    advertisement = await submitAdvertisementDraftService({
      advertisementId: req.validated.params.advertisementId,
      userId: req.auth?.userId,
      payload: {
        ...req.validated.body,
        advertisementSource: getAdvertisementSourceFromRequest(req),
        creatives: Object.keys(creatives).length ? creatives : undefined,
        bundleSlots: mergeBundleSlotCreatives(
          req.validated.body.bundleSlots,
          bundleSlotCreatives,
        ),
      },
    });
  } catch (error) {
    await cleanupCreatives(creatives);
    await Promise.all(
      Object.values(bundleSlotCreatives).map((slotCreatives) =>
        cleanupCreatives(slotCreatives),
      ),
    );
    throw error;
  }

  const payment =
    advertisement.paymentStatus === "PAID"
      ? null
      : await initiateAdvertisementPaymentService({
          advertisementId: advertisement._id,
          userId: req.auth.userId,
          paymentMethod: req.validated.body.paymentMethod,
          useWalletBalance: req.validated.body.useWalletBalance,
        });

  return ApiResponse(
    res,
    200,
    payment ? { advertisement, payment } : { advertisement },
    "Advertisement submitted successfully",
  );
});

export const renewAdvertisement = asyncHandler(async (req, res) => {
  const uploadedCreatives = await uploadCreatives(req.files, false, req.validated.body.category);

  let advertisement;

  try {
    advertisement = await renewAdvertisementService({
      advertisementId: req.validated.params.advertisementId,
      userId: req.auth?.userId,
      payload: {
        ...req.validated.body,
        creatives: uploadedCreatives,
      },
    });
  } catch (error) {
    await cleanupCreatives(uploadedCreatives);
    throw error;
  }

  const payment =
    advertisement.paymentStatus === "PAID"
      ? null
      : await initiateAdvertisementPaymentService({
          advertisementId: advertisement._id,
          userId: req.auth.userId,
          paymentMethod: req.validated.body.paymentMethod,
          useWalletBalance: req.validated.body.useWalletBalance,
        });

  return ApiResponse(
    res,
    201,
    payment ? { advertisement, payment } : { advertisement },
    "Advertisement renewal created successfully",
  );
});

export const getPublicAdvertisements = asyncHandler(async (req, res) => {
  const result = await getPublicAdvertisementsService(
    req.validated.query,
    resolveLanguage(req),
  );

  return ApiResponse(
    res,
    200,
    result,
    "Public advertisements fetched successfully",
  );
});

export const getUserAdvertisements = asyncHandler(async (req, res) => {
  const result = await getUserAdvertisementsService({
    userId: req.auth?.userId,
    query: req.validated?.query || req.query,
    language: resolveLanguage(req),
  });

  return ApiResponse(
    res,
    200,
    result,
    "Your advertisements fetched successfully",
  );
});

export const getDealerAdvertisementSummary = asyncHandler(async (req, res) => {
  const result = await getDealerAdvertisementSummaryService({
    userId: req.user._id,
  });

  return ApiResponse(
    res,
    200,
    result,
    "Dealer advertisements fetched successfully",
  );
});

export const getDealerAdvertisementById = asyncHandler(async (req, res) => {
  const advertisement = await getUserAdvertisementByIdService({
    advertisementId: req.validated.params.advertisementId,
    userId: req.user._id,
  });

  return ApiResponse(
    res,
    200,
    { ad: advertisement },
    "Dealer advertisement fetched successfully",
  );
});

export const getUserAdvertisementById = asyncHandler(async (req, res) => {
  const advertisement = await getUserAdvertisementByIdService({
    advertisementId: req.validated.params.advertisementId,
    userId: req.auth?.userId,
    language: resolveLanguage(req),
  });

  return ApiResponse(
    res,
    200,
    advertisement,
    "Your advertisement fetched successfully",
  );
});

export const endUserAdvertisement = asyncHandler(async (req, res) => {
  const advertisement = await endUserAdvertisementService({
    advertisementId: req.validated.params.advertisementId,
    userId: req.auth?.userId,
  });

  return ApiResponse(
    res,
    200,
    advertisement,
    "Advertisement ended successfully",
  );
});

export const renewDealerCycleAdvertisement = asyncHandler(async (req, res) => {
  const advertisement = await renewDealerCycleAdvertisementService({
    advertisementId: req.validated.params.advertisementId,
    userId: req.auth?.userId,
  });

  return ApiResponse(
    res,
    200,
    advertisement,
    "Advertisement sent for renewal review",
  );
});

export const getAdvertisementById = asyncHandler(async (req, res) => {
  const advertisement = await getAdvertisementByIdService(
    req.validated.params.advertisementId,
  );

  return ApiResponse(
    res,
    200,
    advertisement,
    "Advertisement fetched successfully",
  );
});

export const incrementAdvertisementView = asyncHandler(async (req, res) => {
  const result = await incrementAdvertisementViewService(
    req.validated.params.advertisementId,
  );

  return ApiResponse(
    res,
    200,
    result,
    "Advertisement view counted successfully",
  );
});

export const incrementAdvertisementClick = asyncHandler(async (req, res) => {
  const result = await incrementAdvertisementClickService({
    advertisementId: req.validated.params.advertisementId,
    action: req.validated.body.action,
    buyer: req.user || null,
  });

  return ApiResponse(
    res,
    200,
    result,
    "Advertisement click counted successfully",
  );
});

export const approveAdvertisement = asyncHandler(async (req, res) => {
  const advertisement = await approveAdvertisementService({
    advertisementId: req.validated.params.advertisementId,
    adminId: req.auth?.adminId,
  });

  return ApiResponse(
    res,
    200,
    advertisement,
    "Advertisement approved successfully",
  );
});

export const rejectAdvertisement = asyncHandler(async (req, res) => {
  const advertisement = await rejectAdvertisementService({
    advertisementId: req.validated.params.advertisementId,
    adminId: req.auth?.adminId,
    rejectionReason: req.validated.body?.rejectionReason,
    rejectionRemark: req.validated.body?.rejectionRemark,
  });

  return ApiResponse(
    res,
    200,
    advertisement,
    "Advertisement rejected successfully",
  );
});

export const updateAdvertisement = asyncHandler(async (req, res) => {
  const creatives = await uploadCreatives(req.files, false, req.validated.body.category);

  let advertisement;

  try {
    advertisement = await updateAdvertisementService(
      req.validated.params.advertisementId,
      {
        ...req.validated.body,
        creatives: Object.keys(creatives).length ? creatives : undefined,
      },
    );
  } catch (error) {
    await cleanupCreatives(creatives);
    throw error;
  }

  return ApiResponse(
    res,
    200,
    advertisement,
    "Advertisement updated successfully",
  );
});

export const deleteAdvertisement = asyncHandler(async (req, res) => {
  const result = await deleteAdvertisementService(
    req.validated.params.advertisementId,
  );

  return ApiResponse(
    res,
    200,
    result,
    "Advertisement deleted successfully",
  );
});
