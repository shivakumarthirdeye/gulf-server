import mongoose from "mongoose";
import { getCountryCallingCode } from "libphonenumber-js";

import ApiError from "../../utils/ApiError.js";
import User from "./user.model.js";
import {
  countrySwitchBranches,
  escapeRegex,
  serializeUser,
} from "../../utils/user.utils.js";
import {
  applyCountryIsoMatch,
  getNormalizedAdminCountry,
} from "../../utils/adminCountryFilter.js";
import {
  MIDDLE_EAST_COUNTRIES,
  MOBILE_NATIONAL_LENGTHS,
} from "../../../constant/user.constants.js";
import { deleteFile } from "../../utils/storage.service.js";
import Advertisement from "../advertisement/advertisement.model.js";
import Dealer from "../dealer/dealer.model.js";
import DealerSubscription from "../dealerSubscription/dealerSubscription.model.js";
import Lead from "../leads/lead.model.js";
import Notification from "../notifications/notification.model.js";
import NotificationToken from "../notifications/notificationToken.model.js";
import { PaymentIntent } from "../payment/payment.model.js";
import { PAYMENT_STATUSES } from "../payment/payment.constants.js";
import SavedVehicle from "../savedVehicle/savedVehicle.model.js";
import UserSubscription from "../userSubscription/userSubscription.model.js";
import VehicleListing, {
  LISTING_SOURCES,
  ViewLog,
} from "../vehicleListing/vehicleListing.model.js";
import {
  Wallet,
  WalletTransaction,
  WalletWithdrawalRequest,
} from "../wallet/wallet.model.js";
import {
  adminUserTypeLookupStages,
  getAdminUserTypeForUser,
  normalizeAdminUserTypeFilter,
} from "./adminUserType.service.js";

