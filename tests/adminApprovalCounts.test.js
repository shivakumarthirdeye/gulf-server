import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { applyLocationCountryMatch, getNormalizedAdminCountry } from "../src/utils/adminCountryFilter.js";

const source = (await readFile(new URL("../src/modules/admin/admin.approvals.service.js", import.meta.url), "utf8"))
  .replace(/^import\s+[\s\S]*?\s+from\s+["'][^"']+["'];/gm, "")
  .replace(/^export /gm, "");

const plain = (value) => JSON.parse(JSON.stringify(value));
const createCase = ({ empty = false } = {}) => {
  const calls = {};
  const context = {
    applyLocationCountryMatch,
    getNormalizedAdminCountry,
    ACTIVE_ADVERTISEMENT_CATEGORIES: ["HOME_PAGE_BANNER", "LISTING_BANNER", "SMALL_ADVERTISEMENT_SPACE"],
    User: { collection: { name: "users" }, distinct: async (field, filter) => {
      calls.users = { field, filter: plain(filter) };
      return ["bh-user"];
    } },
    Dealer: { countDocuments: async (filter) => { calls.dealers = plain(filter); return empty ? 0 : 7; } },
    VehicleListing: { countDocuments: async (filter) => { calls.vehicles = plain(filter); return empty ? 0 : 123; } },
    Advertisement: { aggregate: async (pipeline) => { calls.advertisements = plain(pipeline); return empty ? [] : [{ total: 35 }]; } },
    WalletWithdrawalRequest: { aggregate: async (pipeline) => { calls.withdrawals = plain(pipeline); return empty ? [] : [{ total: 2 }]; } },
  };
  const getCounts = vm.runInNewContext(`${source}\ngetPendingApprovalCountsService;`, context);
  return { getCounts, calls };
};

test("counts all pending queues without pagination, including dealer profile reviews", async () => {
  const { getCounts, calls } = createCase();
  assert.deepEqual(plain(await getCounts()), { dealers: 7, vehicles: 123, advertisements: 35, withdrawals: 2 });
  assert.equal(calls.users, undefined);
  assert.deepEqual(calls.dealers, { $or: [
    { status: "PENDING_VERIFICATION" },
    { "pendingProfileChanges.changes": { $exists: true, $ne: null } },
  ] });
  assert.deepEqual(calls.vehicles, { isDeleted: false, status: "PENDING_REVIEW" });
  assert.deepEqual(calls.advertisements[0], { $match: {
    isDeleted: false, status: "PENDING",
    category: { $in: ["HOME_PAGE_BANNER", "LISTING_BANNER", "SMALL_ADVERTISEMENT_SPACE"] },
  } });
  assert.deepEqual(calls.withdrawals, [{ $match: { status: "PENDING" } }, { $count: "total" }]);
  assert.ok(calls.advertisements.every((stage) => !stage.$limit && !stage.$skip));
});

test("country counts match each queue's existing country rules and legacy ad fallback", async () => {
  const { getCounts, calls } = createCase();
  await getCounts({ country: "BH" });
  assert.deepEqual(calls.users, { field: "_id", filter: { countryIso: "BH", "accountDeletion.isDeleted": { $ne: true } } });
  assert.deepEqual(calls.dealers.user, { $in: ["bh-user"] });
  assert.deepEqual(calls.vehicles["location.country"], { $in: ["BH", "Bahrain"] });
  assert.equal(calls.advertisements[1].$lookup.localField, "createdByUser");
  assert.deepEqual(calls.advertisements[2].$match, { $or: [
    { "details.countryIso": "BH" },
    { $and: [
      { $or: [
        { "details.countryIso": { $exists: false } },
        { "details.countryIso": null },
        { "details.countryIso": "" },
      ] },
      { "applicantCountry.countryIso": "BH" },
    ] },
  ] });
  assert.equal(calls.withdrawals[1].$lookup.localField, "user");
  assert.deepEqual(calls.withdrawals[2], { $match: { "applicantCountry.countryIso": "BH" } });
});

test("empty queues return zero and ALL does not restrict countries", async () => {
  const { getCounts, calls } = createCase({ empty: true });
  assert.deepEqual(plain(await getCounts({ country: "ALL" })), { dealers: 0, vehicles: 0, advertisements: 0, withdrawals: 0 });
  assert.equal(calls.users, undefined);
  assert.equal(calls.advertisements.length, 2);
});
