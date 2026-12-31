import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import app from "../src/app.js";
import { apiLimiter, authLimiter } from "../src/middlewares/security.middleware.js";

test("user sign-in has its own quota even when the API and shared auth quotas are exhausted", async (t) => {
  const client = { ip: "127.0.0.1", method: "GET", originalUrl: "/api/v1/home-stats" };
  for (let request = 0; request < 1200; request += 1) {
    apiLimiter(client, {}, () => {});
  }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    authLimiter(client, {}, () => {});
  }

  const server = app.listen(0, client.ip);
  t.after(() => server.close());
  await once(server, "listening");
  const api = `http://${client.ip}:${server.address().port}/api/v1`;

  const general = await fetch(`${api}/home-stats`);
  assert.equal(general.status, 429);
  assert.equal((await general.json()).message, "Too many requests. Please try again later.");

  const login = (path) => fetch(`${api}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const path = attempt === 0 ? "/auth/user/login/?source=test" : "/auth/user/login";
    const response = await login(path);
    assert.equal(response.status, 400);
    await response.json();
  }

  const blockedLogin = await login("/auth/user/login");
  assert.equal(blockedLogin.status, 429);
  assert.equal((await blockedLogin.json()).message, "Too many sign-in attempts. Please try again later.");
  assert.ok(Number(blockedLogin.headers.get("Retry-After")) > 0);
});
