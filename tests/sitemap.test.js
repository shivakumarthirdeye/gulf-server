import assert from "node:assert/strict";
import test from "node:test";
import Blog from "../src/modules/blog/blog.model.js";
import Dealer from "../src/modules/dealer/dealer.model.js";
import User from "../src/modules/user/user.model.js";
import VehicleListing from "../src/modules/vehicleListing/vehicleListing.model.js";
import { getSitemapUrlsService } from "../src/modules/sitemap/sitemap.service.js";

test("only public listings and approved published dealers with active accounts enter the sitemap", async (t) => {
  const updatedAt = new Date("2026-10-19T00:00:00.000Z");
  const publishedAt = new Date("2026-10-10T00:00:00.000Z");
  const listing = { _id: "507f1f77bcf86cd799439011", vehicleInfo: { title: "Test Car" }, publishedAt, updatedAt };
  const user = { _id: "507f1f77bcf86cd799439012", fullName: "Dealer Name", currentCountryIso: "AE" };
  const dealer = { user, business: {}, location: {}, updatedAt };
  const chain = (rows, populate) => ({
    select() { return this; },
    populate(options) { populate?.(options); return this; },
    sort() { return this; },
    async lean() { return rows; },
  });
  let listingMatch;
  t.mock.method(VehicleListing, "find", (match) => {
    listingMatch = match;
    assert.equal(match.status, "PUBLISHED");
    assert.equal(match.isDeleted, false);
    assert.equal(match.isActive, true);
    assert.equal(match.isBlocked, false);
    assert.deepEqual(match.isSold, { $ne: true });
    assert.equal(match.$or.length, 3);
    assert.ok(match.$or[2].expiresAt.$gt instanceof Date);
    return chain([listing]);
  });
  t.mock.method(Dealer, "find", (match) => {
    assert.deepEqual(match, { status: "APPROVED", isPublished: true, isDeleted: { $ne: true } });
    // The dealer has no listings; null users represent inactive or missing accounts.
    return chain([dealer, { ...dealer }, { ...dealer, user: null }], (options) => {
      assert.equal(options.path, "user");
      assert.equal(options.model, User);
      assert.deepEqual(options.match, { isActive: true });
    });
  });
  t.mock.method(Blog, "find", (match) => {
    assert.equal(match.status, "published");
    assert.ok(match.publishedAt.$lte instanceof Date);
    return chain([
      {
        slug: "car-guide", countryCode: "ae", status: "published", coverImage: "/blogs/guide.jpg",
        title: "Car guide", summary: "How to buy a car", content: "<p>Buy a car</p>",
        updatedAt, publishedAt,
        translations: { ar: {
          title: { source: "Car guide", value: "دليل السيارات" },
          summary: { source: "How to buy a car", value: "طريقة شراء سيارة" },
          content: { source: "<p>Buy a car</p>", value: "<p>اشتر سيارة</p>", version: 1 },
        } },
      },
      {
        slug: "missing-cover", countryCode: "bh", status: "published",
        title: "Car guide", summary: "How to buy a car", content: "<p>Buy a car</p>", publishedAt,
      },
    ]);
  });
  t.mock.method(VehicleListing, "exists", async (match) => {
    assert.deepEqual(match, { createdByAdmin: true, ...listingMatch });
    return { _id: listing._id };
  });

  const result = await getSitemapUrlsService();
  assert.deepEqual(result.listings.map(({ path }) => path), ["/listing/test-car-507f1f77bcf86cd799439011"]);
  assert.deepEqual(result.sellers.map(({ path }) => path), ["/seller/gulfincart", "/seller/dealer-name-ae-507f1f77bcf86cd799439012"]);
  assert.equal(result.listings[0].lastModified, publishedAt.toISOString());
  assert.equal(result.sellers[0].lastModified, undefined, "platform pages must not invent an update date");
  assert.equal(result.sellers[1].lastModified, updatedAt.toISOString());
  assert.deepEqual(result.blogs.map(({ path }) => path), [
    "/blogs?country=ae", "/blogs/car-guide?country=ae", "/blogs/car-guide?country=ae&lang=ar",
  ]);
  assert.equal(result.blogs[2].lastModified, updatedAt.toISOString());
  assert.equal(result.total, 6);

  listing.updatedAt = new Date("2026-10-21T00:00:00.000Z");
  assert.deepEqual((await getSitemapUrlsService()).listings, result.listings);
  listing.contentModifiedAt = new Date("2026-10-22T12:34:56.000Z");
  assert.equal((await getSitemapUrlsService()).listings[0].lastModified, listing.contentModifiedAt.toISOString());
});

test("listing saves timestamp meaningful changes and ignore operational writes and identical sections", async (t) => {
  const listing = VehicleListing.hydrate({
    _id: "507f1f77bcf86cd799439011",
    listingId: "test-listing",
    createdByAdmin: true,
    status: "PUBLISHED",
    vehicleInfo: { description: "Original description" },
    media: { images: [{ url: "https://example.com/first.jpg" }] },
  });
  const changes = [];
  t.mock.method(VehicleListing.collection, "updateOne", async (_filter, update) => {
    changes.push(update);
    return { matchedCount: 1 };
  });

  listing.viewCount += 1;
  listing.translations = { ar: {} };
  listing.vehicleInfo = listing.vehicleInfo.toObject();
  listing.markModified("vehicleInfo");
  await listing.save();
  assert.equal(changes.at(-1).$set.contentModifiedAt, undefined);

  listing.vehicleInfo.description = "Updated description";
  await listing.save();
  assert.ok(changes.at(-1).$set.contentModifiedAt instanceof Date);

  listing.media.images.push({ url: "https://example.com/second.jpg" });
  await listing.save();
  assert.ok(changes.at(-1).$set.contentModifiedAt instanceof Date);

  const lastModified = listing.contentModifiedAt;
  listing.vehicleInfo.mobileNumber = "+97336001234";
  await listing.save();
  assert.equal(changes.at(-1).$set.contentModifiedAt, undefined);
  assert.equal(listing.contentModifiedAt, lastModified);
});