const PROFILE_SERVICE_COUNTRIES = [
  {
    name: "Bahrain",
    iso2: "BH",
    cities: ["Capital Governorate", "Muharraq Governorate", "Northern Governorate", "Southern Governorate"],
  },
  {
    name: "Saudi Arabia",
    iso2: "SA",
    cities: ["Riyadh", "Makkah", "Madinah", "Eastern Province", "Al Qassim", "Asir", "Tabuk", "Ha'il", "Northern Borders", "Jazan", "Najran", "Al Bahah", "Al Jouf"],
  },
  {
    name: "United Arab Emirates",
    iso2: "AE",
    cities: ["Abu Dhabi", "Dubai", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"],
  },
  {
    name: "Kuwait",
    iso2: "KW",
    cities: ["Al Asimah", "Hawalli", "Farwaniya", "Ahmadi", "Jahra", "Mubarak Al Kabeer"],
  },
  {
    name: "Oman",
    iso2: "OM",
    cities: ["Muscat", "Dhofar", "Musandam", "Al Buraimi", "Al Dakhiliyah", "North Al Batinah", "South Al Batinah", "North Al Sharqiyah", "South Al Sharqiyah", "Al Dhahirah", "Al Wusta"],
  },
  {
    name: "Qatar",
    iso2: "QA",
    cities: ["Doha", "Al Rayyan", "Al Wakrah", "Al Khor", "Al Daayen", "Umm Salal", "Al Shamal", "Al Shahaniya"],
  },
];

const normalizePhone = (phone, countryIso) => {
  const normalizedPhone = String(phone || "").replace(/\D/g, "");
  const expectedLength = MOBILE_NATIONAL_LENGTHS[countryIso];

  if (!expectedLength || normalizedPhone.length !== expectedLength) {
    throw ApiError(400, "Phone number length does not match selected country");
  }

  return normalizedPhone;
};

const getCountryNameByIso = (countryIso) =>
  MIDDLE_EAST_COUNTRIES.find((country) => country.iso2 === countryIso)?.name || "";

const getSupportedCountryByName = (countryName = "") =>
  PROFILE_SERVICE_COUNTRIES.find((country) => country.name === countryName.trim()) ||
  null;

export const getUserProfileService = async (userId,query) => {
  const filter = applyCountryIsoMatch({ _id: userId }, query.country || query.countryIso);
  const user = await User.findOne(filter);

  if (!user) {
    throw ApiError(404, "User account not found");
  }

  if (!user.isActive) {
    throw ApiError(403, "Your account is inactive");
  }

  return serializeUser(user);
};

export const updateUserProfileService = async ({
  userId,
  payload = {},
  uploadedFile = null,
}) => {
  const user = await User.findById(userId);

  if (!user) {
    throw ApiError(404, "User account not found");
  }

  if (!user.isActive) {
    throw ApiError(403, "Your account is inactive");
  }

  const oldProfileImageKey = user.profileImage?.key || "";

  if (payload.fullName !== undefined) {
    user.fullName = payload.fullName.trim();
  }

  if (payload.email !== undefined) {
    const normalizedEmail = payload.email.toLowerCase().trim();

    if (user.isEmailVerified && user.email !== normalizedEmail) {
      throw ApiError(403, "Verified email address cannot be changed");
    }

    const existingEmailUser = await User.findOne({
      _id: { $ne: user._id },
      email: normalizedEmail,
    })
      .select("_id")
      .lean();

    if (existingEmailUser) {
      throw ApiError(409, "Another user already uses this email");
    }

    if (user.email !== normalizedEmail) {
      user.email = normalizedEmail;
      user.isEmailVerified = false;
    }
  }

  if (payload.phone !== undefined || payload.countryCode !== undefined) {
    if (!payload.phone || !payload.countryIso || !payload.countryCode) {
      throw ApiError(
        400,
        "Country, country code and phone number are required when changing phone",
      );
    }

    const expectedCode = `+${getCountryCallingCode(payload.countryIso)}`;

    if (payload.countryCode !== expectedCode) {
      throw ApiError(400, "Country code does not match selected country");
    }

    const normalizedPhone = normalizePhone(payload.phone, payload.countryIso);
    const isChangingVerifiedPhone =
      user.isPhoneVerified &&
      (user.countryIso !== payload.countryIso ||
        user.countryCode !== payload.countryCode ||
        user.phone !== normalizedPhone);

    if (isChangingVerifiedPhone) {
      throw ApiError(403, "Verified phone number cannot be changed");
    }

    const existingPhoneUser = await User.findOne({
      _id: { $ne: user._id },
      countryIso: payload.countryIso,
      countryCode: payload.countryCode,
      phone: normalizedPhone,
    })
      .select("_id")
      .lean();

    if (existingPhoneUser) {
      throw ApiError(409, "Another user already uses this phone number");
    }

    const hasPhoneChanged =
      user.countryIso !== payload.countryIso ||
      user.countryCode !== payload.countryCode ||
      user.phone !== normalizedPhone;

    user.countryIso = payload.countryIso;
    user.countryCode = payload.countryCode;
    user.phone = normalizedPhone;

    if (hasPhoneChanged) {
      user.isPhoneVerified = false;
      user.phoneOtpHash = null;
      user.phoneOtpVerificationId = null;
      user.phoneOtpProvider = null;
      user.phoneOtpExpiresAt = null;
      user.passwordResetOtpVerificationId = null;
    }
  }

  if (payload.nationality !== undefined) {
    const supportedCountry = getSupportedCountryByName(payload.nationality);

    if (!supportedCountry) {
      throw ApiError(400, "Please select a supported nationality");
    }

    user.nationality = supportedCountry.name;
  } else if (!user.nationality && user.countryIso) {
    user.nationality = getCountryNameByIso(user.countryIso);
  }

  if (payload.preferredLanguage !== undefined) {
    user.preferredLanguage = payload.preferredLanguage.trim() || "English";
  }

  if (payload.locationCity !== undefined) {
    const countryForCity =
      getSupportedCountryByName(user.nationality) ||
      MIDDLE_EAST_COUNTRIES.find((country) => country.iso2 === user.countryIso);
    const selectedCity = payload.locationCity.trim();
    const isSupportedCity = countryForCity?.cities?.includes(selectedCity);

    if (!isSupportedCity) {
      throw ApiError(400, "Please select a supported city");
    }

    user.locationCity = selectedCity;
  }

  if (uploadedFile) {
    user.profileImage = {
      url: uploadedFile.url,
      key: uploadedFile.key,
    };
  }

  await user.save();

  if (uploadedFile && oldProfileImageKey && oldProfileImageKey !== uploadedFile.key) {
    try {
      await deleteFile(oldProfileImageKey);
    } catch (error) {
      console.error("[updateUserProfileService old profile image cleanup]", error);
    }
  }

  return serializeUser(user);
};

export const updateUserCurrentLocationService = async ({
  userId,
  payload = {},
}) => {
  const user = await User.findById(userId);

  if (!user) {
    throw ApiError(404, "User account not found");
  }

  if (!user.isActive) {
    throw ApiError(403, "Your account is inactive");
  }

  const selectedCountry = PROFILE_SERVICE_COUNTRIES.find(
    (country) => country.iso2 === payload.countryIso,
  );
  const selectedCity = payload.city.trim();

  if (!selectedCountry || !selectedCountry.cities.includes(selectedCity)) {
    throw ApiError(400, "Please select a supported city");
  }

  user.currentCountryIso = selectedCountry.iso2;
  user.currentCountryCode = payload.countryCode;
  user.currentCity = selectedCity;

  await user.save();

  return serializeUser(user);
};

export const getUserStatisticsService = async (query = {}) => {
  const countryFilter = query.country || query.countryIso;
  const match = applyCountryIsoMatch(
    {
      "accountDeletion.isDeleted": { $ne: true },
    },
    countryFilter,
  );

  const [result] = await User.aggregate([
    {
      $match: match,
    },
    ...adminUserTypeLookupStages(),
    {
      $facet: {
        statistics: [
          {
            $group: {
              _id: null,

              totalUsers: {
                $sum: 1,
              },

              totalCustomers: {
                $sum: {
                  $cond: [{ $eq: ["$adminUserType", "CUSTOMER"] }, 1, 0],
                },
              },

              totalVendors: {
                $sum: {
                  $cond: [{ $eq: ["$adminUserType", "VENDOR"] }, 1, 0],
                },
              },

              totalDealers: {
                $sum: {
                  $cond: [{ $eq: ["$adminUserType", "DEALER"] }, 1, 0],
                },
              },

              totalActiveUsers: {
                $sum: {
                  $cond: [{ $eq: ["$isActive", true] }, 1, 0],
                },
              },

              pendingVerification: {
                $sum: {
                  $cond: [{ $eq: ["$isEmailVerified", false] }, 1, 0],
                },
              },

              blockedUsers: {
                $sum: {
                  $cond: [{ $eq: ["$isActive", false] }, 1, 0],
                },
              },

              totalIndividualSellers: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        {
                          $eq: ["$isActive", true],
                        },
                        {
                          $eq: ["$adminUserType", "VENDOR"],
                        },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              totalActiveDealers: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        {
                          $eq: ["$isActive", true],
                        },
                        {
                          $eq: ["$adminUserType", "DEALER"],
                        },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
          {
            $project: {
              _id: 0,
              totalUsers: 1,
              totalCustomers: 1,
              totalVendors: 1,
              totalDealers: 1,
              totalIndividualSellers: 1,
              totalActiveUsers: 1,
              totalActiveDealers: 1,
              pendingVerification: 1,
              blockedUsers: 1,
            },
          },
        ],

        newUsers: [
          {
            $sort: {
              createdAt: -1,
            },
          },
          {
            $limit: 10,
          },
          {
            $project: {
              _id: 1,
              userId: 1,
              fullName: 1,
              name: "$fullName",
              email: 1,
              phone: 1,
              countryCode: 1,
              countryIso: 1,

              country: {
                $switch: {
                  branches: countrySwitchBranches,
                  default: "$countryIso",
                },
              },

              role: "$accountType",
              accountType: 1,
              adminUserType: 1,
              adminDealerProfileCount: 1,
              adminListingCount: 1,
              adminAdvertisementCount: 1,
              isActive: 1,
              isEmailVerified: 1,
              isPhoneVerified: 1,
              blockedAt: 1,
              blockReason: 1,
              createdAt: 1,
              lastLoginAt: 1,
            },
          },
        ],
      },
    },
    {
      $project: {
        statistics: {
          $ifNull: [
            {
              $arrayElemAt: ["$statistics", 0],
            },
            {
              totalUsers: 0,
              totalCustomers: 0,
              totalVendors: 0,
              totalDealers: 0,
              totalIndividualSellers: 0,
              totalActiveUsers: 0,
              totalActiveDealers: 0,
              pendingVerification: 0,
              blockedUsers: 0,
            },
          ],
        },

        newUsers: 1,
      },
    },
  ]);

  return {
    ...(result?.statistics || {
      totalUsers: 0,
      totalCustomers: 0,
      totalVendors: 0,
      totalDealers: 0,
      totalIndividualSellers: 0,
      totalActiveUsers: 0,
      totalActiveDealers: 0,
      pendingVerification: 0,
      blockedUsers: 0,
    }),

    newUsers: result?.newUsers || [],
  };
};

export const getUsersService = async (query = {}) => {
  const {
    search = "",
    accountType,
    status,
    countryIso,
    country,
    isEmailVerified,
    isPhoneVerified,
    excludeDealerUsers,
    dateFrom,
    dateTo,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = query;

  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 10, 1), 100);
  const skip = (page - 1) * limit;

  const match = {
    "accountDeletion.isDeleted": { $ne: true },
  };

  if (search.trim()) {
    const searchTerm = search.trim();
    const regex = new RegExp(escapeRegex(searchTerm), "i");
    const fallbackToken = searchTerm
      .split(/[@\s]+/)
      .map((item) => item.trim())
      .find((item) => item.length >= 2);
    const fallbackRegex = fallbackToken
      ? new RegExp(escapeRegex(fallbackToken), "i")
      : null;

    match.$or = [
      { userId: regex },
      { fullName: regex },
      { email: regex },
      { phone: regex },
    ];

    if (fallbackRegex && fallbackToken !== searchTerm) {
      match.$or.push(
        { userId: fallbackRegex },
        { fullName: fallbackRegex },
        { email: fallbackRegex },
        { phone: fallbackRegex },
      );
    }
  }

  const adminUserTypeFilter = normalizeAdminUserTypeFilter(accountType);
  const listCountryFilter = countryIso || country;

  if (excludeDealerUsers === "true" || excludeDealerUsers === true) {
    const dealerUserIds = await Dealer.distinct("user", {
      user: { $ne: null },
      status: { $ne: "DRAFT" },
    });

    match._id = {
      ...(match._id || {}),
      $nin: dealerUserIds,
    };
  }

  if (status === "ACTIVE") {
    match.isActive = true;
    match.isEmailVerified = true;
  }

  if (status === "INACTIVE" || status === "BLOCKED") {
    match.isActive = false;
  }

  if (status === "PENDING") {
    match.isActive = true;
    match.isEmailVerified = false;
  }

  applyCountryIsoMatch(match, listCountryFilter);

  if (isEmailVerified === "true" || isEmailVerified === "false") {
    match.isEmailVerified = isEmailVerified === "true";
  }

  if (isPhoneVerified === "true" || isPhoneVerified === "false") {
    match.isPhoneVerified = isPhoneVerified === "true";
  }

  if (dateFrom || dateTo) {
    match.createdAt = {};

    if (dateFrom) {
      const from = new Date(dateFrom);

      if (!Number.isNaN(from.getTime())) {
        from.setHours(0, 0, 0, 0);
        match.createdAt.$gte = from;
      }
    }

    if (dateTo) {
      const to = new Date(dateTo);

      if (!Number.isNaN(to.getTime())) {
        to.setHours(23, 59, 59, 999);
        match.createdAt.$lte = to;
      }
    }

    if (!Object.keys(match.createdAt).length) {
      delete match.createdAt;
    }
  }

  const allowedSortFields = [
    "createdAt",
    "fullName",
    "userId",
    "email",
    "accountType",
    "lastLoginAt",
  ];

  const selectedSortField = allowedSortFields.includes(sortBy)
    ? sortBy
    : "createdAt";
  const effectiveSortField =
    selectedSortField === "accountType" ? "adminUserType" : selectedSortField;

  const selectedSortOrder = sortOrder === "asc" ? 1 : -1;
  const normalizedSearchTerm = search.trim().toLowerCase();

  const [result] = await User.aggregate([
    {
      $match: match,
    },
    ...adminUserTypeLookupStages(),
    ...(adminUserTypeFilter
      ? [{ $match: { adminUserType: adminUserTypeFilter } }]
      : []),
    {
      $facet: {
        users: [
          ...(normalizedSearchTerm
            ? [
                {
                  $addFields: {
                    searchRank: {
                      $cond: [
                        {
                          $or: [
                            { $eq: [{ $toLower: "$email" }, normalizedSearchTerm] },
                            { $eq: [{ $toLower: "$userId" }, normalizedSearchTerm] },
                            { $eq: ["$phone", normalizedSearchTerm] },
                          ],
                        },
                        0,
                        1,
                      ],
                    },
                  },
                },
              ]
            : []),
          {
            $sort: {
              ...(normalizedSearchTerm ? { searchRank: 1 } : {}),
              [effectiveSortField]: selectedSortOrder,
              _id: selectedSortOrder,
            },
          },
          {
            $skip: skip,
          },
          {
            $limit: limit,
          },
          {
            $project: {
              _id: 1,
              userId: 1,
              fullName: 1,
              email: 1,
              phone: 1,
              countryCode: 1,
              countryIso: 1,

              country: {
                $switch: {
                  branches: countrySwitchBranches,
                  default: "$countryIso",
                },
              },

              accountType: 1,
              adminUserType: 1,
              adminDealerProfileCount: 1,
              adminListingCount: 1,
              adminAdvertisementCount: 1,
              isActive: 1,
              isEmailVerified: 1,
              isPhoneVerified: 1,
              blockedAt: 1,
              blockReason: 1,
              lastLoginAt: 1,
              createdAt: 1,
            },
          },
        ],

        total: [
          {
            $count: "count",
          },
        ],
      },
    },
  ]);

  const users = result?.users || [];
  const totalItems = result?.total?.[0]?.count || 0;
  const totalPages = Math.ceil(totalItems / limit);

  return {
    users,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

const getDeletedAccountPaymentSummary = async (userId) => {
  const summaryByCurrency = await PaymentIntent.aggregate([
    {
      $match: {
        user: new mongoose.Types.ObjectId(userId),
        status: PAYMENT_STATUSES.CAPTURED,
      },
    },
    {
      $group: {
        _id: "$currency",
        totalPaid: { $sum: "$amount" },
        walletAmount: { $sum: "$walletAmount" },
        onlineAmount: { $sum: "$onlineAmount" },
        paymentCount: { $sum: 1 },
      },
    },
    {
      $project: {
        _id: 0,
        totalPaid: { $round: ["$totalPaid", 3] },
        walletAmount: { $round: ["$walletAmount", 3] },
        onlineAmount: { $round: ["$onlineAmount", 3] },
        paymentCount: 1,
        currency: "$_id",
      },
    },
    { $sort: { currency: 1 } },
  ]);

  const totals = summaryByCurrency.reduce(
    (result, item) => ({
      totalPaid: Number((result.totalPaid + Number(item.totalPaid || 0)).toFixed(3)),
      walletAmount: Number((result.walletAmount + Number(item.walletAmount || 0)).toFixed(3)),
      onlineAmount: Number((result.onlineAmount + Number(item.onlineAmount || 0)).toFixed(3)),
      paymentCount: result.paymentCount + Number(item.paymentCount || 0),
    }),
    {
      totalPaid: 0,
      walletAmount: 0,
      onlineAmount: 0,
      paymentCount: 0,
    },
  );

  const currencies = summaryByCurrency
    .map((item) => String(item.currency || "").trim().toUpperCase())
    .filter(Boolean);

  return {
    ...totals,
    currency: currencies.length === 1 ? currencies[0] : "",
    byCurrency: summaryByCurrency.map((item) => ({
      currency: String(item.currency || "").trim().toUpperCase(),
      totalPaid: item.totalPaid || 0,
      walletAmount: item.walletAmount || 0,
      onlineAmount: item.onlineAmount || 0,
      paymentCount: item.paymentCount || 0,
    })),
  };
};

const getSnapshotUser = (user) => user.accountDeletion?.snapshot?.user || {};
const getSnapshotPreview = (user) => user.accountDeletion?.snapshot?.preview || {};

const serializeDeletedAccount = async (user) => {
  const snapshotUser = getSnapshotUser(user);
  const preview = getSnapshotPreview(user);
  const listings = user.accountDeletion?.snapshot?.listings || [];
  const advertisements = user.accountDeletion?.snapshot?.advertisements || [];
  const listingImpact = preview.impact?.listings || {};
  const advertisementImpact = preview.impact?.advertisements || {};
  const cleanupSummary = user.accountDeletion?.cleanupSummary || {};
  const paymentSummary = await getDeletedAccountPaymentSummary(user._id);
  const activeListings =
    listings.filter((listing) => listing.status === "PUBLISHED" && listing.isActive).length ||
    listingImpact.byStatus?.PUBLISHED ||
    0;

  return {
    _id: user._id,
    userId: snapshotUser.userId || user.userId,
    fullName: snapshotUser.fullName || "Deleted User",
    email: user.accountDeletion?.originalEmail || snapshotUser.email || "",
    phone: user.accountDeletion?.originalPhone || snapshotUser.phone || "",
    countryCode:
      user.accountDeletion?.originalCountryCode || snapshotUser.countryCode || "",
    countryIso:
      user.accountDeletion?.originalCountryIso || snapshotUser.countryIso || "",
    accountType: snapshotUser.accountType || user.accountType,
    reason: user.accountDeletion?.reason || "No reason provided",
    deletedAt: user.accountDeletion?.deletedAt,
    requestedAt: user.accountDeletion?.requestedAt,
    registeredAt: snapshotUser.createdAt || user.createdAt,
    totalListings: listingImpact.total ?? listings.length,
    activeListings,
    advertisements: advertisementImpact.total ?? advertisements.length,
    activeAdvertisements:
      advertisements.filter((ad) => ["APPROVED", "ACTIVE"].includes(ad.status)).length ||
      advertisementImpact.byStatus?.ACTIVE ||
      0,
    paid: paymentSummary,
    cleanupSummary,
    preview: {
      wallet: preview.wallet || null,
      dealerProfile: preview.impact?.dealerProfile || null,
      financialRecords: preview.impact?.financialRecords || null,
      userSubscriptions: preview.impact?.userSubscriptions || {},
      dealerSubscriptions: preview.impact?.dealerSubscriptions || {},
    },
  };
};

export const getDeletedAccountsService = async (query = {}) => {
  const { search = "" } = query;
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 10, 1), 100);
  const skip = (page - 1) * limit;
  const country = getNormalizedAdminCountry(query.country || query.countryIso);

  const match = {
    "accountDeletion.isDeleted": true,
  };

  if (country) {
    match.$or = [
      { "accountDeletion.originalCountryIso": country.iso },
      { "accountDeletion.snapshot.user.countryIso": country.iso },
      { countryIso: country.iso },
    ];
  }

  if (search.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), "i");
    const searchOr = [
      { userId: regex },
      { "accountDeletion.reason": regex },
      { "accountDeletion.originalEmail": regex },
      { "accountDeletion.originalPhone": regex },
      { "accountDeletion.snapshot.user.userId": regex },
      { "accountDeletion.snapshot.user.fullName": regex },
      { "accountDeletion.snapshot.user.email": regex },
      { "accountDeletion.snapshot.user.phone": regex },
    ];

    if (match.$or) {
      match.$and = [{ $or: match.$or }, { $or: searchOr }];
      delete match.$or;
    } else {
      match.$or = searchOr;
    }
  }

  const [users, totalItems] = await Promise.all([
    User.find(match)
      .sort({ "accountDeletion.deletedAt": -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(match),
  ]);

  const deletedAccounts = await Promise.all(users.map(serializeDeletedAccount));
  const totalPages = Math.ceil(totalItems / limit);

  return {
    deletedAccounts,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
};

export const getUserByIdService = async (query = {}) => {
  const userId = query.userId || query.id || query._id;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw ApiError(400, "Valid user id is required");
  }

  const user = await User.findById(userId);

  if (!user) {
    throw ApiError(404, "User account not found");
  }

  if (user.accountDeletion?.isDeleted) {
    throw ApiError(410, "This account has been deleted");
  }

  return {
    ...serializeUser(user),
    adminUserType: await getAdminUserTypeForUser(user._id),
  };
};

const groupByStatus = async (Model, filter, statusField = "status", options = {}) => {
  const pipeline = [
    { $match: filter },
    {
      $group: {
        _id: `$${statusField}`,
        count: { $sum: 1 },
      },
    },
  ];
  const aggregate = Model.aggregate(pipeline);

  if (options.session) {
    aggregate.session(options.session);
  }

  const rows = await aggregate;

  return rows.reduce((result, row) => {
    result[row._id || "UNKNOWN"] = row.count;
    return result;
  }, {});
};

const pickListingSnapshot = (listing) => ({
  id: String(listing._id),
  listingId: listing.listingId,
  title: listing.vehicleInfo?.title || "",
  status: listing.status,
  isActive: listing.isActive,
  isSold: listing.isSold,
  category: listing.category ? String(listing.category) : null,
  price: listing.pricing?.price ?? null,
  mediaKeys: [
    listing.media?.featuredImage?.key,
    ...(listing.media?.images || []).map((item) => item?.key),
    ...(listing.media?.secondaryImages || []).map((item) => item?.key),
    listing.media?.video?.key,
    listing.media?.brochure?.key,
  ].filter(Boolean),
  createdAt: listing.createdAt,
  updatedAt: listing.updatedAt,
});

const pickAdvertisementSnapshot = (advertisement) => ({
  id: String(advertisement._id),
  advertisementId: advertisement.advertisementId,
  name: advertisement.name,
  category: advertisement.category,
  status: advertisement.status,
  paymentStatus: advertisement.paymentStatus,
  paymentMethod: advertisement.paymentMethod,
  totalAmount: advertisement.totalAmount,
  walletAmountUsed: advertisement.walletAmountUsed,
  onlineAmountPaid: advertisement.onlineAmountPaid,
  startsAt: advertisement.startsAt,
  endsAt: advertisement.endsAt,
  creativeKeys: [
    advertisement.creatives?.desktop?.key,
    advertisement.creatives?.tablet?.key,
    advertisement.creatives?.mobile?.key,
  ].filter(Boolean),
  createdAt: advertisement.createdAt,
  updatedAt: advertisement.updatedAt,
});

const extractDealerFileKeys = (dealer) => [
  dealer?.branding?.logoKey,
  dealer?.branding?.coverBannerKey,
  ...(dealer?.documents || []).map((document) => document?.key),
].filter(Boolean);

const deleteStoredFilesSafely = async (keys = []) => {
  const uniqueKeys = [...new Set(keys.filter(Boolean))];

  await Promise.all(
    uniqueKeys.map(async (key) => {
      try {
        await deleteFile(key);
      } catch (error) {
        console.error("[deleteMyAccountService file cleanup]", error);
      }
    }),
  );
};

const countryCurrencyMap = {
  Bahrain: "BHD",
  BH: "BHD",
  "+973": "BHD",
  "Saudi Arabia": "SAR",
  SA: "SAR",
  "+966": "SAR",
  "United Arab Emirates": "AED",
  UAE: "AED",
  AE: "AED",
  "+971": "AED",
  Kuwait: "KWD",
  KW: "KWD",
  "+965": "KWD",
  Oman: "OMR",
  OM: "OMR",
  "+968": "OMR",
  Qatar: "QAR",
  QA: "QAR",
  "+974": "QAR",
};

const resolveUserWalletCurrency = (user = {}, wallet = null) =>
  wallet?.currency ||
  countryCurrencyMap[user?.countryIso] ||
  countryCurrencyMap[user?.nationality] ||
  countryCurrencyMap[user?.countryCode] ||
  "BHD";

const buildAccountDeletionPreview = async ({ userId, session = null }) => {
  const queryOptions = session ? { session } : {};
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const user = await User.findById(userObjectId)
    .select("countryIso nationality countryCode")
    .session(session)
    .lean();
  const dealer = await Dealer.findOne({ user: userObjectId }).session(session).lean();
  const dealerId = dealer?._id || null;
  const listingFilter = { owner: userObjectId };
  const advertisementFilter = { createdByUser: userObjectId };
  const leadFilter = {
    $or: [
      { buyerId: userObjectId },
      { sellerId: userObjectId },
      ...(dealerId ? [{ dealerId }] : []),
    ],
  };

  const [
    wallet,
    pendingWithdrawalCount,
    listingStatusCounts,
    individualListingCount,
    dealerListingCount,
    advertisementStatusCounts,
    listingCount,
    advertisementCount,
    savedVehicleCount,
    leadCount,
    notificationCount,
    userSubscriptionStatusCounts,
    dealerSubscriptionStatusCounts,
    paymentIntentCount,
    walletTransactionCount,
    withdrawalRequestCount,
  ] = await Promise.all([
    Wallet.findOne({ user: userObjectId }).session(session).lean(),
    WalletWithdrawalRequest.countDocuments({
      user: userObjectId,
      status: { $in: ["PENDING", "APPROVED"] },
    }).session(session),
    groupByStatus(VehicleListing, listingFilter, "status", queryOptions),
    VehicleListing.countDocuments({
      ...listingFilter,
      listingSource: { $ne: LISTING_SOURCES.DEALER_BUSINESS },
    }).session(session),
    VehicleListing.countDocuments({
      ...listingFilter,
      listingSource: LISTING_SOURCES.DEALER_BUSINESS,
    }).session(session),
    groupByStatus(Advertisement, advertisementFilter, "status", queryOptions),
    VehicleListing.countDocuments(listingFilter).session(session),
    Advertisement.countDocuments(advertisementFilter).session(session),
    SavedVehicle.countDocuments({ user: userObjectId }).session(session),
    Lead.countDocuments(leadFilter).session(session),
    Notification.countDocuments({ recipientUser: userObjectId }).session(session),
    groupByStatus(UserSubscription, { user: userObjectId }, "status", queryOptions),
    dealerId
      ? groupByStatus(DealerSubscription, { dealer: dealerId }, "status", queryOptions)
      : Promise.resolve({}),
    PaymentIntent.countDocuments({ user: userObjectId }).session(session),
    WalletTransaction.countDocuments({ user: userObjectId }).session(session),
    WalletWithdrawalRequest.countDocuments({ user: userObjectId }).session(session),
  ]);

  const availableBalance = Number(wallet?.balance || 0);
  const holdBalance = Number(wallet?.holdBalance || 0);
  const walletCurrency = resolveUserWalletCurrency(user, wallet);
  const walletBlockers = [];

  if (availableBalance > 0) {
    walletBlockers.push({
      code: "WALLET_BALANCE",
      message: `Please withdraw your wallet balance of ${walletCurrency} ${availableBalance.toFixed(3)} before deleting your account.`,
    });
  }

  if (holdBalance > 0) {
    walletBlockers.push({
      code: "WALLET_HOLD_BALANCE",
      message: `Please wait until your held wallet amount of ${walletCurrency} ${holdBalance.toFixed(3)} is settled before deleting your account.`,
    });
  }

  if (pendingWithdrawalCount > 0) {
    walletBlockers.push({
      code: "PENDING_WITHDRAWAL",
      message: "Please wait until your pending withdrawal request is completed before deleting your account.",
    });
  }

  return {
    canDelete: walletBlockers.length === 0,
    wallet: {
      currency: walletCurrency,
      balance: availableBalance,
      holdBalance,
      pendingWithdrawalCount,
    },
    blockers: walletBlockers,
    impact: {
      listings: {
        total: listingCount,
        individual: individualListingCount,
        dealer: dealerListingCount,
        byStatus: listingStatusCounts,
      },
      advertisements: {
        total: advertisementCount,
        byStatus: advertisementStatusCounts,
      },
      savedVehicles: savedVehicleCount,
      leads: leadCount,
      notifications: notificationCount,
      dealerProfile: dealer
        ? {
            exists: true,
            id: String(dealer._id),
            status: dealer.status,
            isPublished: Boolean(dealer.isPublished),
            businessName: dealer.business?.name || "",
          }
        : {
            exists: false,
          },
      userSubscriptions: userSubscriptionStatusCounts,
      dealerSubscriptions: dealerSubscriptionStatusCounts,
      financialRecords: {
        paymentIntents: paymentIntentCount,
        walletTransactions: walletTransactionCount,
        withdrawalRequests: withdrawalRequestCount,
      },
    },
  };
};

export const getMyAccountDeletionPreviewService = async (userId) => {
  const user = await User.findById(userId).select("accountDeletion isActive");

  if (!user) {
    throw ApiError(404, "User account not found");
  }

  if (user.accountDeletion?.isDeleted) {
    throw ApiError(410, "This account has already been deleted");
  }

  return buildAccountDeletionPreview({ userId });
};

export const deleteMyAccountService = async ({ userId, password, reason = "" }) => {
  const session = await mongoose.startSession();
  let fileKeysToDelete = [];

  try {
    session.startTransaction();

    const user = await User.findById(userId)
      .select(
        "+password fullName email countryCode countryIso phone profileImage accountType dealerProfile nationality preferredLanguage locationCity currentCountryIso currentCountryCode currentCity isEmailVerified isPhoneVerified lastLoginAt createdAt accountDeletion",
      )
      .session(session);

    if (!user) {
      throw ApiError(404, "User account not found");
    }

    if (user.accountDeletion?.isDeleted) {
      await session.commitTransaction();
      return {
        alreadyDeleted: true,
        preview: user.accountDeletion.snapshot?.preview || null,
      };
    }

    const isPasswordValid = await user.comparePassword(password);

    if (!isPasswordValid) {
      throw ApiError(401, "Current password is incorrect");
    }

    const preview = await buildAccountDeletionPreview({ userId, session });

    if (!preview.canDelete) {
      throw ApiError(409, "Please clear your wallet before deleting your account", {
        preview,
      });
    }

    const userObjectId = new mongoose.Types.ObjectId(userId);
    const dealer = await Dealer.findOne({ user: userObjectId }).session(session).lean();
    const dealerId = dealer?._id || null;
    const listingFilter = { owner: userObjectId };
    const advertisementFilter = { createdByUser: userObjectId };
    const listings = await VehicleListing.find(listingFilter)
      .select("+isDeleted")
      .session(session)
      .lean();
    const advertisements = await Advertisement.find(advertisementFilter)
      .select("+isDeleted")
      .session(session)
      .lean();
    const listingIds = listings.map((listing) => listing._id);
    const deletedAt = new Date();

    fileKeysToDelete = [
      user.profileImage?.key,
      ...listings.flatMap((listing) => pickListingSnapshot(listing).mediaKeys),
      ...advertisements.flatMap((advertisement) => pickAdvertisementSnapshot(advertisement).creativeKeys),
      ...extractDealerFileKeys(dealer),
    ].filter(Boolean);

    const snapshot = {
      generatedAt: deletedAt,
      user: {
        id: String(user._id),
        userId: user.userId,
        fullName: user.fullName,
        email: user.email,
        countryCode: user.countryCode,
        countryIso: user.countryIso,
        phone: user.phone,
        accountType: user.accountType,
        profileImage: user.profileImage,
        dealerProfile: user.dealerProfile,
        nationality: user.nationality,
        preferredLanguage: user.preferredLanguage,
        locationCity: user.locationCity,
        currentCountryIso: user.currentCountryIso,
        currentCountryCode: user.currentCountryCode,
        currentCity: user.currentCity,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
      },
      preview,
      listings: listings.map(pickListingSnapshot),
      advertisements: advertisements.map(pickAdvertisementSnapshot),
      dealer: dealer
        ? {
            id: String(dealer._id),
            status: dealer.status,
            isPublished: dealer.isPublished,
            business: dealer.business,
            branding: dealer.branding,
            documents: dealer.documents,
            location: dealer.location,
            selectedPlan: dealer.selectedPlan,
            subscription: dealer.subscription,
            addOnSubscriptions: dealer.addOnSubscriptions,
            createdAt: dealer.createdAt,
            updatedAt: dealer.updatedAt,
          }
        : null,
    };

    const [
      listingCleanup,
      advertisementCleanup,
      savedVehicleCleanup,
      leadCleanup,
      viewLogCleanup,
      notificationCleanup,
      tokenCleanup,
      userSubscriptionCleanup,
      dealerSubscriptionCleanup,
      dealerCleanup,
    ] = await Promise.all([
      VehicleListing.deleteMany(listingFilter).session(session),
      Advertisement.deleteMany(advertisementFilter).session(session),
      SavedVehicle.deleteMany({
        $or: [
          { user: userObjectId },
          ...(listingIds.length ? [{ listing: { $in: listingIds } }] : []),
        ],
      }).session(session),
      Lead.deleteMany({
        $or: [
          { buyerId: userObjectId },
          { sellerId: userObjectId },
          ...(dealerId ? [{ dealerId }] : []),
          ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
        ],
      }).session(session),
      ViewLog.deleteMany({
        $or: [
          { userId: userObjectId },
          ...(dealerId ? [{ dealerId }] : []),
          ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
        ],
      }).session(session),
      Notification.deleteMany({ recipientUser: userObjectId }).session(session),
      NotificationToken.deleteMany({ user: userObjectId }).session(session),
      UserSubscription.updateMany(
        { user: userObjectId, status: { $in: ["ACTIVE", "EXHAUSTED"] } },
        { $set: { status: "CANCELLED" } },
      ).session(session),
      dealerId
        ? DealerSubscription.updateMany(
            { dealer: dealerId, status: { $in: ["ACTIVE", "EXPIRED"] } },
            { $set: { status: "CANCELLED" } },
          ).session(session)
        : Promise.resolve({ modifiedCount: 0 }),
      dealerId
        ? Dealer.updateOne(
            { _id: dealerId },
            {
              $set: {
                status: "BLOCKED",
                isPublished: false,
                "business.email": "",
                "business.phone": "",
                "business.whatsapp": "",
              },
            },
          ).session(session)
        : Promise.resolve({ modifiedCount: 0 }),
    ]);

    const cleanupSummary = {
      listingsDeleted: listingCleanup.deletedCount || 0,
      advertisementsDeleted: advertisementCleanup.deletedCount || 0,
      savedVehiclesDeleted: savedVehicleCleanup.deletedCount || 0,
      leadsDeleted: leadCleanup.deletedCount || 0,
      viewLogsDeleted: viewLogCleanup.deletedCount || 0,
      notificationsDeleted: notificationCleanup.deletedCount || 0,
      notificationTokensDeleted: tokenCleanup.deletedCount || 0,
      userSubscriptionsCancelled: userSubscriptionCleanup.modifiedCount || 0,
      dealerSubscriptionsCancelled: dealerSubscriptionCleanup.modifiedCount || 0,
      dealerProfilesDeactivated: dealerCleanup.modifiedCount || 0,
      completedAt: deletedAt,
    };

    user.accountDeletion = {
      isDeleted: true,
      requestedAt: deletedAt,
      confirmedAt: deletedAt,
      deletedAt,
      reason: reason || "",
      originalEmail: user.email,
      originalPhone: user.phone,
      originalCountryCode: user.countryCode,
      originalCountryIso: user.countryIso,
      snapshot,
      cleanupSummary,
    };
    user.isActive = false;
    user.blockedAt = deletedAt;
    user.blockReason = "Account deleted by user";
    user.fullName = "Deleted User";
    user.email = `deleted+${String(user._id)}@gulfincart.deleted`;
    user.phone = `deleted-${String(user._id)}`;
    user.profileImage = { url: "", key: "" };
    user.isEmailVerified = false;
    user.isPhoneVerified = false;
    user.emailVerificationTokenHash = null;
    user.emailVerificationExpiresAt = null;
    user.phoneOtpHash = null;
    user.phoneOtpVerificationId = null;
    user.phoneOtpProvider = null;
    user.phoneOtpExpiresAt = null;
    user.passwordResetOtpHash = null;
    user.passwordResetOtpVerificationId = null;
    user.passwordResetOtpExpiresAt = null;
    user.passwordResetTokenHash = null;
    user.passwordResetTokenExpiresAt = null;

    await user.save({ session });
    await session.commitTransaction();
    await deleteStoredFilesSafely(fileKeysToDelete);

    return {
      deleted: true,
      deletedAt,
      cleanupSummary,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const deleteUserByAdminService = async ({
  userId,
  adminId,
  reason = "",
  note = "",
  forceDelete = false,
} = {}) => {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw ApiError(400, "Valid user id is required");
  }

  const session = await mongoose.startSession();
  let fileKeysToDelete = [];

  try {
    session.startTransaction();

    const user = await User.findById(userId)
      .select(
        "+password +emailVerificationTokenHash +emailVerificationExpiresAt +phoneOtpHash +phoneOtpVerificationId +phoneOtpProvider +phoneOtpExpiresAt +passwordResetOtpHash +passwordResetOtpExpiresAt +passwordResetTokenHash +passwordResetTokenExpiresAt userId fullName email countryCode countryIso phone profileImage accountType dealerProfile nationality preferredLanguage locationCity currentCountryIso currentCountryCode currentCity isEmailVerified isPhoneVerified lastLoginAt createdAt accountDeletion",
      )
      .session(session);

    if (!user) {
      throw ApiError(404, "User account not found");
    }

    if (user.accountDeletion?.isDeleted) {
      await session.commitTransaction();
      return {
        alreadyDeleted: true,
        preview: user.accountDeletion.snapshot?.preview || null,
      };
    }

    const userObjectId = new mongoose.Types.ObjectId(userId);
    const dealer = await Dealer.findOne({
      $or: [
        { user: userObjectId },
        ...(user.dealerProfile?.dealer ? [{ _id: user.dealerProfile.dealer }] : []),
      ],
      isDeleted: { $ne: true },
    })
      .session(session)
      .lean();

    if (dealer) {
      throw ApiError(
        409,
        "This user has a dealer profile. To delete this account, delete the dealer profile from Dealer Verification.",
        {
          code: "DEALER_PROFILE_EXISTS",
          dealerId: String(dealer._id),
          businessName: dealer.business?.name || user.dealerProfile?.businessName || "",
        },
      );
    }

    const preview = await buildAccountDeletionPreview({ userId, session });
    const walletBalance = Number(preview.wallet?.balance || 0);
    const walletHoldBalance = Number(preview.wallet?.holdBalance || 0);
    const walletTotal = Number((walletBalance + walletHoldBalance).toFixed(3));

    if (walletTotal > 0 && !forceDelete) {
      throw ApiError(
        409,
        `This user has ${preview.wallet?.currency || "BHD"} ${walletTotal.toFixed(3)} in the wallet. Ask the user to withdraw the amount before deleting, or continue anyway.`,
        {
          code: "WALLET_BALANCE_WARNING",
          preview,
        },
      );
    }

    const listingFilter = { owner: userObjectId };
    const advertisementFilter = { createdByUser: userObjectId };
    const listings = await VehicleListing.find(listingFilter)
      .select("+isDeleted")
      .session(session)
      .lean();
    const advertisements = await Advertisement.find(advertisementFilter)
      .select("+isDeleted")
      .session(session)
      .lean();
    const listingIds = listings.map((listing) => listing._id);
    const deletedAt = new Date();

    fileKeysToDelete = [
      user.profileImage?.key,
      ...listings.flatMap((listing) => pickListingSnapshot(listing).mediaKeys),
      ...advertisements.flatMap((advertisement) => pickAdvertisementSnapshot(advertisement).creativeKeys),
    ].filter(Boolean);

    const snapshot = {
      generatedAt: deletedAt,
      deletedByAdmin: adminId,
      user: {
        id: String(user._id),
        userId: user.userId,
        fullName: user.fullName,
        email: user.email,
        countryCode: user.countryCode,
        countryIso: user.countryIso,
        phone: user.phone,
        accountType: user.accountType,
        profileImage: user.profileImage,
        dealerProfile: user.dealerProfile,
        nationality: user.nationality,
        preferredLanguage: user.preferredLanguage,
        locationCity: user.locationCity,
        currentCountryIso: user.currentCountryIso,
        currentCountryCode: user.currentCountryCode,
        currentCity: user.currentCity,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt,
      },
      preview,
      listings: listings.map(pickListingSnapshot),
      advertisements: advertisements.map(pickAdvertisementSnapshot),
      dealer: null,
    };

    const [
      listingCleanup,
      advertisementCleanup,
      savedVehicleCleanup,
      leadCleanup,
      viewLogCleanup,
      notificationCleanup,
      tokenCleanup,
      userSubscriptionCleanup,
    ] = await Promise.all([
      VehicleListing.deleteMany(listingFilter).session(session),
      Advertisement.deleteMany(advertisementFilter).session(session),
      SavedVehicle.deleteMany({
        $or: [
          { user: userObjectId },
          ...(listingIds.length ? [{ listing: { $in: listingIds } }] : []),
        ],
      }).session(session),
      Lead.deleteMany({
        $or: [
          { buyerId: userObjectId },
          { sellerId: userObjectId },
          ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
        ],
      }).session(session),
      ViewLog.deleteMany({
        $or: [
          { userId: userObjectId },
          ...(listingIds.length ? [{ listingId: { $in: listingIds } }] : []),
        ],
      }).session(session),
      Notification.deleteMany({ recipientUser: userObjectId }).session(session),
      NotificationToken.deleteMany({ user: userObjectId }).session(session),
      UserSubscription.updateMany(
        { user: userObjectId, status: { $in: ["ACTIVE", "EXHAUSTED"] } },
        { $set: { status: "CANCELLED" } },
      ).session(session),
    ]);

    const cleanupSummary = {
      listingsDeleted: listingCleanup.deletedCount || 0,
      advertisementsDeleted: advertisementCleanup.deletedCount || 0,
      savedVehiclesDeleted: savedVehicleCleanup.deletedCount || 0,
      leadsDeleted: leadCleanup.deletedCount || 0,
      viewLogsDeleted: viewLogCleanup.deletedCount || 0,
      notificationsDeleted: notificationCleanup.deletedCount || 0,
      notificationTokensDeleted: tokenCleanup.deletedCount || 0,
      userSubscriptionsCancelled: userSubscriptionCleanup.modifiedCount || 0,
      completedAt: deletedAt,
    };
    const deletionReason = [reason, note].filter(Boolean).join(" - ").slice(0, 500);

    user.accountDeletion = {
      isDeleted: true,
      requestedAt: deletedAt,
      confirmedAt: deletedAt,
      deletedAt,
      reason: deletionReason,
      originalEmail: user.email,
      originalPhone: user.phone,
      originalCountryCode: user.countryCode,
      originalCountryIso: user.countryIso,
      snapshot,
      cleanupSummary,
    };
    user.isActive = false;
    user.blockedAt = deletedAt;
    user.blockedBy = adminId || null;
    user.blockReason = "Account deleted by admin";
    user.fullName = "Deleted User";
    user.email = `deleted+${String(user._id)}@gulfincart.deleted`;
    user.phone = `deleted-${String(user._id)}`;
    user.profileImage = { url: "", key: "" };
    user.dealerProfile = {
      dealer: null,
      businessName: "",
      tradeLicenseDocumentUrl: "",
    };
    user.isEmailVerified = false;
    user.isPhoneVerified = false;
    user.emailVerificationTokenHash = null;
    user.emailVerificationExpiresAt = null;
    user.phoneOtpHash = null;
    user.phoneOtpVerificationId = null;
    user.phoneOtpProvider = null;
    user.phoneOtpExpiresAt = null;
    user.passwordResetOtpHash = null;
    user.passwordResetOtpVerificationId = null;
    user.passwordResetOtpExpiresAt = null;
    user.passwordResetTokenHash = null;
    user.passwordResetTokenExpiresAt = null;

    await user.save({ session });
    await session.commitTransaction();
    await deleteStoredFilesSafely(fileKeysToDelete);

    return {
      deleted: true,
      deletedAt,
      cleanupSummary,
    };
  } catch (error) {
    await session.abortTransaction();
    throw error;
  } finally {
    session.endSession();
  }
};

export const blockUserService = async (payload = {}) => {
  const userId = payload.userId || payload.id || payload._id;
  const shouldBlock = payload.isBlocked ?? payload.blocked ?? true;

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw ApiError(400, "Valid user id is required");
  }

  const reason = String(payload.reason || "").trim();

  if (reason.length > 300) {
    throw ApiError(400, "Block reason must be 300 characters or less");
  }

  const user = await User.findById(userId);

  if (!user) {
    throw ApiError(404, "User account not found");
  }

  if (user.accountDeletion?.isDeleted) {
    throw ApiError(410, "This account has been deleted");
  }

  const isBlocked =
    shouldBlock === true || String(shouldBlock).toLowerCase() === "true";

  user.isActive = !isBlocked;
  user.blockedAt = isBlocked ? new Date() : null;
  user.blockedBy = isBlocked && payload.adminId ? payload.adminId : null;
  user.blockReason = isBlocked ? reason : "";

  await user.save();

  return serializeUser(user);
};
