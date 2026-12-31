export const getPublicVisibleListingMatch = (now = new Date()) => ({
  isDeleted: false,
  status: "PUBLISHED",
  isActive: true,
  isBlocked: false,
  isSold: { $ne: true },
  $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
});

export const getPublishedDealerMatch = () => ({
  status: "APPROVED",
  isPublished: true,
  isDeleted: { $ne: true },
});

export const getPublicDealerEligibilityStages = (now = new Date()) => [
  {
    $lookup: {
      from: "dealersubscriptions",
      let: { dealerId: "$_id" },
      as: "activeDealerSubscriptions",
      pipeline: [
        {
          $match: {
            $expr: { $eq: ["$dealer", "$$dealerId"] },
            isAddOn: false,
            status: "ACTIVE",
            $or: [{ endDate: null }, { endDate: { $gt: now } }],
          },
        },
        { $limit: 1 },
      ],
    },
  },
  { $match: { "activeDealerSubscriptions.0": { $exists: true }, "business.name": { $ne: "" } } },
  {
    $lookup: {
      from: "users",
      localField: "user",
      foreignField: "_id",
      as: "seller",
      pipeline: [
        { $match: { isActive: true } },
        { $project: { currentCountryIso: 1, countryIso: 1 } },
      ],
    },
  },
  { $unwind: "$seller" },
];
