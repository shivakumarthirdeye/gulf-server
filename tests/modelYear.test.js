import assert from "node:assert/strict";
import test from "node:test";
import { step4Schema as userVehicleInfo, publicListingSearchQuerySchema as userSearch } from "../src/modules/vehicleListing/vehicleListing.validation.js";
import { step4Schema as dealerVehicleInfo, publicListingSearchQuerySchema as dealerSearch } from "../src/modules/dealerDashboard/dealerDashboard.validation.js";
import { createListingByAdminSchema } from "../src/modules/vehicleListing/vehicleListing.admin.validation.js";
import { savedVehicleListQuerySchema } from "../src/modules/savedVehicle/savedVehicle.validation.js";
import VehicleListing from "../src/modules/vehicleListing/vehicleListing.model.js";

for (const [role, schema] of [["user", userVehicleInfo], ["dealer", dealerVehicleInfo]]) {
  test(`${role} vehicle info accepts 2027 and next model year, including form strings`, () => {
    for (const year of [1980, 2026, 2027, new Date().getFullYear() + 1]) {
      for (const value of [year, String(year)]) {
        const result = schema.validate({ manufacturingYear: value });
        assert.ifError(result.error);
        assert.equal(result.value.manufacturingYear, year);
      }
    }
    for (const year of [1979, new Date().getFullYear() + 2, 2026.5, "invalid"]) {
      assert.ok(schema.validate({ manufacturingYear: year }).error);
    }
  });
}

test("admin creation accepts a complete 2027 listing", () => {
  const result = createListingByAdminSchema.validate({
    category: "507f1f77bcf86cd799439011",
    listingType: "SALE",
    vehicleInfo: {
      title: "2027 vehicle", manufacturingYear: "2027", sellerName: "Test Seller",
      mobileNumber: "+973 12345678", whatsappNumber: "+973 12345678",
      contactEmail: "seller@example.com",
    },
    location: { country: "Bahrain", governorate: "Capital", city: "Manama" },
    pricing: { price: 1000, currency: "BHD" },
  });
  assert.ifError(result.error);
  assert.equal(result.value.vehicleInfo.manufacturingYear, 2027);
});

test("public, dealer and saved filters accept the 2027 range", () => {
  for (const schema of [userSearch, dealerSearch, savedVehicleListQuerySchema]) {
    const result = schema.validate({ minYear: "2027", maxYear: "2027" });
    assert.ifError(result.error);
    assert.equal(result.value.minYear, 2027);
    assert.equal(result.value.maxYear, 2027);
  }
});

test("database vehicle info schema accepts model year 2027", async () => {
  const listing = new VehicleListing({ listingId: "MODEL-YEAR-TEST", owner: "507f1f77bcf86cd799439011", vehicleInfo: { manufacturingYear: 2027 } });
  await listing.validate();
  assert.equal(listing.toObject().vehicleInfo.manufacturingYear, 2027);
});
