import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = (await readFile(new URL("../src/modules/vehicleListing/vehicleListing.service.js", import.meta.url), "utf8"))
  .replace(/^import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/gm, "")
  .replace(/^export /gm, "");

const createCase = ({ business = true, max = 3, used = 0, pending = 0, dealerApproved = true, cycleExpired = false, subscriptionStatus = "ACTIVE", expired = false, missingMedia = false, saveError = false } = {}) => {
  const events = [];
  const session = { startTransaction() { events.push("start"); }, async commitTransaction() { events.push("commit"); }, async abortTransaction() { events.push("abort"); }, async endSession() { events.push("end"); } };
  const listing = {
    _id: "listing", owner: "user", listingSource: business ? "DEALER_BUSINESS" : "USER_BULK",
    dealer: business ? "dealer" : null, dealerSubscriptionUsed: business ? "dealer-plan" : null,
    status: "DRAFT", subscriptionUsed: "quota", isBulkListing: true,
    vehicleInfo: { title: "Toyota" }, pricing: { price: 100 }, media: { featuredImage: missingMedia ? null : { key: "image" } }, location: { country: "Bahrain" },
    planLimitsSnapshot: { listingDurationSnapshot: "30 days" },
    async save({ session: received }) { assert.equal(received, session); if (saveError) throw Error("write failed"); events.push("listing saved"); },
  };
  const subscription = {
    _id: "quota", user: "user", dealer: business ? "dealer" : null, dealerSubscription: business ? "dealer-plan" : null,
    subscriptionSource: business ? "DEALER_BUSINESS" : "USER_PURCHASE", activeListingCountSnapshot: max,
    listingsUsed: used, status: subscriptionStatus, expiresAt: expired ? new Date(0) : null,
    async save({ session: received }) { assert.equal(received, session); events.push("quota saved"); },
  };
  const cycleEnd = new Date(Date.now() + (cycleExpired ? -1 : 1) * 86400000);
  const dealer = { _id: "dealer", user: "user", subscription: "dealer-plan", business: { businessSubscriptionRef: "quota" } };
  const context = {
    mongoose: { startSession: async () => session },
    ApiError: (status, message) => Object.assign(Error(message), { status }),
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS", USER_BULK: "USER_BULK" },
    USER_SUBSCRIPTION_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS" },
    VehicleListing: {
      findOne: (query) => ({ session: async () =>
        listing.status === query.status && listing.owner === query.owner &&
        (!query.listingSource || listing.listingSource === query.listingSource) ? listing : null }),
      findById: () => {
        const query = { populate: () => query, then: (resolve) => resolve(listing) };
        return query;
      },
      find: () => ({ session: async () => [listing] }),
      countDocuments: () => ({ session: async () => pending }),
    },
    UserSubscription: { findById: () => ({ session: async () => subscription }), findOne: () => ({ session: async () => subscription }) },
    Dealer: { findOne: () => {
      const getDealer = async () => business && dealerApproved ? dealer : null;
      const query = { select: () => query, session: getDealer, then: (resolve) => getDealer().then(resolve) };
      return query;
    } },
    DealerSubscription: { findOne: () => ({ session: async () => ({ _id: "dealer-plan", status: "ACTIVE", cycleEndDate: cycleEnd }) }) },
    getDealerSubscriptionCycleEndDate: () => cycleEnd,
  };
  const { submit, submitBulk, renew } = vm.runInNewContext(`${source}\n({
    submit: submitSingleBulkListingService,
    submitBulk: submitBulkSessionService,
    renew: renewDealerExpiredListingService,
  });`, context);
  return { submit: () => submit("listing", "user"), submitBulk: () => submitBulk("user", "quota"),
    renew: () => renew("listing", "user"), listing, subscription, events, cycleEnd };
};

