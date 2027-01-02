import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import mongoose from "mongoose";
import { recentViewedListingsQuerySchema } from "../src/modules/vehicleListing/vehicleListing.validation.js";
import * as publicMarketplaceMatch from "../src/utils/publicMarketplaceMatch.js";
import { buildListingSlug, buildSellerPath, buildSellerSlug, extractObjectIdFromSlug } from "../src/utils/seoSlug.js";

// Exercise the real service with isolated database/translation boundaries,
// without booting payment, storage, Firebase or any external services.
const source = (await readFile(new URL("../src/modules/vehicleListing/vehicleListing.service.js", import.meta.url), "utf8"))
  .replace(/^import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/gm, "")
  .replace(/^export /gm, "");

test("dealer cards regenerate old paths using the same country and seller ID as profiles", async () => {
  const sellerId = "6ae1a33377ce4799f37c74e0";
  const name = "Hamad 89 Cars";
  const location = "Sitra, Bahrain";
  const legacyPath = `/seller/hamad-89-cars-sitra-bahrain-${sellerId}`;
  const cases = [
    { dealerCountry: "Bahrain", sellerCountry: "BH", expectedCountry: "Bahrain" },
    { dealerCountry: "", sellerCountry: "BH", expectedCountry: "BH" },
    { sellerCountryFallback: "BH", expectedCountry: "BH" },
    { expectedCountry: "" },
  ];
  const service = vm.runInNewContext(`${source}\ngetFeaturedDealersService;`, {
    ...publicMarketplaceMatch,
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS", USER: "USER" },
    Dealer: { aggregate: async () => [{ items: cases.map(({ expectedCountry, ...countries }) => ({
      ...countries, sellerId, name, location, canonicalPath: legacyPath, sellerPath: legacyPath,
    })) }] },
    buildSellerSlug,
    translateDocuments: async ({ documents }) => {
      for (const item of documents) item.name = "Translated name";
    },
  });

  const { items } = await service({}, "ar");
  for (const [index, { expectedCountry }] of cases.entries()) {
    const path = buildSellerPath({ id: sellerId, name, countryIso: expectedCountry });
    assert.equal(items[index].canonicalPath, path);
    assert.equal(items[index].sellerPath, path);
    assert.equal(items[index].location, location);
  }
});

test("dealer directory and featured dealers filter by business country before pagination", async () => {
  let pipeline;
  const service = vm.runInNewContext(`${source}\ngetFeaturedDealersService;`, {
    ...publicMarketplaceMatch,
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS", USER: "USER" },
    Dealer: { aggregate: async (stages) => {
      pipeline = stages;
      return [];
    } },
    translateDocuments: async () => {},
  });

  for (const featuredOnly of [false, true]) {
    await service({ country: "Bahrain", featuredOnly, q: "Motors" });
    const match = pipeline[0].$match;
    // A dealer matches through its main address or any of its country offices.
    const countryCondition = match.$and.find((condition) =>
      condition.$or?.some((filter) => filter["offices.country"]),
    );
    const mainCountries = countryCondition.$or.find((filter) => filter["location.country"])["location.country"].$in;
    const officeCountries = countryCondition.$or.find((filter) => filter["offices.country"])["offices.country"].$in;
    for (const countries of [mainCountries, officeCountries]) {
      assert.ok(countries.some((pattern) => pattern.test("Bahrain")));
      assert.ok(countries.some((pattern) => pattern.test("BH")));
      assert.ok(!countries.some((pattern) => pattern.test("Saudi Arabia")));
    }
    const searchCondition = match.$and.find((condition) =>
      condition.$or?.some((filter) => filter["business.name"]),
    );
    assert.ok(searchCondition.$or.some((filter) => filter["business.name"]?.$regex === "Motors"));
    assert.ok(pipeline.at(-1).$facet.total);
  }
});

