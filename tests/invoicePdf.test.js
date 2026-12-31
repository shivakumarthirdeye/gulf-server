import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { baseInvoice, buildInvoicePricingSnapshot, getPaymentInvoiceService, getDealerBillingInvoiceService, getAdvertisementDownloadInvoiceService } from "../src/modules/payment/invoice.service.js";
import { createInvoiceDownloadUrl, verifyInvoiceDownloadToken, renderInvoiceHtml } from "../src/modules/payment/invoicePdf.service.js";
import paymentRoutes from "../src/modules/payment/payment.routes.js";
import { PaymentIntent } from "../src/modules/payment/payment.model.js";
import User from "../src/modules/user/user.model.js";
import Admin from "../src/modules/admin/admin.model.js";
import UserSubscription from "../src/modules/userSubscription/userSubscription.model.js";
import Dealer from "../src/modules/dealer/dealer.model.js";
import DealerSubscription from "../src/modules/dealerSubscription/dealerSubscription.model.js";
import Advertisement from "../src/modules/advertisement/advertisement.model.js";
import ListingPlanPurchase from "../src/modules/listingPlanPurchase/listingPlanPurchase.model.js";
import VehicleListing from "../src/modules/vehicleListing/vehicleListing.model.js";

const owner = "507f1f77bcf86cd799439011";
const other = "507f1f77bcf86cd799439012";
const payment = { publicId: "PAY-TEST1234", _id: other, user: owner, purpose: "USER_SUBSCRIPTION", targetId: other,
  amount: 15, walletAmount: 5, onlineAmount: 10, currency: "BHD", provider: "TAP", status: "CAPTURED",
  paidAt: "2026-10-19T12:00:00Z", createdAt: "2026-10-18T12:00:00Z", metadata: {} };
const customer = { _id: owner, fullName: "Invoice Test Customer", email: "invoice@example.com", phone: "+97312345678", countryIso: "BH", isActive: true };
const fixture = (overrides = {}, meta = {}) => baseInvoice({ payment: { ...payment, ...overrides }, user: customer,
  title: "Subscription Invoice", lineItems: [{ description: "Premium Plan", amount: 15, reference: "PLAN-1" }], meta });
const query = (value) => ({ select() { return this; }, populate() { return this; }, lean: async () => value, then(resolve, reject) { return Promise.resolve(value).then(resolve, reject); } });

test("invoice amounts reconcile for wallet, card, mixed, zero and taxed add-on purchases", () => {
  for (const overrides of [
    { walletAmount: 15, onlineAmount: 0, provider: "INTERNAL_WALLET" },
    { walletAmount: 0, onlineAmount: 15 }, {}, { amount: 0, walletAmount: 0, onlineAmount: 0 },
  ]) {
    const invoice = fixture(overrides);
    assert.equal(invoice.walletAmount + invoice.onlineAmount, invoice.total);
    assert.equal(invoice.onlineAmount, overrides.onlineAmount ?? 10);
  }
  const invoice = fixture({ metadata: { addOnAmount: 3 } }, { vatAmount: 1, vatRate: 10 });
  assert.equal(invoice.subtotal, 11);
  assert.equal(invoice.subtotal + invoice.addons + invoice.vatAmount, invoice.total);
  assert.equal(invoice.lineItems.reduce((sum, item) => sum + item.amount, 0) + invoice.vatAmount, invoice.total);
  assert.equal(invoice.paymentMethod, "Mixed");
  const discounted = fixture({}, { discount: 2, vatAmount: 1 });
  assert.equal(discounted.subtotal + discounted.addons - discounted.discount + discounted.vatAmount, discounted.total);
});

test("template embeds local logo, escapes data and resolves every placeholder", async () => {
  const invoice = fixture();
  invoice.billedTo.name = '<script>alert("x")</script>';
  invoice.lineItems[0].description = "Plan <img src=x onerror=alert(1)>";
  const html = await renderInvoiceHtml(invoice);
  assert.match(html, /data:image\/png;base64,/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|<img src=x|{{\s*\w+\s*}}/);
  assert.match(html, />PAID</);
});