test("expired dealer listing renewal publishes immediately and consumes the last cycle slot once", async () => {
  const c = createCase({ max: 3, used: 2 });
  c.listing.status = "EXPIRED";
  c.listing.isActive = false;

  const renewed = await c.renew();
  assert.equal(renewed.status, "PUBLISHED");
  assert.equal(renewed.isActive, true);
  assert.equal(renewed.expiresAt, c.cycleEnd);
  assert.ok(renewed.publishedAt);
  assert.equal(c.subscription.listingsUsed, 3);
  assert.equal(c.subscription.status, "EXHAUSTED");
  assert.deepEqual(c.events, ["start", "quota saved", "listing saved", "commit", "end"]);

  await assert.rejects(c.renew(), /Expired dealer listing not found/);
  assert.equal(c.subscription.listingsUsed, 3);
});

for (const [options, message] of [
  [{ used: 2, pending: 1 }, /no remaining listing quota/],
  [{ cycleExpired: true }, /cycle has ended/],
  [{ saveError: true }, /write failed/],
]) test(`dealer renewal aborts when it cannot publish: ${JSON.stringify(options)}`, async () => {
  const c = createCase(options);
  c.listing.status = "EXPIRED";
  await assert.rejects(c.renew(), message);
  assert.ok(c.events.includes("abort"));
  assert.ok(!c.events.includes("commit"));
});

test("dealer business submission publishes with the same cycle expiry and consumes one slot", async () => {
  const c = createCase();
  const result = await c.submit();
  assert.equal(result.status, "PUBLISHED");
  assert.equal(result.expiresAt, c.cycleEnd);
  assert.ok(result.publishedAt);
  assert.equal(c.subscription.listingsUsed, 1);
  assert.equal(c.subscription.firstApprovedListing, "listing");
  assert.equal(result.reviewedBy, undefined);
  assert.equal(result.savedDraftInputs, undefined);
  assert.deepEqual(c.events, ["start", "quota saved", "listing saved", "commit", "end"]);
  await assert.rejects(c.submit(), /Draft listing not found/);
  assert.equal(c.subscription.listingsUsed, 1);
});

test("personal bulk listing keeps admin review and does not consume an approved slot", async () => {
  const c = createCase({ business: false });
  const result = await c.submit();
  assert.equal(result.status, "PENDING_REVIEW");
  assert.equal(result.publishedAt, undefined);
  assert.equal(c.subscription.listingsUsed, 0);
});

test("last available slot publishes and exhausts quota", async () => {
  const c = createCase({ max: 3, used: 2 });
  await c.submit();
  assert.equal(c.subscription.listingsUsed, 3);
  assert.equal(c.subscription.status, "EXHAUSTED");
});

test("unlimited plans retain unlimited quota", async () => {
  const c = createCase({ max: null, used: 100 });
  await c.submit();
  assert.equal(c.subscription.listingsUsed, 101);
  assert.equal(c.subscription.status, "ACTIVE");
});

for (const [name, options, message] of [
  ["full quota", { used: 3 }, /no remaining listing quota/],
  ["pending reservations", { used: 2, pending: 1 }, /no remaining listing quota/],
  ["inactive plan", { subscriptionStatus: "EXHAUSTED" }, /no longer active/],
  ["expired plan", { expired: true }, /expired/],
  ["unapproved dealer", { dealerApproved: false }, /approved dealer business profile/],
  ["expired dealer cycle", { cycleExpired: true }, /cycle is no longer active/],
  ["required photo", { missingMedia: true }, /Featured image is required/],
  ["failed database write", { saveError: true }, /write failed/],
]) test(`${name} cannot commit publication`, async () => {
  const c = createCase(options);
  await assert.rejects(c.submit(), message);
  assert.ok(c.events.includes("abort"));
  assert.ok(!c.events.includes("commit"));
});

for (const field of ["user", "dealer", "dealerSubscription"]) test(`mismatched ${field} cannot bypass review`, async () => {
  const c = createCase();
  c.subscription[field] = "someone-else";
  await assert.rejects(c.submit(), /approved dealer business profile/);
  assert.equal(c.subscription.listingsUsed, 0);
  assert.ok(!c.events.includes("commit"));
});

