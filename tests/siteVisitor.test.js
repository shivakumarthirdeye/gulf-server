import assert from "node:assert/strict";
import test from "node:test";
import SiteVisitor from "../src/modules/homeStats/siteVisitor.model.js";
import Dealer from "../src/modules/dealer/dealer.model.js";
import User from "../src/modules/user/user.model.js";
import VehicleListing from "../src/modules/vehicleListing/vehicleListing.model.js";
import { getHomeStatsService, recordSiteVisitorService } from "../src/modules/homeStats/homeStats.service.js";

const visitorId = "12345678-1234-4234-8234-123456789abc";

test("visitor retries upsert the same unique browser record", async (t) => {
  const ids = new Set();
  t.mock.method(SiteVisitor, "updateOne", async (filter, update, options) => {
    assert.equal(options.upsert, true);
    assert.ok(update.$setOnInsert.createdAt instanceof Date);
    ids.add(filter._id);
  });
  await Promise.all([recordSiteVisitorService(visitorId), recordSiteVisitorService(visitorId.toUpperCase())]);
  assert.equal(ids.size, 1);
});

test("invalid IDs are rejected before database access", async () => {
  for (const value of [null, {}, "", "arbitrary", "12345678-1234-1234-8234-123456789abc"]) {
    await assert.rejects(recordSiteVisitorService(value), { statusCode: 400 });
  }
});

test("duplicate-key races succeed; database failures remain retryable", async (t) => {
  const stub = t.mock.method(SiteVisitor, "updateOne", async () => { throw Object.assign(Error("duplicate"), { code: 11000 }); });
  await recordSiteVisitorService(visitorId);
  stub.mock.mockImplementation(async () => { throw Error("database unavailable"); });
  await assert.rejects(recordSiteVisitorService(visitorId), /database unavailable/);
});

test("a returning browser stays one global visitor and counts once in each new market", async (t) => {
  const browsers = new Map([[visitorId, { createdAt: new Date(0) }]]);
  t.mock.method(SiteVisitor, "updateOne", async (filter, update, options) => {
    let browser = browsers.get(filter._id);
    if (!browser && options?.upsert) {
      browser = { ...update.$setOnInsert };
      browsers.set(filter._id, browser);
    }
    const countryIso = update.$addToSet?.countryIsos;
    if (countryIso) {
      browser.countryIsos ??= new Set();
      browser.countryIsos.add(countryIso);
    }
  });

  await Promise.all([
    recordSiteVisitorService(visitorId, " bh "),
    recordSiteVisitorService(visitorId.toUpperCase(), "BH"),
    recordSiteVisitorService(visitorId, "SA"),
  ]);
  assert.equal(browsers.size, 1);
  assert.equal(browsers.get(visitorId).createdAt.getTime(), 0);
  assert.deepEqual(browsers.get(visitorId).countryIsos, new Set(["BH", "SA"]));
});

test("a country visit that races with another insert still adds its country", async (t) => {
  const calls = [];
  t.mock.method(SiteVisitor, "updateOne", async (...args) => {
    calls.push(args);
    if (calls.length === 1) throw Object.assign(Error("duplicate"), { code: 11000 });
  });

  assert.equal(await recordSiteVisitorService(visitorId, "QA"), "QA");
  assert.deepEqual(calls[1], [{ _id: visitorId }, { $addToSet: { countryIsos: "QA" } }]);
});

test("invalid country codes are rejected before database access", async () => {
  for (const value of [null, "", "JO", "Bahrain", ["BH", "SA"], { countryIso: "BH" }]) {
    await assert.rejects(recordSiteVisitorService(visitorId, value), { statusCode: 400 });
    await assert.rejects(getHomeStatsService(value), { statusCode: 400 });
  }
});

test("home visitors comes from browser records independently of listing/ad views", async (t) => {
  t.mock.method(SiteVisitor, "countDocuments", async () => 17);
  t.mock.method(VehicleListing, "countDocuments", async () => 2);
  t.mock.method(User, "countDocuments", async () => 3);
  t.mock.method(Dealer, "countDocuments", async () => 4);
  assert.deepEqual(await getHomeStatsService(), {
    visitors: 17, activeListings: 2, registeredUsers: 3,
    dealersAndShowrooms: 4, vehiclesSold: 2, gccCountries: 6,
  });
});

test("scoped home stats use the selected marketplace while keeping global visitors and GCC coverage", async (t) => {
  const countries = ["Bahrain", "KSA"];
  const matchingCountries = (match) => countries.filter((country) =>
    match["location.country"].$in.some((pattern) => pattern.test(country)),
  );
  t.mock.method(VehicleListing, "countDocuments", async (match) => {
    if (match.status === "PUBLISHED") {
      assert.deepEqual(match.isSold, { $ne: true });
      assert.ok(match.$or.some((condition) => condition.expiresAt?.$gt instanceof Date));
    } else {
      assert.equal(match.isSold, true);
    }
    return matchingCountries(match).length;
  });
  t.mock.method(User, "countDocuments", async (match) => {
    assert.equal(match.isActive, true);
    assert.deepEqual(match["accountDeletion.isDeleted"], { $ne: true });
    assert.ok(!Object.hasOwn(match, "currentCountryIso"));
    return { BH: 2, SA: 3 }[match.countryIso] ?? 0;
  });
  t.mock.method(Dealer, "aggregate", async (stages) => {
    assert.equal(stages[0].$match.status, "APPROVED");
    assert.equal(stages[0].$match.isPublished, true);
    assert.equal(stages[1].$lookup.pipeline[0].$match.isAddOn, false);
    assert.equal(stages[3].$lookup.pipeline[0].$match.isActive, true);
    assert.deepEqual(stages.at(-1), { $count: "total" });
    return matchingCountries(stages[0].$match).map((country) => ({ total: country === "Bahrain" ? 5 : 6 }));
  });
  t.mock.method(SiteVisitor, "countDocuments", async (match) =>
    match.countryIsos ? ({ BH: 3, SA: 4 }[match.countryIsos] ?? 0) : 17,
  );

  assert.deepEqual(await getHomeStatsService(" bh "), {
    countryIso: "BH", visitors: 17, countryVisitors: 3, activeListings: 1, registeredUsers: 2,
    dealersAndShowrooms: 5, vehiclesSold: 1, gccCountries: 6,
  });
  assert.deepEqual(await getHomeStatsService("SA"), {
    countryIso: "SA", visitors: 17, countryVisitors: 4, activeListings: 1, registeredUsers: 3,
    dealersAndShowrooms: 6, vehiclesSold: 1, gccCountries: 6,
  });
  assert.deepEqual(await getHomeStatsService("OM"), {
    countryIso: "OM", visitors: 17, countryVisitors: 0, activeListings: 0, registeredUsers: 0,
    dealersAndShowrooms: 0, vehiclesSold: 0, gccCountries: 6,
  });
});
