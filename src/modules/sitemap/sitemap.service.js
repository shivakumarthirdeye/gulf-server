import { listPublishedBlogsForSitemap } from "../blog/blog.service.js";
import Dealer from "../dealer/dealer.model.js";
import User from "../user/user.model.js";
import VehicleListing from "../vehicleListing/vehicleListing.model.js";
import { buildListingPath, buildSellerPath } from "../../utils/seoSlug.js";

const getPublicVisibleListingMatch = (now = new Date()) => ({
  isDeleted: false,
  status: "PUBLISHED",
  isActive: true,
  isBlocked: false,
  isSold: { $ne: true },
  $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
});

const toSitemapDate = (...values) =>
  values.find(Boolean)?.toISOString?.();

export const getSitemapUrlsService = async () => {
  const now = new Date();
  const publicListingMatch = getPublicVisibleListingMatch(now);
  const [listings, dealers, hasPlatformListings, blogs] = await Promise.all([
    VehicleListing.find(publicListingMatch)
      .select("_id vehicleInfo location contentModifiedAt publishedAt createdAt")
      .populate("vehicleInfo.brand", "name")
      .populate("vehicleInfo.catalogModel", "name")
      .sort({ publishedAt: -1, contentModifiedAt: -1, _id: -1 })
      .lean(),
    Dealer.find({
      status: "APPROVED",
      isPublished: true,
      isDeleted: { $ne: true },
    })
      .select("_id user business location updatedAt createdAt")
      .populate({
        path: "user",
        model: User,
        match: { isActive: true },
        select: "fullName dealerProfile.businessName currentCountryIso countryIso",
      })
      .sort({ updatedAt: -1, createdAt: -1 })
      .lean(),
    VehicleListing.exists({
      createdByAdmin: true,
      ...publicListingMatch,
    }),
    listPublishedBlogsForSitemap(),
  ]);

  const listingUrls = listings
    .map((listing) => ({
      path: buildListingPath(listing),
      // Older listings have no content edit history. Use their recorded publication date.
      lastModified: toSitemapDate(listing.contentModifiedAt, listing.publishedAt, listing.createdAt),
      changeFrequency: "daily",
      priority: 0.8,
      type: "listing",
    }))
    .filter((item) => item.path);

  const seenSellerIds = new Set();
  const sellerUrls = dealers
    .filter((dealer) => {
      const id = dealer.user?._id?.toString();
      if (!id || seenSellerIds.has(id)) return false;
      seenSellerIds.add(id);
      return true;
    })
    .map((dealer) => ({
      path: buildSellerPath({
        id: dealer.user._id,
        name: dealer.business?.name || dealer.user.dealerProfile?.businessName || dealer.user.fullName,
        country: dealer.location?.country || dealer.user.currentCountryIso || dealer.user.countryIso,
      }),
      lastModified: toSitemapDate(dealer.updatedAt, dealer.createdAt),
      changeFrequency: "weekly",
      priority: 0.7,
      type: "seller",
    }))
    .filter((item) => item.path);

  if (hasPlatformListings) {
    sellerUrls.unshift({
      path: "/seller/gulfincart",
      changeFrequency: "weekly",
      priority: 0.7,
      type: "seller",
    });
  }

  return {
    listings: listingUrls,
    sellers: sellerUrls,
    blogs,
    total: listingUrls.length + sellerUrls.length + blogs.length,
  };
};