test("a normal-user package cannot acquire direct publishing from a listing flag", async () => {
  const c = createCase({ business: false });
  c.listing.listingSource = "DEALER_BUSINESS";
  const result = await c.submit();
  assert.equal(result.status, "PENDING_REVIEW");
  assert.equal(c.subscription.listingsUsed, 0);
});

test("saving a feature section preserves validation and populates the saved document without a second root query", async () => {
  let validations = 0;
  const population = [];
  const doc = { _id: "listing", category: "car", status: "DRAFT", currentStep: 6,
    async save() {},
    async populate(paths) { population.push(...paths); return this; },
  };
  const save = vm.runInNewContext(`${source}\nsaveListingStepService;`, {
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS" },
    ApiError: (status, message) => Object.assign(Error(message), { status }),
    VehicleListing: { findOne: async () => doc, findById: () => { throw Error("unnecessary listing read"); } },
    validateListingAttributeValues: async ({ section }) => { assert.equal(section, "features"); validations++; },
  });
  const result = await save("listing", "user", 6, { comfort: ["Bluetooth", "Air Conditioning"] });
  assert.equal(result, doc);
  assert.equal(validations, 1);
  assert.equal(doc.features.comfort.length, 2);
  assert.equal(population.length, 3);
  doc.status = "PUBLISHED";
  await assert.rejects(save("listing", "user", 6, {}), /can no longer be edited/);
});

for (const business of [true, false]) test(`batch submission preserves ${business ? "dealer direct publishing" : "personal approval"}`, async () => {
  const c = createCase({ business });
  const result = await c.submitBulk();
  assert.equal(result.submittedCount, 1);
  assert.equal(c.listing.status, business ? "PUBLISHED" : "PENDING_REVIEW");
  assert.equal(c.subscription.listingsUsed, business ? 1 : 0);
  assert.ok(c.events.includes("commit"));
});

test("retrying media completion does not duplicate images and existing gallery limits still apply", async () => {
  const image = (name) => ({ key: `vehicle-listings/media/images/listing/${name}.jpg` });
  const doc = { _id: "listing", status: "DRAFT", currentStep: 7,
    category: { vehicleFormType: "CARAVAN" }, planLimitsSnapshot: { maxPhotosSnapshot: 2 },
    media: { images: [], secondaryImages: [] },
    markModified() {}, async save() {}, async populate() { return this; },
  };
  const complete = vm.runInNewContext(`${source}\ncompleteListingImageDirectUploadService;`, {
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS" },
    ApiError: (status, message) => Object.assign(Error(message), { status }),
    VehicleListing: { findOne: async () => doc },
    buildStoragePublicUrl: (key) => `https://example.test/${key}`,
    optimizeListingImagesBestEffort: async (images) => images,
  });
  const payload = { images: [image("a"), image("b")], secondaryImages: [image("inside")] };
  await complete("listing", "user", payload);
  await complete("listing", "user", payload);
  assert.equal(doc.media.images.length, 2);
  assert.equal(doc.media.secondaryImages.length, 1);
  await assert.rejects(complete("listing", "user", { images: [image("c")] }), /maximum of 2 photos/);
  doc.media.secondaryImages = Array.from({ length: 10 }, (_, i) => image(`interior-${i}`));
  await assert.rejects(complete("listing", "user", { secondaryImages: [image("eleventh")] }), /maximum of 10 interior photos/);
  await assert.rejects(complete("listing", "user", { images: [{ key: "someone-else/photo.jpg" }] }), /Invalid image upload key/);
});

