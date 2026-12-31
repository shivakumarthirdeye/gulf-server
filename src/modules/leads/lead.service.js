import mongoose from "mongoose";
import Dealer from "../dealer/dealer.model.js";
import User from "../user/user.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import Brand from "../catalog/models/brand.model.js";
import CatalogModel from "../catalog/models/catalogModel.model.js";
import Lead from "./lead.model.js";
import ApiError from "../../utils/ApiError.js";
import {
  notifySafely,
  sendLeadNotification,
} from "../notifications/notification.service.js";
import { translateDocuments } from "../translation/translation.service.js";
import { applyCountryIsoMatch } from "../../utils/adminCountryFilter.js";

const USER_LEAD_TRANSLATION_PATHS = [
  "message",
  "city",
  "vehicleTitle",
  "advertisementName",
  "businessName",
];

const LEAD_SERVICE_COUNTRIES = [
  {
    iso2: "BH",
    code: "+973",
    cities: ["Capital Governorate", "Muharraq Governorate", "Northern Governorate", "Southern Governorate"],
  },
  {
    iso2: "SA",
    code: "+966",
    cities: ["Riyadh", "Makkah", "Madinah", "Eastern Province", "Al Qassim", "Asir", "Tabuk", "Ha'il", "Northern Borders", "Jazan", "Najran", "Al Bahah", "Al Jouf"],
  },
  {
    iso2: "AE",
    code: "+971",
    cities: ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"],
  },
  {
    iso2: "KW",
    code: "+965",
    cities: ["Al Asimah", "Hawalli", "Farwaniya", "Ahmadi", "Jahra", "Mubarak Al Kabeer"],
  },
  {
    iso2: "OM",
    code: "+968",
    cities: ["Muscat", "Dhofar", "Musandam", "Al Buraimi", "Al Dakhiliyah", "North Al Batinah", "South Al Batinah", "North Al Sharqiyah", "South Al Sharqiyah", "Al Dhahirah", "Al Wusta"],
  },
  {
    iso2: "QA",
    code: "+974",
    cities: ["Doha", "Al Rayyan", "Al Wakrah", "Al Khor", "Al Daayen", "Umm Salal", "Al Shamal", "Al Shahaniya"],
  },
];

const isSupportedLeadCity = (countryIso, city) => {
  const country = LEAD_SERVICE_COUNTRIES.find((item) => item.iso2 === countryIso);

  return Boolean(country?.cities.includes(city));
};

const getLeadCountryCode = (countryIso) =>
  LEAD_SERVICE_COUNTRIES.find((item) => item.iso2 === countryIso)?.code || "";

const isDuplicateKeyError = (error) => error?.code === 11000;

