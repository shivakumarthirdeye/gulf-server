import Joi from "joi";
import VehicleListing from "./vehicleListing.model.js";
import ApiError from "../../utils/ApiError.js";

const periods = ["daily", "weekly", "monthly"];
export const updateListingPriceSchema = Joi.object({
  price: Joi.number().positive(),
  rentalPrices: Joi.object({
    daily: Joi.number().positive().allow(null),
    weekly: Joi.number().positive().allow(null),
    monthly: Joi.number().positive().allow(null),
  }).min(1).unknown(false),
}).xor("price", "rentalPrices").unknown(false).prefs({ stripUnknown: false, convert: false });

export const updateListingPriceService = async (listingId, actor, payload) => {
  const { error, value } = updateListingPriceSchema.validate(payload);
  if (error) throw ApiError(400, "Provide only a valid price or rental prices");

  const ownership = actor.adminId
    ? { createdByAdmin: true, createdByAdminId: actor.adminId, owner: null, "filledByAdmin.isFilled": { $ne: true } }
    : { owner: actor.userId };
  if (!actor.adminId && !actor.userId) throw ApiError(403, "Listing owner is required");
  const filter = { _id: listingId, ...ownership, isDeleted: false };
  const listing = await VehicleListing.findOne(filter);
  if (!listing) throw ApiError(404, "Listing not found");
  if (listing.status !== "PUBLISHED") throw ApiError(400, "Only published listing prices can be updated");

  const updates = {};
  if (listing.listingType === "RENT") {
    if (!value.rentalPrices) throw ApiError(400, "Provide rental prices for a rental listing");
    const rates = { ...listing.pricing?.rentalPrices, ...value.rentalPrices };
    const primary = periods.map((period) => rates[period]).find((rate) => Number.isFinite(rate) && rate > 0);
    if (!primary) throw ApiError(400, "At least one rental price is required");
    for (const period of periods) updates[`pricing.rentalPrices.${period}`] = rates[period] ?? null;
    updates["pricing.price"] = primary;
  } else {
    if (value.price === undefined) throw ApiError(400, "Provide a sale price for this listing");
    updates["pricing.price"] = value.price;
  }

  const priceChanged = Object.entries(updates).some(([path, value]) => {
    const current = path === "pricing.price"
      ? listing.pricing?.price
      : listing.pricing?.rentalPrices?.[path.split(".").at(-1)];
    return (current ?? null) !== value;
  });

  // Keep the ownership and publication checks in the write as well.
  const updated = await VehicleListing.findOneAndUpdate(
    { ...filter, status: "PUBLISHED", listingType: listing.listingType, "pricing.price": listing.pricing?.price,
      ...Object.fromEntries(periods.map((period) => [`pricing.rentalPrices.${period}`, listing.pricing?.rentalPrices?.[period] ?? null])) },
    { $set: updates, ...(priceChanged ? { $max: { contentModifiedAt: new Date() } } : {}) },
    { returnDocument: "after", runValidators: true },
  );
  if (!updated) throw ApiError(409, "Listing changed. Refresh and try again");
  return { _id: updated._id, pricing: updated.pricing };
};
