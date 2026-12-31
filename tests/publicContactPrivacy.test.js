import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { maskContactNumber, protectPublicContacts, stripListingContactText } from '../src/utils/publicContactPrivacy.js';
import leadRoutes from '../src/modules/leads/lead.routes.js';
import listingRoutes from '../src/modules/vehicleListing/vehicleListing.routes.js';
import VehicleListing, { ViewLog } from '../src/modules/vehicleListing/vehicleListing.model.js';
import User from '../src/modules/user/user.model.js';

test('masks the last four digits even when separated, including short numbers', () => {
  assert.equal(maskContactNumber('+971 50 123 4567'), '+971 50 123 XXXX');
  assert.equal(maskContactNumber('+971 50 123 45-67'), '+971 50 123 XX-XX');
  assert.equal(maskContactNumber('123'), 'XXX');
  assert.equal(maskContactNumber(''), '');
  assert.equal(maskContactNumber(null), null);
});

test('guest payloads mask contact fields in every duplicate without mutating the source', () => {
  const phone = '+971501234567';
  const listing = {
    owner: { phone }, ownerDetails: { phone },
    vehicleInfo: { mobileNumber: phone, whatsappNumber: phone, plateNumber: '4567' },
    seller: { phone, phone2: phone, phone3: phone, whatsapp: phone },
    nested: [{ business: { phone } }],
  };
  const response = protectPublicContacts(listing);
  assert.ok(!JSON.stringify(response).includes(phone));
  assert.equal(response.ownerDetails.phone, '+97150123XXXX');
  assert.equal(response.vehicleInfo.plateNumber, '4567');
  assert.equal(listing.owner.phone, phone);
  assert.equal(protectPublicContacts(listing, true), listing);
});

test('both enquiry endpoints reject unauthenticated submissions before validation or database access', async () => {
  const app = express();
  app.use(express.json());
  app.use('/leads', leadRoutes);
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    for (const route of ['listings', 'sellers']) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/leads/${route}/507f1f77bcf86cd799439011`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
      });
      assert.equal(response.status, 401);
      assert.match((await response.json()).message, /access token is required/);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('listing copy removes contact details while keeping vehicle details', () => {
  assert.equal(
    stripListingContactText('Full service history, 72,000 km.<br>WhatsApp: &#43;973 3600 1234\nEmail: seller@example.com'),
    'Full service history, 72,000 km.',
  );
  assert.equal(stripListingContactText('بحالة ممتازة\nللتواصل: ٣٦٠٠١٢٣٤'), 'بحالة ممتازة');
  assert.equal(stripListingContactText('VIP Number 12345678', '12345678'), 'VIP Number 12345678');
});

test('public listing requests release contact fields only to an active authenticated account', async (t) => {
  const id = '507f1f77bcf86cd799439011';
  const activeUserId = '507f1f77bcf86cd799439012';
  const inactiveUserId = '507f1f77bcf86cd799439013';
  const number = '+97336001234';
  const email = 'seller@example.com';
  const previousSecret = process.env.JWT_ACCESS_SECRET;
  process.env.JWT_ACCESS_SECRET = 'listing-privacy-test-only';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET;
    else process.env.JWT_ACCESS_SECRET = previousSecret;
  });
  t.mock.method(User, 'findById', (userId) => ({
    select: () => ({ lean: async () => ({ _id: userId, isActive: userId !== inactiveUserId }) }),
  }));
  t.mock.method(ViewLog, 'exists', async () => true);
  const queries = [];
  t.mock.method(VehicleListing, 'aggregate', async (pipeline) => {
    queries.push(pipeline);
    return [{
      _id: id,
      owner: { phone: number, email },
      ownerDetails: { phone: number, email },
      vehicleInfo: { mobileNumber: number, whatsappNumber: number, contactEmail: email,
        title: 'Ford Territory Titanium 2024', description: `Excellent condition. For more info: ${number}\n${email}` },
      translations: { ar: { source: number, value: email } },
    }];
  });
  const app = express();
  app.use('/vehicle-listings', listingRoutes);
  app.use((error, req, res, next) => res.status(error.statusCode || 500).json({ message: error.message }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}/vehicle-listings/public/${id}`;
  const token = (userId, expiresIn = 60) => jwt.sign({ accountType: 'USER', userId },
    process.env.JWT_ACCESS_SECRET, { expiresIn });
  const get = (bearer) => fetch(url, bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : {});

  for (const bearer of [null, 'invalid', token(inactiveUserId), token(activeUserId, -1)]) {
    const response = await get(bearer);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.match(response.headers.get('vary'), /Authorization/i);
    const { data } = await response.json();
    assert.equal(data.vehicleInfo.description, 'Excellent condition.');
    assert.equal(data.vehicleInfo.mobileNumber, undefined);
    assert.equal(data.ownerDetails.email, undefined);
    assert.equal(data.translations, undefined);
    assert.doesNotMatch(JSON.stringify(data), /36001234|seller@example\.com/);
    const pipeline = queries.at(-1);
    assert.ok(pipeline[1].$unset.includes('vehicleInfo.mobileNumber'));
    assert.equal(pipeline.find((stage) => stage.$lookup?.from === 'users').$lookup.pipeline[1].$project.phone, undefined);
  }

  const response = await get(token(activeUserId));
  assert.equal(response.status, 200);
  const { data } = await response.json();
  assert.equal(data.owner.phone, number);
  assert.equal(data.owner.email, email);
  assert.equal(data.vehicleInfo.mobileNumber, number);
  assert.equal(data.vehicleInfo.description, 'Excellent condition.');
});