test("tax snapshots include add-on VAT and missing historical tax is never shown as zero VAT", async () => {
  const snapshot = buildInvoicePricingSnapshot([
    { finalPrice: 11, vatAmount: 1, vatPercentage: 10 },
    { finalPrice: 4.4, vatAmount: 0.4, vatPercentage: 10 },
  ], 15.4);
  const invoice = fixture({ amount: 15.4, metadata: { addOnAmount: 4.4, invoicePricing: snapshot } });
  assert.equal(invoice.vatAmount, 1.4);
  assert.equal(invoice.addons, 4);
  assert.equal(invoice.subtotal, 10);
  assert.equal(invoice.subtotal + invoice.addons + invoice.vatAmount, invoice.total);
  assert.equal(buildInvoicePricingSnapshot([{ finalPrice: 99, vatAmount: 9 }], 15), null);
  const legacy = await renderInvoiceHtml(fixture());
  assert.match(legacy, /Not itemized in record/);
  assert.doesNotMatch(legacy, /VAT \(0%\)/);
});

test("all purchase types map stored plan, tax, discount, business and validity data", async (t) => {
  let purpose = "ADVERTISEMENT";
  t.mock.method(PaymentIntent, "findOne", () => query({ ...payment, purpose }));
  t.mock.method(User, "findById", () => query(customer));
  t.mock.method(Advertisement, "findById", () => query({ name: "Business Banner", category: "HOME_PAGE_BANNER", advertisementId: "AD-1234", vatAmount: 1, vatRate: 0.1, savingsSnapshot: 2, durationDays: 30 }));
  t.mock.method(ListingPlanPurchase, "findById", () => query({ planNameSnapshot: "Listing Plan", listing: other, vatAmount: 1, vatPercentage: 10 }));
  t.mock.method(VehicleListing, "findById", () => query({ listingId: "GIC-L-1234", vehicleInfo: { title: "Test Vehicle" }, expiresAt: "2026-11-19" }));
  t.mock.method(UserSubscription, "findById", () => query({ planNameSnapshot: "User Plan", expiresAt: "2026-11-19" }));
  t.mock.method(DealerSubscription, "findById", () => query({ planNameSnapshot: "Dealer Plan", dealer: other, durationDaysSnapshot: 30, endDate: "2026-11-19" }));
  t.mock.method(Dealer, "findById", () => query({ business: { name: "Test Dealer", email: "dealer@example.com" } }));
  const ad = await getPaymentInvoiceService({ paymentId: payment.publicId, userId: owner });
  assert.equal(ad.meta.packageName, "Business Banner");
  assert.equal(ad.discount, 2);
  assert.equal(ad.vatRate, 10);
  assert.equal(ad.subtotal - ad.discount + ad.vatAmount, ad.total);
  purpose = "LISTING_PLAN_PURCHASE";
  const listing = await getPaymentInvoiceService({ paymentId: payment.publicId, userId: owner });
  assert.equal(listing.meta.listingId, "GIC-L-1234");
  assert.equal(listing.meta.itemName, "Test Vehicle");
  assert.equal(listing.meta.validUntil, "2026-11-19");
  purpose = "USER_SUBSCRIPTION";
  assert.equal((await getPaymentInvoiceService({ paymentId: payment.publicId, userId: owner })).meta.packageName, "User Plan");
  purpose = "DEALER_SUBSCRIPTION";
  const dealer = await getPaymentInvoiceService({ paymentId: payment.publicId, userId: owner });
  assert.equal(dealer.billedTo.name, "Test Dealer");
  assert.equal(dealer.meta.duration, "30 days");
});