test("dealer cards show the office in the visitor's country, keeping the profile URL", async () => {
  const sellerId = "6b1fdaeaa34aa86032e5cb70";
  const name = "AutoMax Group";
  const offices = [
    { country: "United Arab Emirates", city: "Dubai" },
    { country: "Saudi Arabia", city: "Riyadh" },
  ];
  const service = vm.runInNewContext(`${source}\ngetFeaturedDealersService;`, {
    ...publicMarketplaceMatch,
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS", USER: "USER" },
    Dealer: { aggregate: async () => [{ items: [{
      dealerCountry: "Saudi Arabia", sellerId, name, location: "Riyadh, Saudi Arabia", offices,
    }] }] },
    buildSellerSlug,
    translateDocuments: async () => {},
  });

  const profilePath = buildSellerPath({ id: sellerId, name, countryIso: "Saudi Arabia" });
  for (const [country, expected] of [
    ["UAE", "Dubai, United Arab Emirates"],
    ["Saudi Arabia", "Riyadh, Saudi Arabia"],
    ["Bahrain", "Riyadh, Saudi Arabia"],
    ["", "Riyadh, Saudi Arabia"],
  ]) {
    const { items } = await service(country ? { country } : {});
    assert.equal(items[0].location, expected, `country=${country}`);
    assert.equal(items[0].canonicalPath, profilePath);
    assert.equal(items[0].offices, undefined);
  }
});

test("recently viewed listings match the selected country and visibility before applying the limit", async () => {
  let pipeline;
  const service = vm.runInNewContext(`${source}\ngetRecentViewedListingsService;`, {
    ...publicMarketplaceMatch,
    mongoose,
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS", USER: "USER" },
    VehicleListing: {},
    ViewLog: { aggregate: async (stages) => {
      pipeline = stages;
      return [];
    } },
    translateDocuments: async () => {},
  });
  const { error, value: query } = recentViewedListingsQuerySchema.validate({ country: " sa ", limit: 12 });
  assert.equal(error, undefined);
  await service("507f1f77bcf86cd799439011", query);

  const lookupIndex = pipeline.findIndex((stage) => stage.$lookup?.as === "listing");
  const limitIndex = pipeline.findIndex((stage) => stage.$limit);
  assert.ok(lookupIndex > 0 && limitIndex > lookupIndex);
  assert.equal(pipeline[limitIndex].$limit, 12);
  const match = pipeline[lookupIndex].$lookup.pipeline[0].$match;
  assert.equal(match.status, "PUBLISHED");
  assert.ok(match["location.country"].$in.some((pattern) => pattern.test("Saudi Arabia")));
  assert.ok(!match["location.country"].$in.some((pattern) => pattern.test("Bahrain")));
});

async function captureSearch(query = {}, userId = null) {
  let itemPipeline;
  let countPipeline;
  class ObjectId {
    constructor(value) { this.value = value; }
    static isValid(value) { return /^[a-f0-9]{24}$/i.test(String(value)); }
    toString() { return this.value; }
  }
  const searchPublicListingsService = vm.runInNewContext(`${source}\nsearchPublicListingsService;`, {
    ...publicMarketplaceMatch,
    mongoose: { Types: { ObjectId } },
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS", USER: "USER" },
    Category: { find: () => ({ select: () => ({ lean: async () => [] }) }) },
    VehicleListing: { aggregate: async (value) => {
      if (value.at(-1).$count === "total") {
        countPipeline = value;
        return [{ total: 55 }];
      }
      itemPipeline = value;
      return [];
    } },
    translateDocuments: async () => {},
  });
  const result = await searchPublicListingsService({ category: "cars", page: 2, limit: 24, ...query }, userId);
  return structuredClone({ itemPipeline, countPipeline, result });
}

test("2027 year filters reach the database query for every vehicle category", async () => {
  for (const category of ["cars", "motorcycles", "commercial-vehicles", "heavy-equipments", "buggy", "caravan"]) {
    const { countPipeline } = await captureSearch({ category, minYear: "2027", maxYear: "2027" });
    assert.deepEqual(countPipeline[0].$match["vehicleInfo.manufacturingYear"], { $gte: 2027, $lte: 2027 });
  }
});

