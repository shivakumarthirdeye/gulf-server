import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import VehicleListing from "../src/modules/vehicleListing/vehicleListing.model.js";
import User from "../src/modules/user/user.model.js";
import Admin from "../src/modules/admin/admin.model.js";
import userRoutes from "../src/modules/vehicleListing/vehicleListing.routes.js";
import adminRoutes from "../src/modules/vehicleListing/vehicleListing.admin.routes.js";
import validateRequest from "../src/middlewares/validateRequest.middleware.js";
import { updateListingPriceSchema, updateListingPriceService } from "../src/modules/vehicleListing/vehicleListing.price.js";

const read = (object, path) => path.split(".").reduce((value, key) => value?.[key], object);
const matches = (listing, filter) => Object.entries(filter).every(([key, expected]) => {
  const actual = read(listing, key);
  if (expected && typeof expected === "object" && "$ne" in expected) return actual !== expected.$ne;
  return expected === null ? actual == null : actual === expected;
});
const fixture = (overrides = {}) => ({
  _id: "listing", owner: "owner", isDeleted: false, status: "PUBLISHED", listingType: "SALE",
  category: "cars", vehicleInfo: { title: "Original" }, isActive: true, isSold: false,
  pricing: { price: 100, currency: "BHD", isNegotiable: true, rentalPrices: { daily: null, weekly: null, monthly: null } },
  ...overrides,
});

const withListing = async (t, listing, action, { conflict = false } = {}) => {
  const writes = [];
  t.mock.method(VehicleListing, "findOne", async (filter) => matches(listing, filter) ? structuredClone(listing) : null);
  t.mock.method(VehicleListing, "findOneAndUpdate", async (filter, update, options) => {
    writes.push({ filter, update, options });
    if (conflict || !matches(listing, filter)) return null;
    for (const [path, value] of Object.entries(update.$set)) {
      const keys = path.split(".");
      const key = keys.pop();
      keys.reduce((object, part) => object[part] ??= {}, listing)[key] = value;
    }
    return listing;
  });
  try { await action(writes); } finally { t.mock.restoreAll(); }
};

test("price request rejects extra fields even with the app's stripUnknown middleware", () => {
  for (const payload of [
    {}, { price: 0 }, { price: -1 }, { price: "200" }, { price: Infinity }, { price: NaN },
    { price: null }, { price: 200, currency: "USD" }, { price: 200, isNegotiable: false },
    { price: 200, status: "DRAFT" }, { price: 200, vehicleInfo: { title: "Changed" } },
    { price: 200, rentalPrices: { daily: 10 } }, { rentalPrices: {} },
    { rentalPrices: { daily: 10, unexpected: 20 } }, { rentalPrices: { daily: -10 } },
  ]) {
    let failure;
    validateRequest(updateListingPriceSchema)({ body: payload }, {}, (error) => { failure = error; });
    assert.equal(failure?.statusCode, 400, JSON.stringify(payload));
  }
});

for (const category of ["cars", "bikes", "trucks", "heavy-equipment", "boats", "caravans", "buggies", "special-numbers"]) {
  test(`owner can update ${category} sale price without changing other fields`, async (t) => {
    const listing = fixture({ category });
    const before = structuredClone(listing);
    await withListing(t, listing, async (writes) => {
      const result = await updateListingPriceService("listing", { userId: "owner" }, { price: 250.125 });
      assert.deepEqual(writes[0].update.$set, { "pricing.price": 250.125 });
      assert.ok(writes[0].update.$max.contentModifiedAt instanceof Date);
      assert.equal(writes[0].filter.owner, "owner");
      assert.equal(writes[0].filter.status, "PUBLISHED");
      before.pricing.price = 250.125;
      assert.deepEqual(listing, before);
      assert.deepEqual(result, { _id: "listing", pricing: listing.pricing });
    });
  });
}

test("dealer business and admin-filled listings retain their user's price access", async (t) => {
  for (const extra of [{ listingSource: "DEALER_BUSINESS" }, { createdByAdmin: true, createdByAdminId: "admin", filledByAdmin: { isFilled: true } }]) {
    await withListing(t, fixture(extra), async () => {
      await updateListingPriceService("listing", { userId: "owner" }, { price: 200 });
    });
  }
});

test("other owners, other admins and missing identities cannot update prices", async (t) => {
  for (const actor of [{ userId: "other" }, { adminId: "admin" }, {}]) {
    await withListing(t, fixture(), async (writes) => {
      await assert.rejects(updateListingPriceService("listing", actor, { price: 200 }), (error) => [403, 404].includes(error.statusCode));
      assert.equal(writes.length, 0);
    });
  }
});

test("admin can update only their own platform listing", async (t) => {
  const base = { owner: null, createdByAdmin: true, createdByAdminId: "admin", filledByAdmin: { isFilled: false } };
  await withListing(t, fixture(base), async () => {
    await updateListingPriceService("listing", { adminId: "admin" }, { price: 200 });
  });
  for (const override of [{ createdByAdminId: "other" }, { owner: "owner" }, { filledByAdmin: { isFilled: true } }]) {
    await withListing(t, fixture({ ...base, ...override }), async (writes) => {
      await assert.rejects(updateListingPriceService("listing", { adminId: "admin" }, { price: 200 }), { statusCode: 404 });
      assert.equal(writes.length, 0);
    });
  }
});