test("bundle invoices itemize purchased banner snapshots and reconcile with the paid total", async (t) => {
  const bundle = {
    packageType: "BUNDLE", name: "My campaign", bundleNameSnapshot: "Business Bundle",
    advertisementId: "AD-BUNDLE", vatAmount: 1.5, vatRate: 0.1, savingsSnapshot: 10,
    bundleItemsSnapshot: [
      { category: "HOME_PAGE_BANNER", categoryLabel: "Purchased Home Banner", quantity: 2, unitPrice: 6, lineTotal: 12 },
      { category: "LISTING_BANNER", quantity: 3, unitPrice: 3, lineTotal: 9 },
      { category: "SMALL_ADVERTISEMENT_SPACE", quantity: 4, unitPrice: 1, lineTotal: 4 },
    ],
  };
  let paid = { ...payment, purpose: "ADVERTISEMENT", amount: 16.5, walletAmount: 5, onlineAmount: 11.5 };
  t.mock.method(PaymentIntent, "findOne", () => query(paid));
  t.mock.method(User, "findById", () => query(customer));
  t.mock.method(Advertisement, "findById", () => query(bundle));
  for (const vatAmount of [1.5, 0]) {
    bundle.vatAmount = vatAmount;
    paid = { ...paid, amount: 15 + vatAmount, onlineAmount: 10 + vatAmount };
    const invoice = await getPaymentInvoiceService({ paymentId: payment.publicId, userId: owner });
    assert.deepEqual(invoice.lineItems.map(({ description, quantity, amount }) => ({ description, quantity, amount })), [
      { description: "Purchased Home Banner", quantity: 2, amount: 12 },
      { description: "Listing Banner", quantity: 3, amount: 9 },
      { description: "Small Advertisement Space", quantity: 4, amount: 4 },
    ]);
    assert.equal(invoice.meta.packageName, "Business Bundle");
    assert.equal(invoice.meta.bundleQuantity, 9);
    assert.equal(invoice.lineItems.reduce((sum, item) => sum + item.amount, 0), invoice.subtotal);
    assert.equal(invoice.subtotal - invoice.discount + invoice.vatAmount, invoice.total);
    assert.equal(invoice.walletAmount + invoice.onlineAmount, invoice.total);
    const html = await renderInvoiceHtml(invoice);
    assert.match(html, /Purchased Home Banner<small>AD-BUNDLE<\/small><\/td><td class="num">2<\/td><td class="num">BHD 6.000<\/td><td class="num">BHD 12.000/);
    assert.match(html, /<dt>Quantity<\/dt><dd>9<\/dd>/);
  }
  bundle.bundleItemsSnapshot = [];
  const legacy = await getPaymentInvoiceService({ paymentId: payment.publicId, userId: owner });
  assert.equal(legacy.lineItems.length, 1);
  assert.equal(legacy.lineItems[0].description, "My campaign");
  assert.equal(legacy.meta.bundleQuantity, undefined);
});

test("signed download links reject tampering, expiry, another invoice and login tokens", () => {
  process.env.JWT_ACCESS_SECRET = "invoice-tests-only-secret";
  const url = new URL(createInvoiceDownloadUrl({ paymentId: payment.publicId, userId: owner }));
  const token = url.searchParams.get("token");
  assert.equal(verifyInvoiceDownloadToken(token, payment.publicId), owner);
  for (const invalid of [undefined, `${token}x`, jwt.sign({ paymentId: payment.publicId }, process.env.JWT_ACCESS_SECRET,
    { subject: owner, audience: "invoice-download", issuer: "gulfincart", expiresIn: -1 }),
    jwt.sign({ userId: owner, accountType: "USER" }, process.env.JWT_ACCESS_SECRET)]) {
    assert.throws(() => verifyInvoiceDownloadToken(invalid, payment.publicId), { statusCode: 401 });
  }
  assert.throws(() => verifyInvoiceDownloadToken(token, "PAY-OTHER"), { statusCode: 401 });
});

