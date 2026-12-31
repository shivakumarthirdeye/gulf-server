import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";

import { decodeXmlText, parseAutomaxFeed, toPlainText } from "../src/modules/feedImport/automaxFeed.parser.js";
import { mapAutomaxListing } from "../src/modules/feedImport/automaxFeed.mapper.js";
import { buildListingFields, compactName, hashListingFields } from "../src/modules/feedImport/feedListing.builder.js";
import { assertPublicHttpsUrl } from "../src/modules/feedImport/feedFetcher.js";
import {
  FEED_LISTING_STATUS,
  FEED_VISIBILITY,
  getEffectiveFeedVisibility,
} from "../src/modules/feedImport/feedImport.config.js";
import { createFeedSourceSchema, updateFeedSourceSchema } from "../src/modules/feedImport/feedImport.validation.js";
import FeedSource from "../src/modules/feedImport/feedSource.model.js";

const listingXml = ({
  id = "MER-CLA-27-0794_uae",
  make = "Mercedes-Benz",
  model = "CLA-Class",
  body = "COUPE",
  price = "229999.00 AED",
  fuel = "Gasoline",
  mileage = "0 Miles",
  badge = "New",
  sold = "false",
  stock = "true",
  photos = "https://cdn.example.com/a.avif | https://cdn.example.com/b.avif",
  drivetrain = "4x4",
} = {}) => `
<listing>
  <image><url>https://cdn.example.com/a.avif</url><tag>Vehicle</tag></image>
  <vehicle_offer_id>${id}</vehicle_offer_id>
  <title>2027 ${make} ${model} Test &amp; Drive</title>
  <offer_description><![CDATA[<p>Brand new &quot;AMG&quot; car.</p>]]></offer_description>
  <url>https://vendor.example.com/car/1</url>
  <price>${price}</price>
  <make>${make}</make>
  <model>${model}</model>
  <trim>CLA 200 AMG</trim>
  <year>2027</year>
  <body_style>${body}</body_style>
  <in_stock>${stock}</in_stock>
  <is_sold>${sold}</is_sold>
  <badge>${badge}</badge>
  <mileage>${mileage}</mileage>
  <transmission>Automatic</transmission>
  <fuel>${fuel}</fuel>
  <cylinders>4</cylinders>
  <seats>5</seats>
  <exterior_color>Aqua Mint</exterior_color>
  <interior_color>Black</interior_color>
  <features>Adaptive Cruise Control | 360° Camera | AMG Rims 19&quot;</features>
  <price_aed>229999</price_aed>
  <catalog_pdf_url>https://dropbox.example.com/x.pdf?a=1&amp;b=2</catalog_pdf_url>
  <all_image_urls>${photos}</all_image_urls>
  <spec_engine>1.5 Turbo</spec_engine>
  <spec_horsepower>163 HP</spec_horsepower>
  <spec_torque>250 Nm</spec_torque>
  <spec_drivetrain>${drivetrain}</spec_drivetrain>
  <spec_warranty_uae>2 Years Warranty At Official Dealer</spec_warranty_uae>
  <spec_regional_spec>GCC</spec_regional_spec>
</listing>`;

const feed = (...listings) => `<?xml version="1.0" encoding="UTF-8"?><listings><title>AutoMax &#8212; UAE</title>${listings.join("")}</listings>`;
const options = { maxPhotos: 30, expectedCurrency: "AED" };
const parseOne = (xml) => parseAutomaxFeed(feed(xml)).listings[0];

test("parser: decodes entities, CDATA, image blocks and the top-level url", () => {
  assert.equal(decodeXmlText("A &amp; B &quot;x&quot; &#8212; &#x41;"), "A & B \"x\" — A");
  assert.equal(toPlainText("<p>Hi&nbsp;<b>there</b></p>"), "Hi there");
  const parsed = parseAutomaxFeed(feed(listingXml(), listingXml({ id: "two" })));
  assert.equal(parsed.title, "AutoMax — UAE");
  assert.equal(parsed.listings.length, 2);
  const [first] = parsed.listings;
  assert.deepEqual(first.images, [{ url: "https://cdn.example.com/a.avif", tag: "Vehicle" }]);
  assert.equal(decodeXmlText(first.fields.url), "https://vendor.example.com/car/1"); // not the image url
  assert.throws(() => parseAutomaxFeed("<html></html>"), /not a <listings>/);
  assert.throws(() => parseAutomaxFeed('<!DOCTYPE x [<!ENTITY a "b">]><listings></listings>'), /entity/);
});

