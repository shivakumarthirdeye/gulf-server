import Advertisement from "../advertisement/advertisement.model.js";
import Dealer from "../dealer/dealer.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";

export const ADMIN_USER_TYPES = ["CUSTOMER", "VENDOR", "DEALER", "ADMIN"];

export const normalizeAdminUserTypeFilter = (value = "") => {
  const normalized = String(value || "").trim().toUpperCase();

  if (normalized === "BUYER") return "CUSTOMER";
  if (["INDIVIDUAL_SELLER", "INDIVIDUAL_USER"].includes(normalized)) {
    return "VENDOR";
  }

  return ADMIN_USER_TYPES.includes(normalized) ? normalized : "";
};

export const adminUserTypeLookupStages = () => [
  {
    $lookup: {
      from: Dealer.collection.name,
      let: { userId: "$_id" },
      pipeline: [
        {
          $match: {
            $expr: { $eq: ["$user", "$$userId"] },
            isDeleted: { $ne: true },
            status: "APPROVED",
          },
        },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: "adminDealerProfiles",
    },
  },
  {
    $lookup: {
      from: VehicleListing.collection.name,
      let: { userId: "$_id" },
      pipeline: [
        {
          $match: {
            $expr: { $eq: ["$owner", "$$userId"] },
            isDeleted: { $ne: true },
          },
        },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: "adminUserListings",
    },
  },
  {
    $lookup: {
      from: Advertisement.collection.name,
      let: { userId: "$_id" },
      pipeline: [
        {
          $match: {
            $expr: { $eq: ["$createdByUser", "$$userId"] },
            isDeleted: { $ne: true },
          },
        },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: "adminUserAdvertisements",
    },
  },
  {
    $addFields: {
      adminDealerProfileCount: { $size: "$adminDealerProfiles" },
      adminListingCount: { $size: "$adminUserListings" },
      adminAdvertisementCount: { $size: "$adminUserAdvertisements" },
    },
  },
  {
    $addFields: {
      adminUserType: {
        $switch: {
          branches: [
            {
              case: { $gt: ["$adminDealerProfileCount", 0] },
              then: "DEALER",
            },
            {
              case: {
                $gt: [
                  {
                    $add: [
                      "$adminListingCount",
                      "$adminAdvertisementCount",
                    ],
                  },
                  0,
                ],
              },
              then: "VENDOR",
            },
          ],
          default: "CUSTOMER",
        },
      },
    },
  },
];

export const getAdminUserTypeForUser = async (userId) => {
  if (!userId) return "CUSTOMER";

  const [hasDealerProfile, hasListing, hasAdvertisement] = await Promise.all([
    Dealer.exists({
      user: userId,
      isDeleted: { $ne: true },
      status: "APPROVED",
    }),
    VehicleListing.exists({
      owner: userId,
      isDeleted: { $ne: true },
    }),
    Advertisement.exists({
      createdByUser: userId,
      isDeleted: { $ne: true },
    }),
  ]);

  if (hasDealerProfile) return "DEALER";
  if (hasListing || hasAdvertisement) return "VENDOR";
  return "CUSTOMER";
};
