import { MIDDLE_EAST_COUNTRIES } from "../../constant/user.constants.js";
import { getNextSequence } from "../shared/counter/counter.service.js";

export const serializeUser = (user) => {
  if (!user) return null;

  return {
    id: user._id,
    userId: user.userId,
    fullName: user.fullName,
    name: user.fullName,
    email: user.email,
    countryIso: user.countryIso,
    countryCode: user.countryCode,
    phone: user.phone,
    profileImage: user.profileImage || {
      url: "",
      key: "",
    },
    nationality: user.nationality || "",
    preferredLanguage: user.preferredLanguage || "English",
    locationCity: user.locationCity || "",
    currentCountryIso: user.currentCountryIso || "",
    currentCountryCode: user.currentCountryCode || "",
    currentCity: user.currentCity || "",
    accountType: user.accountType,
    role: user.accountType,
    isActive: user.isActive,
    blockedAt: user.blockedAt,
    blockReason: user.blockReason,
    isEmailVerified: user.isEmailVerified,
    isPhoneVerified: user.isPhoneVerified,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
};

export const countrySwitchBranches = MIDDLE_EAST_COUNTRIES.map((country) => ({
  case: {
    $eq: ["$countryIso", country.iso2],
  },
  then: country.name,
}));

export const generateUserId = async () => {
  const USER_COUNTER_KEY = "USER";
  const USER_ID_PREFIX = "USR";
  const USER_ID_LENGTH = 6;
  const sequence = await getNextSequence(USER_COUNTER_KEY);

  return `${USER_ID_PREFIX}-${String(sequence).padStart(USER_ID_LENGTH, "0")}`;
};


export const escapeRegex = (value = "") =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");