test("mapper: converts values to GulfInCart vocabulary", () => {
  const { vehicle, warnings } = mapAutomaxListing(parseOne(listingXml()), options);
  assert.equal(vehicle.externalId, "MER-CLA-27-0794_uae");
  assert.equal(vehicle.title, "2027 Mercedes-Benz CLA-Class Test & Drive");
  assert.equal(vehicle.description, "Brand new \"AMG\" car.");
  assert.equal(vehicle.fuelType, "Petrol");
  assert.equal(vehicle.transmission, "Automatic");
  assert.equal(vehicle.driveType, "4WD");
  assert.equal(vehicle.mileageKm, 0);
  assert.equal(vehicle.condition, "NEW");
  assert.equal(vehicle.price, 229999);
  assert.equal(vehicle.currency, "AED");
  assert.equal(vehicle.horsepower, 163);
  assert.equal(vehicle.engineLitres, "1.5L");
  assert.equal(vehicle.isGccSpecs, true);
  assert.equal(vehicle.isCommercial, false);
  assert.equal(vehicle.bodyStyleLabel, "Coupe");
  assert.deepEqual(vehicle.features, ["Adaptive Cruise Control", "360° Camera", "AMG Rims 19\""]);
  assert.equal(vehicle.brochureUrl, "https://dropbox.example.com/x.pdf?a=1&b=2");
  assert.deepEqual(vehicle.photos, ["https://cdn.example.com/a.avif", "https://cdn.example.com/b.avif"]);
  assert.deepEqual(warnings, []);
});

test("mapper: pickups are commercial, miles convert to km, used cars detected", () => {
  const pickup = mapAutomaxListing(parseOne(listingXml({ make: "RAM", model: "1500", body: "PICKUP_TRUCK" })), options).vehicle;
  assert.equal(pickup.isCommercial, true);
  assert.equal(pickup.bodyStyleLabel, "Pickup Truck");

  const used = mapAutomaxListing(parseOne(listingXml({ mileage: "3000 Km", badge: "Featured" })), options).vehicle;
  assert.equal(used.mileageKm, 3000);
  assert.equal(used.condition, "USED");

  const miles = mapAutomaxListing(parseOne(listingXml({ mileage: "1000 Miles" })), options).vehicle;
  assert.equal(miles.mileageKm, 1609);

  const bare = mapAutomaxListing(parseOne(listingXml({ mileage: "50000", badge: "Used" })), options).vehicle;
  assert.equal(bare.mileageKm, 50000);
  assert.equal(bare.condition, "USED");

  const odd = mapAutomaxListing(parseOne(listingXml({ drivetrain: "RWd" })), options).vehicle;
  assert.equal(odd.driveType, "RWD");
});

test("mapper: skips sold, wrong currency, missing price and photo-less cars; caps photos", () => {
  assert.match(mapAutomaxListing(parseOne(listingXml({ sold: "true" })), options).skipReason, /sold/);
  assert.match(mapAutomaxListing(parseOne(listingXml({ stock: "false" })), options).skipReason, /out of stock/);
  assert.match(mapAutomaxListing(parseOne(listingXml({ price: "1000 SAR" })), options).skipReason, /SAR/);
  const noPrice = parseOne(listingXml({ price: "" }));
  noPrice.fields.price_aed = "";
  assert.match(mapAutomaxListing(noPrice, options).skipReason, /price/);
  const noPhotos = parseOne(listingXml({ photos: "http://insecure.example.com/a.jpg" }));
  noPhotos.images = [];
  assert.match(mapAutomaxListing(noPhotos, options).skipReason, /photos/);

  const many = Array.from({ length: 40 }, (_, index) => `https://cdn.example.com/${index}.avif`).join(" | ");
  const capped = mapAutomaxListing(parseOne(listingXml({ photos: many })), { ...options, maxPhotos: 10 });
  assert.equal(capped.vehicle.photos.length, 10);
  assert.match(capped.warnings[0], /limited to 10 of 41/);
});