test("invoice routes enforce ownership/admin access and return actual PDF from site and email", async (t) => {
  process.env.JWT_ACCESS_SECRET = "invoice-tests-only-secret";
  t.mock.method(console, "error", () => {});
  t.mock.method(PaymentIntent, "findOne", (filter) => query(filter.publicId === payment.publicId && (!filter.user || String(filter.user) === owner) ? payment : null));
  t.mock.method(User, "findById", (id) => query({ ...customer, _id: id }));
  t.mock.method(Admin, "findById", () => query({ _id: other, isActive: true, role: "ADMIN" }));
  t.mock.method(UserSubscription, "findById", () => query({ planNameSnapshot: "Premium Plan", category: "CARS_BIKES" }));
  const app = express();
  app.use("/payments", paymentRoutes);
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const userToken = (userId) => jwt.sign({ userId, accountType: "USER" }, process.env.JWT_ACCESS_SECRET);
  try {
    for (const path of [`/${payment.publicId}/invoice/download`, `/admin/${payment.publicId}/invoice/download`,
      `/dealer-subscriptions/${other}/invoice/download`, `/advertisements/${other}/invoice/download`,
      `/${payment.publicId}/invoice/download-link?token=invalid`]) {
      assert.equal((await fetch(`${base}/payments${path}`)).status, 401);
    }
    assert.equal((await fetch(`${base}/payments/${payment.publicId}/invoice/download`, {
      headers: { Authorization: `Bearer ${userToken(other)}` },
    })).status, 404);
    const signed = new URL(createInvoiceDownloadUrl({ paymentId: payment.publicId, userId: owner }));
    const token = signed.searchParams.get("token");
    const adminToken = jwt.sign({ adminId: other, accountType: "ADMIN" }, process.env.JWT_ACCESS_SECRET);
    for (const [path, authorization] of [
      [`/${payment.publicId}/invoice/download`, userToken(owner)],
      [`/admin/${payment.publicId}/invoice/download`, adminToken],
      [`/${payment.publicId}/invoice/download-link?token=${token}`, null],
    ]) {
      const response = await fetch(`${base}/payments${path}`, { headers: authorization ? { Authorization: `Bearer ${authorization}` } : {} });
      assert.equal(response.status, 200, await response.clone().text());
      assert.equal(response.headers.get("content-type"), "application/pdf");
      assert.match(response.headers.get("content-disposition"), /attachment; filename="INV-TEST1234.pdf"/);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      const pdf = Buffer.from(await response.arrayBuffer());
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      assert.ok(pdf.length > 10000);
    }
    t.mock.method(PaymentIntent, "findOne", () => query({ ...payment, status: "FAILED" }));
    await assert.rejects(getPaymentInvoiceService({ paymentId: payment.publicId, userId: owner }), { statusCode: 409 });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("legacy billing and plan-funded ads use the common invoice and check ownership", async (t) => {
  t.mock.method(User, "findById", () => query(customer));
  t.mock.method(Dealer, "findOne", ({ user }) => query(user === owner ? { _id: other, business: { name: "Test Dealer" } } : null));
  t.mock.method(DealerSubscription, "findOne", () => query({ _id: other, subId: "SUB-TEST1234", amount: 15,
    walletAmountUsed: 15, onlineAmountPaid: 0, paymentMethod: "WALLET", status: "ACTIVE", planNameSnapshot: "Dealer Plan" }));
  const invoice = await getDealerBillingInvoiceService({ subscriptionId: other, userId: owner });
  assert.equal(invoice.onlineAmount, 0);
  assert.equal(invoice.total, 15);
  await assert.rejects(getDealerBillingInvoiceService({ subscriptionId: other, userId: "someone-else" }), { statusCode: 404 });
  t.mock.method(Advertisement, "findOne", () => query({ dealerSubscription: other }));
  const adInvoice = await getAdvertisementDownloadInvoiceService({ advertisementId: other, userId: owner });
  assert.equal(adInvoice.invoiceNumber, invoice.invoiceNumber);
  t.mock.method(Advertisement, "findOne", () => query({}));
  await assert.rejects(getAdvertisementDownloadInvoiceService({ advertisementId: other, userId: owner }), { statusCode: 409 });
  t.mock.method(DealerSubscription, "findOne", () => query({ _id: other, subId: "SUB-MANUAL", amount: 15,
    walletAmountUsed: 0, onlineAmountPaid: 0, paymentMethod: "OFFLINE", status: "ACTIVE", planNameSnapshot: "Dealer Plan" }));
  const offline = await getDealerBillingInvoiceService({ subscriptionId: other, userId: owner });
  assert.equal(offline.paymentMethod, "Manual");
  assert.equal(offline.onlineAmount, 0);
});