test("category browsing joins only the requested page and counts all matching listings", async () => {
  const { itemPipeline, countPipeline, result } = await captureSearch({ country: "Saudi Arabia", minPrice: "1000" });
  assert.equal(countPipeline.some((stage) => stage.$lookup), false);
  assert.equal(countPipeline.some((stage) => stage.$set || stage.$sort), false);
  assert.deepEqual(countPipeline.at(-1), { $count: "total" });
  const items = itemPipeline.slice(1);
  assert.ok(items[0].$set.isBumpedToTop);
  assert.deepEqual(items.slice(2, 4), [{ $skip: 24 }, { $limit: 24 }]);
  assert.ok(items[4].$set.isFeatured);
  assert.equal(items.filter((stage) => stage.$lookup).length, 5);
  assert.deepEqual(result.pagination, {
    page: 2, limit: 24, totalItems: 55, totalPages: 3,
    hasNextPage: true, hasPreviousPage: true,
  });
  assert.deepEqual(itemPipeline[0], countPipeline[0]);
  assert.ok(countPipeline[0].$match["location.country"].$in.some((pattern) => pattern.test("Saudi Arabia")));
  assert.equal(countPipeline[0].$match.status, "PUBLISHED");
  assert.equal(countPipeline[0].$match.isBlocked, false);
  assert.deepEqual(countPipeline[0].$match["pricing.price"], { $gte: 1000 });
});

for (const [query, earlyJoins] of [
  [{ q: "Toyota Corolla" }, ["categories", "brands", "catalogmodels", "users"]],
  [{ sellerType: "owner" }, ["users"]],
  [{ sellerType: "dealer,owner" }, ["users"]],
]) {
  test(`matching joins run before counting and other joins only run on the page: ${JSON.stringify(query)}`, async () => {
    const { itemPipeline, countPipeline } = await captureSearch(query, "507f1f77bcf86cd799439011");
    const getJoins = (stages) => stages.flatMap(({ $lookup }) => $lookup ? [$lookup.from] : []);
    assert.deepEqual(getJoins(countPipeline), earlyJoins);
    assert.ok(countPipeline.at(-2).$match.$and.length);
    assert.deepEqual(countPipeline.at(-1), { $count: "total" });
    const items = itemPipeline.slice(countPipeline.length - 1);
    assert.deepEqual(items.slice(2, 4), [{ $skip: 24 }, { $limit: 24 }]);
    assert.deepEqual(getJoins(items.slice(4)), [
      ...["categories", "brands", "catalogmodels", "users"].filter((name) => !earlyJoins.includes(name)),
      "dealers", "savedvehicles",
    ]);
  });
}

test("dealer-only filtering does not join owners before counting", async () => {
  const { itemPipeline, countPipeline } = await captureSearch({ sellerType: "dealer" });
  assert.deepEqual(countPipeline[0].$match.$and.at(-1), {
    $or: [{ listingSource: "DEALER_BUSINESS" }, { createdByAdmin: true }],
  });
  assert.equal(countPipeline.some((stage) => stage.$lookup), false);
  assert.equal(itemPipeline.slice(5).filter((stage) => stage.$lookup).length, 5);
});

test("featured eligibility and promotion ordering are retained before pagination", async () => {
  const { itemPipeline, countPipeline } = await captureSearch({ featured: "true" });
  assert.ok(countPipeline.some((stage) => stage.$match?.isFeatured === true));
  const items = itemPipeline.slice(countPipeline.length - 1);
  assert.deepEqual(items.find((stage) => stage.$sort).$sort, {
    isBumpedToTop: -1, isFeatured: -1, publishedAt: -1, createdAt: -1, _id: -1,
  });
  assert.ok(items[0].$set.isBumpedToTop);
  assert.deepEqual(items.slice(2, 4), [{ $skip: 24 }, { $limit: 24 }]);
});

test("most viewed sorting is preserved in the paginated result branch", async () => {
  const { itemPipeline } = await captureSearch({ sort: "views" });
  const items = itemPipeline.slice(1);
  assert.deepEqual(items[0], {
    $sort: { viewCount: -1, publishedAt: -1, createdAt: -1, _id: -1 },
  });
  assert.deepEqual(items.slice(1, 3), [{ $skip: 24 }, { $limit: 24 }]);
  assert.ok(items[3].$set.isFeatured);
  assert.ok(items[4].$set.isBumpedToTop);
});