test("draft, pending, rejected, expired and deleted listings are rejected", async (t) => {
  for (const extra of [
    ...["DRAFT", "PENDING_REVIEW", "REJECTED", "EXPIRED"].map((status) => ({ status })),
    { isDeleted: true },
  ]) {
    await withListing(t, fixture(extra), async (writes) => {
      await assert.rejects(updateListingPriceService("listing", { userId: "owner" }, { price: 200 }));
      assert.equal(writes.length, 0);
    });
  }
});

test("rental changes preserve unspecified rates and keep the public primary price in sync", async (t) => {
  const listing = fixture({ listingType: "RENT", pricing: { price: 10, currency: "AED", isNegotiable: true, rentalPrices: { daily: 10, weekly: 60, monthly: 200 } } });
  await withListing(t, listing, async (writes) => {
    await updateListingPriceService("listing", { userId: "owner" }, { rentalPrices: { daily: null, weekly: 80 } });
    assert.ok(writes[0].update.$max.contentModifiedAt instanceof Date);
    assert.deepEqual(listing.pricing, { price: 80, currency: "AED", isNegotiable: true, rentalPrices: { daily: null, weekly: 80, monthly: 200 } });
    await updateListingPriceService("listing", { userId: "owner" }, { rentalPrices: { weekly: 80 } });
    assert.equal(writes[1].update.$max, undefined);
  });
});

test("legacy rental listings can receive explicit rental rates", async (t) => {
  await withListing(t, fixture({ listingType: "RENT" }), async () => {
    await updateListingPriceService("listing", { userId: "owner" }, { rentalPrices: { monthly: 500 } });
  });
});

test("sale/rental payload mismatch and removing every rental rate are rejected", async (t) => {
  for (const [listingType, payload] of [["SALE", { rentalPrices: { daily: 10 } }], ["RENT", { price: 200 }], ["RENT", { rentalPrices: { daily: null, weekly: null, monthly: null } }]]) {
    await withListing(t, fixture({ listingType }), async (writes) => {
      await assert.rejects(updateListingPriceService("listing", { userId: "owner" }, payload), { statusCode: 400 });
      assert.equal(writes.length, 0);
    });
  }
});

test("a concurrent price, ownership or publication change fails instead of overwriting", async (t) => {
  await withListing(t, fixture(), async (writes) => {
    await assert.rejects(updateListingPriceService("listing", { userId: "owner" }, { price: 200 }), { statusCode: 409 });
    assert.equal(writes[0].filter["pricing.price"], 100);
    assert.equal(writes[0].filter.owner, "owner");
    assert.equal(writes[0].filter.status, "PUBLISHED");
  }, { conflict: true });
});

test("HTTP routes enforce authentication, admin roles, ownership and the published full-edit lock", async (t) => {
  const id = "507f1f77bcf86cd799439011";
  const listing = fixture({ _id: id });
  const previousSecret = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = "listing-price-test-only";
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = previousSecret;
  });
  await withListing(t, listing, async () => {
    t.mock.method(User, "findById", async (userId) => ({ _id: userId, isActive: true }));
    t.mock.method(Admin, "findById", (adminId) => ({ select: async () => ({ _id: adminId, isActive: true, role: adminId === "readonly" ? "SUPPORT" : "ADMIN" }) }));
    const app = express();
    app.use(express.json());
    app.use("/vehicle-listings", userRoutes);
    app.use("/admin/vehicle-listings", adminRoutes);
    app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve) => server.once("listening", resolve));
    try {
      const origin = `http://127.0.0.1:${server.address().port}`;
      const request = (path, payload, accountType, actorId) => fetch(`${origin}${path}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(accountType ? {
          Authorization: `Bearer ${jwt.sign({ accountType, [accountType === "ADMIN" ? "adminId" : "userId"]: actorId }, process.env.JWT_ACCESS_SECRET)}`,
        } : {}) },
        body: JSON.stringify(payload),
      });
      const userPath = `/vehicle-listings/${id}/price`;
      const adminPath = `/admin/vehicle-listings/${id}/price`;
      assert.equal((await request(userPath, { price: 200 })).status, 401);
      assert.equal((await request(adminPath, { price: 200 })).status, 401);
      assert.equal((await request(userPath, { price: 200 }, "USER", "other")).status, 404);
      assert.equal((await request(userPath, { price: 200, currency: "USD" }, "USER", "owner")).status, 400);
      assert.equal((await request(userPath, { price: 200 }, "USER", "owner")).status, 200);
      assert.equal((await request(`/vehicle-listings/${id}/step/9`, { price: 300 }, "USER", "owner")).status, 400);
      assert.equal(listing.pricing.price, 200);
      assert.equal((await request(adminPath, { price: 300 }, "USER", "owner")).status, 403);
      assert.equal((await request(adminPath, { price: 300 }, "ADMIN", "readonly")).status, 403);
      assert.equal((await request(adminPath, { price: 300 }, "ADMIN", "admin")).status, 404);
      Object.assign(listing, { owner: null, createdByAdmin: true, createdByAdminId: "admin" });
      assert.equal((await request(adminPath, { price: 300 }, "ADMIN", "admin")).status, 200);
      assert.equal(listing.pricing.price, 300);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