const formSource = source.slice(source.indexOf("const getBulkDraftPlanSnapshot"), source.indexOf("const getBulkSessionListingsService"));
const prepareFormCase = ({ remaining = 2, maxPhotos = 20, maxVideos = 1, pending = false } = {}) => {
  let writes = 0;
  const plan = { _id: "plan", planName: "Business", listingDuration: "30 days", maxPhotos, maxVideos, promotionType: "NONE" };
  const subscription = pending ? null : { _id: "quota", plan: "plan", planNameSnapshot: "Business", listingDurationSnapshot: "30 days", maxPhotosSnapshot: maxPhotos, maxVideosSnapshot: maxVideos, pricePaid: 0, listingsUsed: 1, promotionTypeSnapshot: "NONE" };
  const quota = { subscription, pendingPlan: pending ? plan : null, remaining, listingSource: "DEALER_BUSINESS", dealerId: "dealer", dealerSubscriptionId: "cycle" };
  const functions = vm.runInNewContext(`${formSource}\n({ form: getBulkListingFormService, create: createBulkDraftListingService });`, {
    getBulkQuotaInfo: async (userId, subscriptionId) => { assert.equal(userId, "owner"); assert.equal(subscriptionId, "quota"); return quota; },
    PROMOTION_TYPES: { NONE: "NONE" },
    getSubscriptionPlanPriceSnapshot: () => ({ finalPrice: 0 }),
    ApiError: (status, message) => Object.assign(Error(message), { status }),
    findDraftByRequestKey: async () => null,
    generateListingId: () => "QA-ID",
    VehicleListing: { exists: async () => false, create: async (data) => { writes++; return { ...data, _id: "saved" }; } },
  });
  return { form: () => functions.form("owner", "quota"), create: () => functions.create("owner", "quota", "explicit-save"), writes: () => writes, subscription };
};

for (const options of [{}, { maxPhotos: 0, maxVideos: 0 }, { maxPhotos: null, maxVideos: 0 }, { pending: true }]) test(`new form is read-only and uses the same plan limits as explicit creation: ${JSON.stringify(options)}`, async () => {
  const c = prepareFormCase(options);
  const form = await c.form();
  assert.equal(c.writes(), 0);
  assert.equal(form._id, undefined);
  assert.equal(form.category, undefined);
  assert.equal(form.isBulkListing, true);
  const created = await c.create();
  assert.equal(c.writes(), 1);
  assert.deepEqual(form.planLimitsSnapshot, created.planLimitsSnapshot);
  assert.equal(c.subscription?.listingsUsed ?? 1, 1);
});

test("read-only form initialization cannot bypass exhausted quota", async () => {
  const c = prepareFormCase({ remaining: 0 });
  await assert.rejects(c.form(), /No remaining listing slots/);
  await assert.rejects(c.create(), /No remaining listing slots/);
  assert.equal(c.writes(), 0);
});

test("manual draft input save is an atomic owner-only DRAFT update and cannot publish or change quota", async () => {
  let query, update, options, selected;
  const save = vm.runInNewContext(`${source}\nsaveDealerDraftInputsService;`, {
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS" },
    ApiError: (status, message) => Object.assign(Error(message), { status }),
    VehicleListing: { findOneAndUpdate: (q, u, o) => {
      query = q; update = u; options = o;
      return { select: async (fields) => { selected = fields; return { _id: "listing", status: "DRAFT" }; } };
    } },
  });
  const inputs = { categoryId: "car", fields: { Step4VehicleInfo_jsx_form: { title: "Incomplete vehicle" } } };
  const result = await save("listing", "owner", inputs);
  assert.equal(query.owner, "owner");
  assert.equal(query.status, "DRAFT");
  assert.equal(query.listingSource, "DEALER_BUSINESS");
  assert.equal(query.isDeleted, false);
  assert.deepEqual(Object.keys(update.$set), ["savedDraftInputs"]);
  assert.equal(update.$set.savedDraftInputs, inputs);
  assert.equal(options.runValidators, true);
  assert.equal(selected, "_id status");
  assert.equal(result.status, "DRAFT");
});

test("draft input save rejects an unowned, published, deleted or non-dealer listing without a fallback write", async () => {
  const save = vm.runInNewContext(`${source}\nsaveDealerDraftInputsService;`, {
    LISTING_SOURCES: { DEALER_BUSINESS: "DEALER_BUSINESS" },
    ApiError: (status, message) => Object.assign(Error(message), { status }),
    VehicleListing: { findOneAndUpdate: () => ({ select: async () => null }) },
  });
  await assert.rejects(save("listing", "other-owner", { fields: {} }), /Dealer draft listing not found/);
});