const escapeRegex = (value = "") => {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

const getPublicVisibleListingMatch = (now = new Date()) => ({
  status: "PUBLISHED",
  isActive: true,
  isBlocked: false,
  isDeleted: false,
  isSold: { $ne: true },
  $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
});

const getVehicleTitle = (listing = {}) => {
  const info = listing.vehicleInfo || {};
  const brand = info.brand?.name || "";
  const model = info.catalogModel?.name || "";

  return (
    info.title ||
    [info.manufacturingYear, brand, model, info.variantTrim].filter(Boolean).join(" ") ||
    "Listing"
  );
};

const mapLead = (lead) => {
  const listing = lead.listingId || {};
  const isAdvertisementLead = lead.inquiryType === "advertisement";
  const isSellerProfileLead =
    lead.inquiryType === "seller_profile" || (!isAdvertisementLead && !listing?._id);

  return {
    _id: lead._id,
    inquiryType: lead.inquiryType || "listing",
    contactMethod: lead.contactMethod || "",
    advertisementId: lead.advertisementId || null,
    advertisementName: lead.advertisementName || "",
    businessName: lead.businessName || "",
    customerName: lead.name,
    customerPhone: lead.phone,
    mobileNumber: lead.phone,
    email: lead.email || "",
    city: lead.city || "",
    message: lead.message || "Is it available?",
    status: lead.status,
    createdAt: lead.createdAt,
    listingId: listing._id || null,
    listingCode: listing.listingId,
    listingCreatedByAdmin: Boolean(listing.createdByAdmin),
    seller: lead.sellerId || null,
    dealer: lead.dealerId || null,
    vehicleTitle: isAdvertisementLead
      ? lead.advertisementName || "Advertisement enquiry"
      : isSellerProfileLead
        ? "Seller profile enquiry"
        : getVehicleTitle(listing),
    vehicle: listing?._id ? listing : null,
  };
};

const populateLeadQuery = (query) =>
  query
    .populate({
      path: "listingId",
      select: "listingId listingType pricing location media vehicleInfo brand catalogModel viewCount status isActive isSold isBlocked expiresAt createdAt",
      populate: [
        { path: "vehicleInfo.brand", select: "name brandLogo" },
        { path: "vehicleInfo.catalogModel", select: "name" },
      ],
    })
    .populate("sellerId", "fullName name email phone accountType")
    .populate({
      path: "dealerId",
      select: "business user location status",
      populate: { path: "user", select: "fullName name email phone" },
    })
    .populate("buyerId", "fullName email phone countryCode profileImage");

const getLeadList = async (filter, query = {}, language = "en") => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 50;
  const skip = (page - 1) * limit;
  const search = query.search?.trim();
  const resolvedFilter = { ...filter };

  if (query.listingId && mongoose.Types.ObjectId.isValid(query.listingId)) {
    resolvedFilter.listingId = new mongoose.Types.ObjectId(query.listingId);
  }

  if (search) {
    const searchRegex = { $regex: escapeRegex(search), $options: "i" };
    resolvedFilter.$or = [
      { name: searchRegex },
      { phone: searchRegex },
      { email: searchRegex },
      { message: searchRegex },
      { advertisementName: searchRegex },
      { businessName: searchRegex },
    ];
  }

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [result = {}] = await Lead.aggregate([
    { $match: resolvedFilter },
    {
      $facet: {
        leads: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: VehicleListing.collection.name,
              localField: "listingId",
              foreignField: "_id",
              as: "listing",
              pipeline: [
                {
                  $project: {
                    listingId: 1,
                    listingType: 1,
                    createdByAdmin: 1,
                    status: 1,
                    isActive: 1,
                    isSold: 1,
                    isBlocked: 1,
                    expiresAt: 1,
                    pricing: { price: "$pricing.price" },
                    location: {
                      country: "$location.country",
                      city: "$location.city",
                    },
                    media: {
                      featuredImage: "$media.featuredImage",
                    },
                    vehicleInfo: {
                      title: "$vehicleInfo.title",
                      manufacturingYear: "$vehicleInfo.manufacturingYear",
                      variantTrim: "$vehicleInfo.variantTrim",
                      brand: "$vehicleInfo.brand",
                      catalogModel: "$vehicleInfo.catalogModel",
                    },
                    viewCount: 1,
                    createdAt: 1,
                  },
                },
              ],
            },
          },
          { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
          {
            $lookup: {
              from: Brand.collection.name,
              localField: "listing.vehicleInfo.brand",
              foreignField: "_id",
              as: "brand",
              pipeline: [{ $project: { name: 1, brandLogo: 1 } }],
            },
          },
          {
            $lookup: {
              from: CatalogModel.collection.name,
              localField: "listing.vehicleInfo.catalogModel",
              foreignField: "_id",
              as: "catalogModel",
              pipeline: [{ $project: { name: 1 } }],
            },
          },
          { $unwind: { path: "$brand", preserveNullAndEmptyArrays: true } },
          { $unwind: { path: "$catalogModel", preserveNullAndEmptyArrays: true } },
          {
            $set: {
              "listing.vehicleInfo.brand": "$brand",
              "listing.vehicleInfo.catalogModel": "$catalogModel",
            },
          },
          {
            $lookup: {
              from: User.collection.name,
              localField: "sellerId",
              foreignField: "_id",
              as: "seller",
              pipeline: [
                { $project: { fullName: 1, name: 1, email: 1, phone: 1, accountType: 1 } },
              ],
            },
          },
          {
            $lookup: {
              from: Dealer.collection.name,
              localField: "dealerId",
              foreignField: "_id",
              as: "dealer",
              pipeline: [
                {
                  $project: {
                    business: 1,
                    user: 1,
                    location: 1,
                    status: 1,
                  },
                },
              ],
            },
          },
          {
            $lookup: {
              from: User.collection.name,
              localField: "buyerId",
              foreignField: "_id",
              as: "buyer",
              pipeline: [
                { $project: { fullName: 1, email: 1, phone: 1, countryCode: 1, profileImage: 1 } },
              ],
            },
          },
          { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
          { $unwind: { path: "$dealer", preserveNullAndEmptyArrays: true } },
          { $unwind: { path: "$buyer", preserveNullAndEmptyArrays: true } },
          {
            $project: {
              inquiryType: { $ifNull: ["$inquiryType", "listing"] },
              contactMethod: { $ifNull: ["$contactMethod", ""] },
              advertisementId: { $ifNull: ["$advertisementId", null] },
              advertisementName: { $ifNull: ["$advertisementName", ""] },
              businessName: { $ifNull: ["$businessName", ""] },
              customerName: "$name",
              customerPhone: "$phone",
              mobileNumber: "$phone",
              email: { $ifNull: ["$email", ""] },
              city: { $ifNull: ["$city", ""] },
              message: { $ifNull: ["$message", "Is it available?"] },
              translations: 1,
              status: 1,
              createdAt: 1,
              listingId: { $ifNull: ["$listing._id", null] },
              listingCode: "$listing.listingId",
              listingCreatedByAdmin: { $toBool: "$listing.createdByAdmin" },
              seller: "$seller",
              dealer: "$dealer",
              buyer: "$buyer",
              vehicleTitle: {
                $cond: [
                  { $eq: ["$inquiryType", "advertisement"] },
                  { $ifNull: ["$advertisementName", "Advertisement enquiry"] },
                  {
                    $cond: [
                      {
                        $or: [
                          { $eq: ["$inquiryType", "seller_profile"] },
                          { $not: ["$listing._id"] },
                        ],
                      },
                      "Seller profile enquiry",
                      {
                        $ifNull: [
                          "$listing.vehicleInfo.title",
                          {
                            $trim: {
                              input: {
                                $concat: [
                                  { $ifNull: ["$brand.name", ""] },
                                  " ",
                                  { $ifNull: ["$catalogModel.name", ""] },
                                ],
                              },
                            },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
              vehicle: {
                $cond: [
                  { $ifNull: ["$listing._id", false] },
                  "$listing",
                  null,
                ],
              },
            },
          },
        ],
        total: [{ $count: "count" }],
        today: [
          { $match: { createdAt: { $gte: todayStart } } },
          { $count: "count" },
        ],
      },
    },
  ]);
  const leads = result.leads || [];
  const totalCount = result.total?.[0]?.count || 0;
  const newTodayCount = result.today?.[0]?.count || 0;

  await translateDocuments({
    documents: leads,
    model: Lead,
    language,
    paths: USER_LEAD_TRANSLATION_PATHS,
  });

  return {
    leads,
    totalCount,
    newTodayCount,
    pagination: {
      page,
      limit,
      totalItems: totalCount,
      totalPages: Math.ceil(totalCount / limit),
    },
  };
};

export const createLeadService = async (buyer, listingId, payload) => {
  const listing = await VehicleListing.findOne({
    _id: listingId,
    ...getPublicVisibleListingMatch(),
  }).select("owner createdByAdmin vehicleInfo");

  if (!listing) {
    throw ApiError(404, "Listing not found");
  }

  if (!listing.owner && !listing.createdByAdmin) {
    throw ApiError(400, "This listing does not accept enquiries yet");
  }

  if (buyer?._id && listing.owner && String(listing.owner) === String(buyer._id)) {
    throw ApiError(400, "You cannot enquire on your own listing");
  }

  const dealer = listing.owner
    ? await Dealer.findOne({ user: listing.owner }).select("_id")
    : null;
  const selectedCity = payload.city.trim();

  if (!isSupportedLeadCity(payload.countryIso, selectedCity)) {
    throw ApiError(400, "Please select a supported city");
  }

  if (payload.countryCode !== getLeadCountryCode(payload.countryIso)) {
    throw ApiError(400, "Country code does not match selected city");
  }

  const leadPayload = {
    sellerId: listing.owner || null,
    dealerId: dealer?._id || null,
    listingId: listing._id,
    name: payload.name,
    phone: `${payload.countryCode} ${payload.phone}`.trim(),
    email: payload.email || buyer?.email || "",
    countryIso: payload.countryIso,
    countryCode: payload.countryCode,
    city: selectedCity,
    message: payload.message || "Is it available?",
    status: "new",
  };

  if (buyer?._id) {
    leadPayload.buyerId = buyer._id;
  }

  if (!buyer?._id) {
    let lead;

    try {
      lead = await Lead.create(leadPayload);
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }

      lead = await Lead.create({
        ...leadPayload,
        buyerId: new mongoose.Types.ObjectId(),
      });
    }

    await notifySafely(
      () => sendLeadNotification({ leadId: lead._id }),
      "notification:leads:created"
    );

    return mapLead(await populateLeadQuery(Lead.findById(lead._id)).lean());
  }

  let lead;

  try {
    lead = await Lead.findOneAndUpdate(
      {
        buyerId: buyer._id,
        listingId: listing._id,
      },
      {
        $set: leadPayload,
      },
      {
        returnDocument: "after",
        upsert: true,
        setDefaultsOnInsert: true,
      },
    );
  } catch (error) {
    if (!isDuplicateKeyError(error)) {
      throw error;
    }

    lead = await Lead.findOneAndUpdate(
      {
        buyerId: buyer._id,
        listingId: listing._id,
      },
      {
        $set: leadPayload,
      },
      { returnDocument: "after" },
    );

    if (!lead) {
      throw error;
    }
  }

  await notifySafely(
    () => sendLeadNotification({ leadId: lead._id }),
    "notification:leads:upserted"
  );

  return mapLead(await populateLeadQuery(Lead.findById(lead._id)).lean());
};

export const getSentLeadsService = (buyer, query, language = "en") => {
  const buyerId = buyer?._id || buyer;
  const phoneValues = [
    buyer?.phone,
    [buyer?.countryCode, buyer?.phone].filter(Boolean).join(" ").trim(),
  ].filter(Boolean);
  const emailValues = [buyer?.email].filter(Boolean);
  const sentFilter = {
    $or: [
      { buyerId },
      ...emailValues.map((email) => ({ email })),
      ...phoneValues.map((phone) => ({ phone })),
    ],
  };

  return getLeadList(sentFilter, query, language);
};

export const getReceivedLeadsService = (sellerId, query, language = "en") =>
  getLeadList({ sellerId }, query, language);

export const getDealerLeadsService = async (userId, query) => {
  const dealer = await Dealer.findOne({ user: userId }).select("_id");

  if (!dealer) {
    return getLeadList({ sellerId: userId }, query);
  }

  return getLeadList({ $or: [{ dealerId: dealer._id }, { sellerId: userId }] }, query);
};

export const countDealerLeadsService = async (userId) => {
  const dealer = await Dealer.findOne({ user: userId }).select("_id");
  const filter = dealer
    ? { $or: [{ dealerId: dealer._id }, { sellerId: userId }] }
    : { sellerId: userId };

  return Lead.countDocuments(filter);
};

export const createSellerLeadService = async (buyer, sellerId, payload) => {
  const seller = await User.findOne({
    _id: sellerId,
    isActive: true,
  }).select("_id accountType");

  if (!seller) {
    throw ApiError(404, "Seller not found");
  }

  if (buyer?._id && String(seller._id) === String(buyer._id)) {
    throw ApiError(400, "You cannot enquire on your own seller profile");
  }

  const dealer = await Dealer.findOne({ user: seller._id }).select("_id");
  const selectedCity = payload.city.trim();

  if (!isSupportedLeadCity(payload.countryIso, selectedCity)) {
    throw ApiError(400, "Please select a supported city");
  }

  if (payload.countryCode !== getLeadCountryCode(payload.countryIso)) {
    throw ApiError(400, "Country code does not match selected city");
  }

  const leadPayload = {
    sellerId: seller._id,
    dealerId: dealer?._id || null,
    listingId: null,
    inquiryType: "seller_profile",
    name: payload.name,
    phone: `${payload.countryCode} ${payload.phone}`.trim(),
    email: payload.email || buyer?.email || "",
    countryIso: payload.countryIso,
    countryCode: payload.countryCode,
    city: selectedCity,
    message: payload.message || "I want to know more about your listings.",
    status: "new",
  };

  if (buyer?._id) {
    leadPayload.buyerId = buyer._id;
  }

  const lead = await Lead.create(leadPayload);

  await notifySafely(
    () => sendLeadNotification({ leadId: lead._id }),
    "notification:leads:seller-profile"
  );

  return mapLead(await populateLeadQuery(Lead.findById(lead._id)).lean());
};

export const getAdminListingLeadsService = async (query = {}) => {
  const page = Number(query.page) || 1;
  const limit = Number(query.limit) || 50;
  const skip = (page - 1) * limit;
  const search = query.search?.trim();
  const leadMatch = {};
  applyCountryIsoMatch(leadMatch, query.country);

  if (query.listingId && mongoose.Types.ObjectId.isValid(query.listingId)) {
    leadMatch.listingId = new mongoose.Types.ObjectId(query.listingId);
  }

  if (search) {
    const searchRegex = { $regex: escapeRegex(search), $options: "i" };
    leadMatch.$or = [
      { name: searchRegex },
      { phone: searchRegex },
      { email: searchRegex },
      { message: searchRegex },
      { advertisementName: searchRegex },
      { businessName: searchRegex },
    ];
  }

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [result = {}] = await Lead.aggregate([
    { $match: leadMatch },
    {
      $lookup: {
        from: VehicleListing.collection.name,
        localField: "listingId",
        foreignField: "_id",
        as: "listing",
        pipeline: [
          {
            $project: {
              listingId: 1,
              createdByAdmin: 1,
              vehicleInfo: {
                title: "$vehicleInfo.title",
                manufacturingYear: "$vehicleInfo.manufacturingYear",
                variantTrim: "$vehicleInfo.variantTrim",
              },
            },
          },
        ],
      },
    },
    { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
    {
      $match: {
        $or: [
          { "listing.createdByAdmin": true },
          { inquiryType: "seller_profile" },
          { inquiryType: "advertisement" },
        ],
      },
    },
    {
      $facet: {
        leads: [
          { $sort: { createdAt: -1 } },
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              inquiryType: { $ifNull: ["$inquiryType", "listing"] },
              contactMethod: { $ifNull: ["$contactMethod", ""] },
              advertisementId: { $ifNull: ["$advertisementId", null] },
              advertisementName: { $ifNull: ["$advertisementName", ""] },
              businessName: { $ifNull: ["$businessName", ""] },
              customerName: "$name",
              customerPhone: "$phone",
              mobileNumber: "$phone",
              email: { $ifNull: ["$email", ""] },
              city: { $ifNull: ["$city", ""] },
              message: { $ifNull: ["$message", "Is it available?"] },
              status: 1,
              createdAt: 1,
              listingId: { $ifNull: ["$listing._id", null] },
              listingCode: "$listing.listingId",
              listingCreatedByAdmin: { $toBool: "$listing.createdByAdmin" },
              vehicleTitle: {
                $cond: [
                  { $eq: ["$inquiryType", "advertisement"] },
                  { $ifNull: ["$advertisementName", "Advertisement enquiry"] },
                  {
                    $cond: [
                      { $eq: ["$inquiryType", "seller_profile"] },
                      "Seller profile enquiry",
                      { $ifNull: ["$listing.vehicleInfo.title", "Listing"] },
                    ],
                  },
                ],
              },
              vehicle: {
                $cond: [
                  { $ifNull: ["$listing._id", false] },
                  "$listing",
                  null,
                ],
              },
            },
          },
        ],
        total: [{ $count: "count" }],
        today: [
          { $match: { createdAt: { $gte: todayStart } } },
          { $count: "count" },
        ],
      },
    },
  ]);

  const leads = result.leads || [];
  const totalCount = result.total?.[0]?.count || 0;
  const newTodayCount = result.today?.[0]?.count || 0;

  return {
    leads,
    totalCount,
    newTodayCount,
    pagination: {
      page,
      limit,
      totalItems: totalCount,
      totalPages: Math.ceil(totalCount / limit),
    },
  };
};

export const getAdminLeadAnalyticsService = async (query = {}) => {
  const leadMatch = applyCountryIsoMatch({}, query.country);

  const [summary = {}] = await Lead.aggregate([
    { $match: leadMatch },
    {
      $lookup: {
        from: "vehiclelistings",
        localField: "listingId",
        foreignField: "_id",
        as: "listing",
      },
    },
    { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
    {
      $group: {
        _id: {
          listingId: "$listingId",
          advertisementId: "$advertisementId",
          inquiryType: "$inquiryType",
          contactMethod: "$contactMethod",
          dealerId: "$dealerId",
          sellerId: "$sellerId",
          createdByAdmin: "$listing.createdByAdmin",
        },
        leadCount: { $sum: 1 },
        newLeadCount: {
          $sum: { $cond: [{ $eq: ["$status", "new"] }, 1, 0] },
        },
        lastLeadAt: { $max: "$createdAt" },
        vehicleTitle: { $first: "$listing.vehicleInfo.title" },
        advertisementName: { $first: "$advertisementName" },
        businessName: { $first: "$businessName" },
        listingCode: { $first: "$listing.listingId" },
        listingCreatedAt: { $first: "$listing.createdAt" },
      },
    },
    { $sort: { leadCount: -1, lastLeadAt: -1 } },
    {
      $facet: {
        listings: [{ $limit: 100 }],
        totals: [
          {
            $group: {
              _id: null,
              totalLeads: { $sum: "$leadCount" },
              adminListingLeads: {
                $sum: {
                  $cond: [{ $eq: ["$_id.createdByAdmin", true] }, "$leadCount", 0],
                },
              },
              dealerListingLeads: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $ne: ["$_id.inquiryType", "seller_profile"] },
                        { $ne: ["$_id.inquiryType", "advertisement"] },
                        { $ne: ["$_id.createdByAdmin", true] },
                      ],
                    },
                    "$leadCount",
                    0,
                  ],
                },
              },
              advertisementLeads: {
                $sum: {
                  $cond: [{ $eq: ["$_id.inquiryType", "advertisement"] }, "$leadCount", 0],
                },
              },
              totalListingsWithLeads: { $sum: 1 },
            },
          },
        ],
      },
    },
  ]);

  const ownerIds = [
    ...new Set(
      (summary.listings || [])
        .flatMap((item) => [item._id.sellerId, item._id.dealerId])
        .filter(Boolean)
        .map(String),
    ),
  ];

  const [users, dealers] = await Promise.all([
    User.find({ _id: { $in: ownerIds } }).select("fullName name email phone accountType").lean(),
    Dealer.find({ _id: { $in: ownerIds } }).select("business user location status").populate("user", "fullName name email phone").lean(),
  ]);
  const usersById = new Map(users.map((user) => [String(user._id), user]));
  const dealersById = new Map(dealers.map((dealer) => [String(dealer._id), dealer]));

  const listings = (summary.listings || []).map((item) => {
    const dealer = item._id.dealerId
      ? dealersById.get(String(item._id.dealerId))
      : null;
    const seller = item._id.sellerId
      ? usersById.get(String(item._id.sellerId))
      : null;

    return {
      listingId: item._id.listingId,
      advertisementId: item._id.advertisementId,
      listingCode: item.listingCode,
      inquiryType: item._id.inquiryType || "listing",
      contactMethod: item._id.contactMethod || "",
      advertisementName: item.advertisementName || "",
      businessName: item.businessName || "",
      vehicleTitle:
        item._id.inquiryType === "advertisement"
          ? item.advertisementName || "Advertisement enquiry"
          : item._id.inquiryType === "seller_profile"
          ? "Seller profile enquiry"
          : item.vehicleTitle || "Listing",
      createdByAdmin: Boolean(item._id.createdByAdmin),
      leadCount: item.leadCount,
      newLeadCount: item.newLeadCount,
      lastLeadAt: item.lastLeadAt,
      listingCreatedAt: item.listingCreatedAt,
      dealer,
      seller,
    };
  });

  return {
    totals: summary.totals?.[0] || {
      totalLeads: 0,
      adminListingLeads: 0,
      dealerListingLeads: 0,
      advertisementLeads: 0,
      totalListingsWithLeads: 0,
    },
    listings,
  };
};
