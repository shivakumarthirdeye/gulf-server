import Dealer from "../dealer/dealer.model.js";
import User from "../user/user.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import SiteVisitor from "./siteVisitor.model.js";
import ApiError from "../../utils/ApiError.js";
import { ADMIN_COUNTRY_ISOS, normalizeAdminCountryFilter } from "../../utils/adminCountryFilter.js";
import {
  getPublicDealerEligibilityStages,
  getPublicVisibleListingMatch,
  getPublishedDealerMatch,
} from "../../utils/publicMarketplaceMatch.js";

const resolveCountryIso = (value) => {
  if (value === undefined) return null;
  const countryIso = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!ADMIN_COUNTRY_ISOS.includes(countryIso)) {
    throw ApiError(400, "Country must be a supported GCC country code");
  }
  return countryIso;
};

export const recordSiteVisitorService = async (visitorId, country) => {
  if (typeof visitorId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitorId)) {
    throw ApiError(400, "A valid browser visitor ID is required");
  }

  const countryIso = resolveCountryIso(country);
  const filter = { _id: visitorId.toLowerCase() };
  const countryUpdate = countryIso ? { $addToSet: { countryIsos: countryIso } } : {};

  try {
    await SiteVisitor.updateOne(
      filter,
      { $setOnInsert: { createdAt: new Date() }, ...countryUpdate },
      { upsert: true },
    );
  } catch (error) {
    if (error.code !== 11000) throw error;
    // Requests from two markets can race to insert the same browser.
    if (countryIso) await SiteVisitor.updateOne(filter, countryUpdate);
  }
  return countryIso;
};

export const getHomeStatsService = async (country) => {
  const countryIso = resolveCountryIso(country);
  const locationMatch = countryIso ? {
    "location.country": {
      $in: normalizeAdminCountryFilter(countryIso).aliases.map((alias) => new RegExp(`^${alias}$`, "i")),
    },
  } : {};
  const activeListingMatch = countryIso ? getPublicVisibleListingMatch() : {
    isDeleted: false,
    status: "PUBLISHED",
    isActive: true,
    isBlocked: false,
  };
  const dealerMatch = { ...getPublishedDealerMatch(), ...locationMatch };

  const [
    activeListings,
    registeredUsers,
    dealersAndShowrooms,
    vehiclesSold,
    visitors,
    countryVisitors,
  ] = await Promise.all([
    VehicleListing.countDocuments({ ...activeListingMatch, ...locationMatch }),
    User.countDocuments({
      isActive: true,
      "accountDeletion.isDeleted": { $ne: true },
      ...(countryIso ? { countryIso } : {}),
    }),
    countryIso
      ? Dealer.aggregate([
          { $match: dealerMatch },
          ...getPublicDealerEligibilityStages(),
          { $count: "total" },
        ]).then(([result]) => result?.total ?? 0)
      : Dealer.countDocuments(dealerMatch),
    VehicleListing.countDocuments({
      isDeleted: false,
      isSold: true,
      ...locationMatch,
    }),
    SiteVisitor.countDocuments({}),
    countryIso ? SiteVisitor.countDocuments({ countryIsos: countryIso }) : null,
  ]);

  return {
    activeListings,
    registeredUsers,
    dealersAndShowrooms,
    vehiclesSold,
    visitors,
    gccCountries: ADMIN_COUNTRY_ISOS.length,
    ...(countryIso ? { countryIso, countryVisitors } : {}),
  };
};