async function captureSellerProfile(query = {}) {
  const pipelines = [];
  const sellerId = "6ae1a33377ce4799f37c74e0";
  const visitorId = "507f1f77bcf86cd799439011";
  const item = {
    id: "612345678901234567890123",
    title: "Toyota Camry",
    image: "https://example.test/camry.webp",
    isSaved: true,
  };
  const stats = { totalListings: 55, vehicleListings: 44, equipmentListings: 8 };
  const seller = { _id: sellerId, fullName: "Dealer owner", accountType: "DEALER" };
  const dealer = {
    _id: "6ae1a33377ce4799f37c74e1",
    status: "APPROVED",
    business: { name: "Example Motors", website: "https://example.test", instagram: "example" },
    location: { city: "Manama", country: "Bahrain" },
    branding: { showroomGallery: ["https://example.test/gallery.webp"] },
    selectedPlan: { plan: "selected" },
    rating: { average: 4.5, count: 5 },
  };
  const service = vm.runInNewContext(`${source}\ngetPublicSellerProfileService;`, {
    ...publicMarketplaceMatch,
    createHash,
    mongoose: { Types: { ObjectId: class {
      constructor(value) { this.value = value; }
      static isValid(value) { return /^[a-f0-9]{24}$/i.test(value); }
    } } },
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS" },
    buildListingSlug,
    buildSellerSlug,
    extractObjectIdFromSlug,
    User: { findOne: () => ({ select: () => ({ lean: async () => seller }) }) },
    Dealer: { findOne: () => ({ sort: () => ({ select: () => ({ lean: async () => dealer }) }) }) },
    DealerSubscription: { findOne: () => ({ populate: () => ({ sort: () => ({
      lean: async () => ({
        planNameSnapshot: "Premium",
        plan: { themeColor: "#123456", businessFeatures: { websiteLink: true } },
      }),
    }) }) }) },
    SubscriptionPlan: { findById: () => ({ select: () => ({
      lean: async () => ({ businessFeatures: { socialMediaLinks: true } }),
    }) }) },
    DealerRating: { exists: async () => ({ _id: "rating" }) },
    VehicleListing: { aggregate: async (pipeline) => {
      pipelines.push(pipeline);
      return pipeline.at(-1).$facet ? [{ items: [item], metadata: [{ total: 13 }] }] : [stats];
    } },
    translateDocuments: async () => {},
  });
  const result = await service({ sellerId, userId: visitorId, query: { page: 2, limit: 10, ...query } });
  return structuredClone({ pipelines, result });
}

test("public seller profile paginates before card joins and classifies stats by category", async () => {
  const { pipelines: [listings, stats], result } = await captureSellerProfile();
  assert.equal(listings.length, 2);
  const { items, metadata } = listings.at(-1).$facet;
  assert.deepEqual(metadata, [{ $count: "total" }]);
  assert.deepEqual(items.slice(1, 4), [
    { $sort: { isBumpedToTop: -1, publishedAt: -1, createdAt: -1 } },
    { $skip: 10 },
    { $limit: 10 },
  ]);
  assert.deepEqual(items.slice(4).flatMap(({ $lookup }) => $lookup ? [$lookup.from] : []),
    ["categories", "brands", "catalogmodels", "savedvehicles"]);
  assert.equal(stats[1].$group._id, "$category");
  assert.deepEqual(stats.flatMap(({ $lookup }) => $lookup ? [$lookup.from] : []), ["categories"]);
  assert.equal(stats[3].$unwind.preserveNullAndEmptyArrays, true);
  assert.equal(stats.at(-1).$group.totalListings.$sum, "$totalListings");
  assert.equal(stats[1].$group.totalViews, undefined);
  const { totalViews, ...listingStats } = result.stats;
  assert.ok(totalViews >= 100 && totalViews <= 200);
  assert.deepEqual(listingStats, { totalListings: 55, vehicleListings: 44, equipmentListings: 8 });
  assert.deepEqual(result.pagination, {
    page: 2, limit: 10, totalItems: 13, totalPages: 2, hasNextPage: false, hasPreviousPage: true,
  });
  assert.deepEqual(result.seller.dealerPlan.businessFeatures, { websiteLink: true, socialMediaLinks: true });
  assert.equal(result.seller.dealerPlan.themeColor, "#123456");
  assert.equal(result.seller.hasRated, true);
  assert.equal(result.seller.instagram, "example");
  assert.equal(result.items[0].isSaved, true);
});

