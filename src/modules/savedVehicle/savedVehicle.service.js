import mongoose from "mongoose";

import ApiError from "../../utils/ApiError.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import {
  mapPublicListing,
  PUBLIC_LISTING_CARD_TRANSLATION_PATHS,
} from "../vehicleListing/vehicleListing.service.js";
import { translateDocuments } from "../translation/translation.service.js";
import Dealer from "../dealer/dealer.model.js";
import SavedVehicle from "./savedVehicle.model.js";

const MAX_SAVED_VEHICLES = 50;

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const asObjectId = (value) => new mongoose.Types.ObjectId(value);

const normalizeSearchTokens = (value = "") =>
  String(value)
    .toLowerCase()
    .trim()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap((token) => {
      const tokens = new Set([token]);

      if (token.length > 3 && token.endsWith("s")) {
        tokens.add(token.slice(0, -1));
      }

      if (token === "car") tokens.add("cars");
      if (token === "cars") tokens.add("car");
      if (token === "vehicle") tokens.add("vehicles");
      if (token === "vehicles") tokens.add("vehicle");

      return Array.from(tokens);
    });

const createSearchRegexes = (value = "") => {
  const tokens = normalizeSearchTokens(value);

  return tokens.length
    ? tokens.map((token) => new RegExp(escapeRegex(token), "i"))
    : [new RegExp(escapeRegex(value), "i")];
};

const addRangeMatch = (match, field, min, max) => {
  const range = {};

  if (min !== undefined) range.$gte = Number(min);
  if (max !== undefined) range.$lte = Number(max);

  if (Object.keys(range).length) {
    match[field] = range;
  }
};

const getPublicVisibleListingMatch = (now = new Date()) => ({
  isDeleted: false,
  status: "PUBLISHED",
  isActive: true,
  isBlocked: false,
  isSold: { $ne: true },
  $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
});

const publicListingMatch = {
  "listing.isDeleted": false,
  "listing.status": { $in: ["PUBLISHED", "EXPIRED"] },
  "listing.isBlocked": false,
};

const listingLookupStages = [
  {
    $lookup: {
      from: "vehiclelistings",
      localField: "listing",
      foreignField: "_id",
      as: "listing",
    },
  },
  { $unwind: "$listing" },
  { $match: publicListingMatch },
  {
    $lookup: {
      from: "categories",
      let: { categoryId: "$listing.category" },
      as: "categoryDetails",
      pipeline: [
        { $match: { $expr: { $eq: ["$_id", "$$categoryId"] } } },
        { $project: { name: 1, parentCategory: 1, categoryImage: 1 } },
      ],
    },
  },
  {
    $lookup: {
      from: "brands",
      let: { brandId: "$listing.vehicleInfo.brand" },
      as: "brandDetails",
      pipeline: [
        { $match: { $expr: { $eq: ["$_id", "$$brandId"] } } },
        { $project: { name: 1, brandLogo: 1 } },
      ],
    },
  },
  {
    $lookup: {
      from: "catalogmodels",
      let: { modelId: "$listing.vehicleInfo.catalogModel" },
      as: "modelDetails",
      pipeline: [
        { $match: { $expr: { $eq: ["$_id", "$$modelId"] } } },
        { $project: { name: 1 } },
      ],
    },
  },
  {
    $lookup: {
      from: "users",
      let: { ownerId: "$listing.owner" },
      as: "ownerDetails",
      pipeline: [
        {
          $match: {
            $expr: { $eq: ["$_id", "$$ownerId"] },
            isActive: true,
          },
        },
        { $project: { fullName: 1, accountType: 1, dealerProfile: 1 } },
      ],
    },
  },
  { $unwind: { path: "$categoryDetails", preserveNullAndEmptyArrays: true } },
  { $unwind: { path: "$brandDetails", preserveNullAndEmptyArrays: true } },
  { $unwind: { path: "$modelDetails", preserveNullAndEmptyArrays: true } },
  { $unwind: { path: "$ownerDetails", preserveNullAndEmptyArrays: true } },
  {
    $lookup: {
      from: Dealer.collection.name,
      let: { ownerUserId: "$ownerDetails._id" },
      as: "publicDealerDetails",
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ["$user", "$$ownerUserId"] },
                { $eq: ["$status", "APPROVED"] },
                { $eq: ["$isPublished", true] },
              ],
            },
          },
        },
        { $sort: { updatedAt: -1, createdAt: -1 } },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
    },
  },
  {
    $set: {
      "listing.category": "$categoryDetails",
      "listing.vehicleInfo.brand": "$brandDetails",
      "listing.vehicleInfo.catalogModel": "$modelDetails",
      "listing.owner": {
        $mergeObjects: [
          "$ownerDetails",
          {
            publicDealerId: { $first: "$publicDealerDetails._id" },
          },
        ],
      },
      "listing.isSaved": true,
      "listing.savedAt": "$createdAt",
    },
  },
];

