import assert from "node:assert/strict";
import test from "node:test";
import AdvertisementSubscription from "../src/modules/advertisementSubscription/advertisementSubscription.model.js";
import AdvertisementPromotionBundle from "../src/modules/advertisementPromotion/advertisementPromotionBundle.model.js";
import {
  getAdvertisementBundlePackageService,
  updateAdvertisementPromotionBundleService,
} from "../src/modules/advertisementPromotion/advertisementPromotion.service.js";
import { SUPPORTED_PLAN_COUNTRY_ISOS } from "../src/modules/subscriptionPlan/subscriptionPlan.countryPricing.js";
import { updateAdvertisementPromotionBundleSchema } from "../src/modules/advertisementPromotion/advertisementPromotion.validation.js";

const category = "HOME_PAGE_BANNER";

test("bundle pricing boundaries apply to every supported country on save and customer lookup", async (t) => {
  for (const countryIso of SUPPORTED_PLAN_COUNTRY_ISOS) {
    for (const [unitPrice, bundlePrice, accepted] of [
      [0, 0, true], // Free original and free bundle.
      [10, 20, true], // Two placements at the original total: zero savings.
      [10, 15, true], // Existing discounted bundles still work.
      [10, 0, true], // A free bundle with a positive original total.
      [0, 1, false], // Negative savings remain invalid.
      [10, 21, false],
      [-1, 0, false], // Negative original totals remain invalid.
    ]) {
      let saves = 0;
      const bundle = {
        _id: "bundle", code: "STARTER_PROMOTION", name: "Test bundle", countryIso,
        baseDurationDays: 30, items: [{ category, quantity: 2 }],
        bundlePrice, status: "ACTIVE",
        save: async () => { saves += 1; },
      };
      t.mock.method(AdvertisementSubscription, "find", () => ({ lean: async () => [{
        category, status: "ACTIVE", countryPricing: [{
          countryIso, status: "ACTIVE", pricingTiers: [{ durationDays: 30, price: unitPrice }],
        }],
      }] }));
      t.mock.method(AdvertisementPromotionBundle, "findById", async () => bundle);
      t.mock.method(AdvertisementPromotionBundle, "findOne", () => ({ lean: async () => bundle }));
      try {
        const save = () => updateAdvertisementPromotionBundleService({ bundleId: "bundle", payload: { bundlePrice } });
        const lookup = () => getAdvertisementBundlePackageService({ bundleCode: bundle.code, countryIso });
        if (accepted) {
          const saved = await save();
          assert.equal(saved.originalPrice, unitPrice * 2);
          assert.equal(saved.savings, unitPrice * 2 - bundlePrice);
          assert.equal(saved.isValidForSale, true);
          assert.equal((await lookup()).isValidForSale, true);
          assert.equal(saves, 1);
        } else {
          await assert.rejects(save, { statusCode: 400 });
          await assert.rejects(lookup, { statusCode: 400 });
          assert.equal(saves, 0);
        }
      } finally {
        t.mock.restoreAll();
      }
    }
  }
});

test("free bundles still require active country pricing and an active bundle", async (t) => {
  const bundle = {
    countryIso: "KW", baseDurationDays: 30, items: [{ category, quantity: 1 }],
    bundlePrice: 0, status: "ACTIVE", save: async () => assert.fail("must not save"),
  };
  t.mock.method(AdvertisementPromotionBundle, "findById", async () => bundle);
  t.mock.method(AdvertisementSubscription, "find", () => ({ lean: async () => [{
    category, status: "ACTIVE", countryPricing: [{
      countryIso: "KW", status: "INACTIVE", pricingTiers: [{ durationDays: 30, price: 0 }],
    }],
  }] }));
  await assert.rejects(
    () => updateAdvertisementPromotionBundleService({ bundleId: "bundle", payload: { bundlePrice: 0 } }),
    /Cannot activate bundle until pricing is active/,
  );
  t.mock.method(AdvertisementPromotionBundle, "findOne", () => ({ lean: async () => null }));
  await assert.rejects(() => getAdvertisementBundlePackageService({ bundleCode: "STARTER_PROMOTION", countryIso: "KW" }), /not available/);
});

test("request validation accepts zero bundle price and rejects negative bundle price", () => {
  assert.equal(updateAdvertisementPromotionBundleSchema.validate({ bundlePrice: 0 }).error, undefined);
  assert.ok(updateAdvertisementPromotionBundleSchema.validate({ bundlePrice: -1 }).error);
});