test("seller filters join only the fields needed for matching before the exact count", async () => {
  for (const [query, joins] of [
    [{ categoryGroup: "equipment", condition: "USED" }, ["categories"]],
    [{ q: "Camry" }, ["brands", "catalogmodels"]],
    [{ categoryGroup: "vehicles", q: "Camry" }, ["categories", "brands", "catalogmodels"]],
  ]) {
    const { pipelines: [listings, stats] } = await captureSellerProfile(query);
    assert.deepEqual(listings.flatMap(({ $lookup }) => $lookup ? [$lookup.from] : []), joins);
    assert.equal(listings[0].$match.condition, query.condition);
    assert.equal(stats[0].$match.condition, undefined);
    assert.deepEqual(listings.at(-1).$facet.metadata, [{ $count: "total" }]);
    assert.equal(listings.at(-1).$facet.items.filter((stage) => stage.$lookup?.from === "savedvehicles").length, 1);
  }
});

test("dealer profile views start with a stable baseline and count each eligible visitor once per hour", async () => {
  const sellerId = "6ae1a33377ce4799f37c74e0";
  const dealer = { _id: "6ae1a33377ce4799f37c74e1" };
  let activeOwner = true;
  let recentVisitors = [];
  const dealerQuery = (read) => ({
    sort: () => dealerQuery(read),
    select: () => ({ lean: async () => read() }),
  });
  const trackView = vm.runInNewContext(`${source}\nrecordPublicDealerProfileViewService;`, {
    ...publicMarketplaceMatch,
    createHash,
    mongoose,
    extractObjectIdFromSlug,
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS", USER: "USER" },
    ApiError: (status, message) => Object.assign(new Error(message), { status }),
    User: { exists: async () => activeOwner },
    Dealer: {
      findOne: () => dealerQuery(() => ({ ...dealer })),
      findOneAndUpdate: (match, [update], options) => dealerQuery(() => {
        assert.equal(match._id, dealer._id);
        assert.equal(match.status, "APPROVED");
        assert.equal(match.isPublished, true);
        assert.equal(options.timestamps, false);
        const { key, viewedAt: { $gte: cutoff } } = match.recentProfileVisitors.$not.$elemMatch;
        if (recentVisitors.some((view) => view.key === key && view.viewedAt >= cutoff)) return null;

        const { profileVisitCount, recentProfileVisitors } = update.$set;
        const [[visitCountField, initialCount], increment] = [
          profileVisitCount.$add[0].$ifNull,
          profileVisitCount.$add[1],
        ];
        assert.equal(visitCountField, "$profileVisitCount");
        assert.equal(recentProfileVisitors.$concatArrays[0].$filter.cond.$gte[1], cutoff);
        recentVisitors = recentVisitors
          .filter(({ viewedAt }) => viewedAt >= cutoff)
          .concat(recentProfileVisitors.$concatArrays[1]);
        dealer.profileVisitCount = (dealer.profileVisitCount ?? initialCount) + increment;
        return { ...dealer };
      }),
    },
  });

  const owner = { userId: sellerId };
  const guest = { ip: "192.0.2.1" };
  const { totalViews: baseline } = await trackView(sellerId, owner);
  assert.ok(baseline >= 100 && baseline <= 200);
  assert.equal((await trackView(sellerId, { ...guest, accountType: "ADMIN" })).totalViews, baseline);
  assert.equal((await trackView(sellerId, {})).totalViews, baseline);
  const simultaneous = await Promise.all([trackView(sellerId, guest), trackView(sellerId, guest)]);
  assert.deepEqual(simultaneous.map(({ totalViews }) => totalViews), [baseline + 1, baseline + 1]);
  assert.equal((await trackView(sellerId, { userId: "507f1f77bcf86cd799439011" })).totalViews, baseline + 2);
  for (const visit of recentVisitors) visit.viewedAt = new Date(Date.now() - 61 * 60 * 1000);
  assert.equal((await trackView(sellerId, guest)).totalViews, baseline + 3);
  assert.equal(recentVisitors.length, 1);
  activeOwner = false;
  await assert.rejects(trackView(sellerId, guest), { status: 404 });
});