export const saveVehicleService = async (userId, listingId) => {
  const listingObjectId = asObjectId(listingId);

  const listingExists = await VehicleListing.exists({
    _id: listingObjectId,
    ...getPublicVisibleListingMatch(),
  });

  if (!listingExists) {
    throw ApiError(404, "Listing not found");
  }

  const existing = await SavedVehicle.findOne({
    user: userId,
    listing: listingObjectId,
  }).lean();

  if (existing) {
    return { listingId, isSaved: true, alreadySaved: true };
  }

  const savedCount = await SavedVehicle.countDocuments({ user: userId });

  if (savedCount >= MAX_SAVED_VEHICLES) {
    throw ApiError(400, "You can save up to 50 vehicles only");
  }

  await SavedVehicle.create({
    user: userId,
    listing: listingObjectId,
  });

  return { listingId, isSaved: true, alreadySaved: false };
};

export const removeSavedVehicleService = async (userId, listingId) => {
  await SavedVehicle.deleteOne({
    user: userId,
    listing: asObjectId(listingId),
  });

  return { listingId, isSaved: false };
};

export const getSavedVehicleStatusService = async (userId, listingId) => {
  const listingObjectId = asObjectId(listingId);
  const saved = await SavedVehicle.exists({
    user: userId,
    listing: listingObjectId,
  });

  return {
    listingId,
    isSaved: Boolean(saved),
  };
};

export const getSavedVehicleStatusesService = async (userId, listingIds = []) => {
  const uniqueListingIds = Array.from(new Set(listingIds.map((id) => String(id))));
  const listingObjectIds = uniqueListingIds.map(asObjectId);
  const savedRows = await SavedVehicle.find({
    user: userId,
    listing: { $in: listingObjectIds },
  })
    .select("listing")
    .lean();
  const savedIds = new Set(savedRows.map((row) => String(row.listing)));

  return {
    items: uniqueListingIds.map((listingId) => ({
      listingId,
      isSaved: savedIds.has(listingId),
    })),
  };
};

export const getSavedVehiclesService = async (userId, query, language = "en") => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 12;
  const skip = (page - 1) * limit;
  const postLookupMatches = [];

  const listingMatch = {};
  addRangeMatch(listingMatch, "listing.pricing.price", query.minPrice, query.maxPrice);
  addRangeMatch(
    listingMatch,
    "listing.vehicleInfo.manufacturingYear",
    query.minYear,
    query.maxYear,
  );
  addRangeMatch(listingMatch, "listing.vehicleInfo.mileage", query.minMileage, query.maxMileage);

  if (query.listingType) {
    listingMatch["listing.listingType"] = query.listingType.toUpperCase();
  }

  if (query.condition) {
    listingMatch["listing.condition"] = query.condition.toUpperCase();
  }

  if (query.fuelType) {
    listingMatch["listing.vehicleInfo.fuelType"] = new RegExp(escapeRegex(query.fuelType), "i");
  }

  if (query.transmission) {
    listingMatch["listing.vehicleInfo.transmission"] = new RegExp(
      escapeRegex(query.transmission),
      "i",
    );
  }

  if (Object.keys(listingMatch).length) {
    postLookupMatches.push(listingMatch);
  }

  if (query.category) {
    const categoryRegex = new RegExp(escapeRegex(query.category), "i");
    postLookupMatches.push({
      $or: [
        { "listing.category.name": categoryRegex },
        { "listing.category.parentCategory": categoryRegex },
      ],
    });
  }

  if (query.brand) {
    if (mongoose.Types.ObjectId.isValid(query.brand)) {
      postLookupMatches.push({
        "listing.vehicleInfo.brand._id": asObjectId(query.brand),
      });
    } else {
      postLookupMatches.push({
        "listing.vehicleInfo.brand.name": new RegExp(escapeRegex(query.brand), "i"),
      });
    }
  }

  if (query.search) {
    const searchRegexes = createSearchRegexes(query.search);
    postLookupMatches.push({
      $or: searchRegexes.flatMap((searchRegex) => [
        { "listing.vehicleInfo.title": searchRegex },
        { "listing.category.name": searchRegex },
        { "listing.listingType": searchRegex },
        { "listing.listingId": searchRegex },
        { "listing.location.city": searchRegex },
        { "listing.location.country": searchRegex },
        { "listing.vehicleInfo.brand.name": searchRegex },
        { "listing.vehicleInfo.catalogModel.name": searchRegex },
        { "listing.owner.fullName": searchRegex },
        { "listing.owner.dealerProfile.businessName": searchRegex },
      ]),
    });
  }

  const pipeline = [
    { $match: { user: asObjectId(userId) } },
    ...listingLookupStages,
    ...(postLookupMatches.length ? [{ $match: { $and: postLookupMatches } }] : []),
    { $sort: { createdAt: -1 } },
    {
      $facet: {
        metadata: [{ $count: "total" }],
        items: [{ $skip: skip }, { $limit: limit }],
      },
    },
  ];

  const [aggregateResult = {}] = await SavedVehicle.aggregate(pipeline);
  const items = aggregateResult.items || [];
  const totalItems = aggregateResult.metadata?.[0]?.total || 0;
  const mappedItems = items.map((item) => ({
    ...mapPublicListing(item.listing),
    isSaved: true,
    savedAt: item.createdAt,
  }));

  await translateDocuments({
    documents: mappedItems,
    model: VehicleListing,
    language,
    paths: PUBLIC_LISTING_CARD_TRANSLATION_PATHS,
  });

  return {
    items: mappedItems,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
      hasNextPage: page * limit < totalItems,
      hasPreviousPage: page > 1,
    },
  };
};
