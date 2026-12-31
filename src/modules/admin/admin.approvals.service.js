import Advertisement from "../advertisement/advertisement.model.js";
import Dealer from "../dealer/dealer.model.js";
import User from "../user/user.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import { WalletWithdrawalRequest } from "../wallet/wallet.model.js";
import { ACTIVE_ADVERTISEMENT_CATEGORIES } from "../advertisementSubscription/advertisementSubscription.constants.js";
import { applyLocationCountryMatch, getNormalizedAdminCountry } from "../../utils/adminCountryFilter.js";

export const getPendingApprovalCountsService = async ({ country = "" } = {}) => {
  const normalizedCountry = getNormalizedAdminCountry(country);
  // Dealer verification uses the applicant's country, not the business address.
  const dealerCountryFilter = normalizedCountry
    ? { user: { $in: await User.distinct("_id", {
        countryIso: normalizedCountry.iso,
        "accountDeletion.isDeleted": { $ne: true },
      }) } }
    : {};
  const advertisementFilter = {
    isDeleted: false,
    status: "PENDING",
    category: { $in: ACTIVE_ADVERTISEMENT_CATEGORIES },
  };
  const userCountryStages = (localField) => normalizedCountry ? [
    { $lookup: {
      from: User.collection.name,
      localField,
      foreignField: "_id",
      as: "applicantCountry",
      pipeline: [{ $project: { countryIso: 1 } }],
    } },
  ] : [];

  const [dealers, vehicles, advertisements, withdrawals] = await Promise.all([
    Dealer.countDocuments({
      ...dealerCountryFilter,
      $or: [
        { status: "PENDING_VERIFICATION" },
        { "pendingProfileChanges.changes": { $exists: true, $ne: null } },
      ],
    }),
    VehicleListing.countDocuments(applyLocationCountryMatch({
      isDeleted: false,
      status: "PENDING_REVIEW",
    }, country)),
    Advertisement.aggregate([
      { $match: advertisementFilter },
      ...userCountryStages("createdByUser"),
      ...(normalizedCountry ? [{ $match: { $or: [
        { "details.countryIso": normalizedCountry.iso },
        { $and: [
          { $or: [
            { "details.countryIso": { $exists: false } },
            { "details.countryIso": null },
            { "details.countryIso": "" },
          ] },
          { "applicantCountry.countryIso": normalizedCountry.iso },
        ] },
      ] } }] : []),
      { $count: "total" },
    ]),
    WalletWithdrawalRequest.aggregate([
      { $match: { status: "PENDING" } },
      ...userCountryStages("user"),
      ...(normalizedCountry ? [{ $match: { "applicantCountry.countryIso": normalizedCountry.iso } }] : []),
      { $count: "total" },
    ]),
  ]);

  return { dealers, vehicles, advertisements: advertisements[0]?.total || 0, withdrawals: withdrawals[0]?.total || 0 };
};
