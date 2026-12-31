import assert from "node:assert/strict";
import test from "node:test";
import User from "../src/modules/user/user.model.js";
import { loginUserService } from "../src/modules/auth/auth.service.js";
import { errorHandler } from "../src/middlewares/error.middleware.js";

for (const contactType of ["email", "phone"]) {
  test(`missing ${contactType} account returns a specific message and stable frontend code`, async (t) => {
    let lookup;
    t.mock.method(User, "findOne", (query) => {
      lookup = query;
      return { select: async () => null };
    });
    const payload = contactType === "phone"
      ? { loginType: "phone", phone: "+973 36001234", password: "Password1!" }
      : { loginType: "email", email: "missing@example.com", password: "Password1!" };
    await assert.rejects(loginUserService(payload), (error) => {
      assert.equal(error.statusCode, 404);
      assert.equal(error.message, contactType === "phone"
        ? "No account exists with this phone number. Please create an account."
        : "No account exists with this email address. Please create an account.");
      const res = { status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; } };
      errorHandler(error, {}, res, () => {});
      assert.equal(res.statusCode, 404);
      assert.deepEqual(res.body.details, { code: "ACCOUNT_NOT_FOUND", contactType });
      return true;
    });
    assert.deepEqual(lookup, contactType === "phone"
      ? { countryCode: "+973", phone: "36001234" }
      : { email: "missing@example.com" });
  });
}

test("wrong password on an existing account remains invalid credentials without signup hint", async (t) => {
  t.mock.method(User, "findOne", () => ({ select: async () => ({
    isActive: true, isEmailVerified: true, comparePassword: async () => false,
  }) }));
  await assert.rejects(loginUserService({ email: "existing@example.com", password: "Wrong1!" }), (error) => {
    assert.equal(error.statusCode, 401);
    assert.equal(error.message, "Invalid credentials");
    assert.equal(error.details, undefined);
    return true;
  });
});

for (const [user, message] of [
  [{ isActive: false, isEmailVerified: true }, "Your account is inactive"],
  [{ isActive: true, isEmailVerified: false }, "Please verify your email before signing in"],
]) {
  test(`existing account retains restriction: ${message}`, async (t) => {
    t.mock.method(User, "findOne", () => ({ select: async () => user }));
    await assert.rejects(loginUserService({ email: "existing@example.com", password: "Password1!" }), (error) => {
      assert.equal(error.statusCode, 403);
      assert.equal(error.message, message);
      assert.equal(error.details, undefined);
      return true;
    });
  });
}