test("builder: matches our catalogue, falls back to Other, sets location and hash", () => {
  const id = () => new mongoose.Types.ObjectId();
  const car = { _id: id(), name: "Cars", vehicleFormType: "CAR" };
  const commercial = { _id: id(), name: "Commercial Vehicles", vehicleFormType: "COMMERCIAL" };
  const benz = { _id: id(), name: "Mercedes Benz", category: car._id };
  const cla = { _id: id(), name: "CLA", brand: benz._id, category: car._id };
  const context = {
    car,
    commercial,
    brandsByCategory: new Map([[String(car._id), new Map([[compactName(benz.name), benz]])]]),
    modelsByBrand: new Map([[String(benz._id), new Map([[compactName(cla.name), cla]])]]),
    facetsByCategory: new Map([[String(car._id), [{ label: "Coupe", value: "coupe" }]], [String(commercial._id), [{ label: "Pickup", value: "pickup" }]]]),
  };
  const source = { country: "AE", defaultLocation: { governorate: "Dubai", city: "Al Quoz" } };

  const benzVehicle = mapAutomaxListing(parseOne(listingXml()), options).vehicle;
  const built = buildListingFields(benzVehicle, context, source, "AutoMax Group");
  assert.equal(String(built.fields.category), String(car._id));
  assert.equal(String(built.fields.vehicleInfo.brand), String(benz._id));
  assert.equal(String(built.fields.vehicleInfo.catalogModel), String(cla._id)); // "CLA-Class" -> "CLA"
  assert.equal(built.fields.vehicleInfo.bodyType, "Coupe");
  assert.equal(built.fields.vehicleInfo.companyName, "AutoMax Group");
  assert.equal(built.fields.listingType, "SALE");
  assert.deepEqual(built.fields.location, { country: "United Arab Emirates", governorate: "Dubai", city: "Al Quoz" });
  assert.equal(built.fields.media.featuredImage.url, "https://cdn.example.com/a.avif");
  assert.equal(built.fields.specs.warranty, "Dealer");
  assert.equal(hashListingFields(built.fields), hashListingFields(built.fields));

  const amg = mapAutomaxListing(parseOne(listingXml({ make: "Mercedes-AMG", model: "CLA-Class" })), options).vehicle;
  assert.equal(String(buildListingFields(amg, context, source).fields.vehicleInfo.brand), String(benz._id));

  const ram = mapAutomaxListing(parseOne(listingXml({ make: "RAM", model: "1500", body: "PICKUP_TRUCK" })), options).vehicle;
  const ramBuilt = buildListingFields(ram, context, source);
  assert.equal(String(ramBuilt.fields.category), String(commercial._id));
  assert.equal(ramBuilt.fields.vehicleInfo.brand, null);
  assert.equal(ramBuilt.fields.vehicleInfo.brandOther, "RAM");
  assert.equal(ramBuilt.fields.vehicleInfo.catalogModelOther, "1500");
  assert.equal(ramBuilt.fields.vehicleInfo.bodyType, "Pickup");
  assert.equal(ramBuilt.fields.specs.fuelType, "Petrol");
  assert.notEqual(hashListingFields(ramBuilt.fields), hashListingFields(built.fields));

  assert.match(buildListingFields(ram, { ...context, commercial: null }, source).skipReason, /Commercial Vehicles/);
});

test("fetcher: only public https feed URLs are allowed", async () => {
  for (const url of [
    "http://automaxgroup.me/uae/api",
    "https://user:pass@automaxgroup.me/uae/api",
    "https://localhost/feed",
    "https://127.0.0.1/feed",
    "https://10.1.2.3/feed",
    "https://169.254.169.254/latest/meta-data",
    "https://[::1]/feed",
    "https://automaxgroup.me:8443/feed",
    "not a url",
  ]) {
    // eslint-disable-next-line no-await-in-loop
    await assert.rejects(assertPublicHttpsUrl(url), { statusCode: 400 }, url);
  }
});

test("test mode: feeds are hidden unless LIVE and the server allows going live", () => {
  const locked = {};
  const allowed = { FEED_IMPORT_ALLOW_LIVE: "true" };
  assert.equal(getEffectiveFeedVisibility({ visibility: "LIVE" }, locked), "HIDDEN");
  assert.equal(getEffectiveFeedVisibility({ visibility: "LIVE" }, { FEED_IMPORT_ALLOW_LIVE: "TRUE" }), "HIDDEN");
  assert.equal(getEffectiveFeedVisibility({ visibility: "HIDDEN" }, allowed), "HIDDEN");
  assert.equal(getEffectiveFeedVisibility({}, allowed), "HIDDEN");
  assert.equal(getEffectiveFeedVisibility({ visibility: "live" }, allowed), "HIDDEN");
  assert.equal(getEffectiveFeedVisibility(null, allowed), "HIDDEN");
  assert.equal(getEffectiveFeedVisibility({ visibility: "LIVE" }, allowed), "LIVE");
  // Hidden cars use a status that no public page shows.
  assert.equal(FEED_LISTING_STATUS[FEED_VISIBILITY.HIDDEN], "DRAFT");
  assert.equal(FEED_LISTING_STATUS[FEED_VISIBILITY.LIVE], "PUBLISHED");
});

test("test mode: a new feed always starts hidden; only an update can change it", () => {
  const base = { name: "AutoMax UAE", url: "https://automaxgroup.me/uae/api", country: "AE", dealerEmail: "dealer@example.com" };
  assert.ok(createFeedSourceSchema.validate({ ...base, visibility: "LIVE" }).error, "create must refuse visibility");
  assert.equal(createFeedSourceSchema.validate(base).value.visibility, undefined);
  assert.equal(new FeedSource({ ...base, currency: "AED", dealerUser: new mongoose.Types.ObjectId() }).visibility, "HIDDEN");
  assert.equal(updateFeedSourceSchema.validate({ visibility: "live" }).value.visibility, "LIVE");
  assert.ok(updateFeedSourceSchema.validate({ visibility: "PUBLIC" }).error);
});
