import dns from "node:dns/promises";
import net from "node:net";

import ApiError from "../../utils/ApiError.js";

/*
| Downloads a vendor feed safely:
|   - https only, no credentials in the URL
|   - the host must resolve to public IP addresses (no localhost / private
|     network / cloud metadata), checked again on every redirect
|   - size and time limits
*/

const MAX_REDIRECTS = 3;

const isPrivateIPv4 = (ip) => {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
};

const isPrivateIp = (ip) => {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  const lower = ip.toLowerCase();
  if (lower.startsWith("::ffff:")) return isPrivateIPv4(lower.slice(7));
  return (
    lower === "::" || lower === "::1" ||
    lower.startsWith("fc") || lower.startsWith("fd") || // unique local
    lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb") || // link-local
    lower.startsWith("ff") // multicast
  );
};

export const assertPublicHttpsUrl = async (value) => {
  let url;
  try {
    url = new URL(String(value || "").trim());
  } catch {
    throw ApiError(400, "Feed URL is not a valid URL");
  }
  if (url.protocol !== "https:") throw ApiError(400, "Feed URL must use https");
  if (url.username || url.password) throw ApiError(400, "Feed URL must not contain credentials");
  if (url.port && url.port !== "443") throw ApiError(400, "Feed URL must use the standard https port");

  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".internal")) {
    throw ApiError(400, "Feed URL must point to a public website");
  }
  let addresses;
  try {
    addresses = net.isIP(hostname) ? [{ address: hostname }] : await dns.lookup(hostname, { all: true });
  } catch {
    throw ApiError(400, "Feed URL host could not be found");
  }
  if (!addresses.length || addresses.some(({ address }) => isPrivateIp(address))) {
    throw ApiError(400, "Feed URL must point to a public website");
  }
  return url;
};

const readLimited = async (response, maxBytes) => {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new Error(`Feed is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`Feed is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
};

export const fetchFeedText = async (feedUrl, { timeoutMs, maxBytes }) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let url = await assertPublicHttpsUrl(feedUrl);
    for (let redirect = 0; ; redirect += 1) {
      let response;
      try {
        response = await fetch(url, {
          redirect: "manual",
          signal: controller.signal,
          headers: { Accept: "application/xml,text/xml;q=0.9,*/*;q=0.5", "User-Agent": "GulfInCart-FeedImport/1.0" },
        });
      } catch (error) {
        throw new Error(error?.name === "AbortError" ? "Feed download timed out" : "Feed could not be downloaded");
      }
      if (response.status >= 300 && response.status < 400 && response.headers.get("location")) {
        if (redirect >= MAX_REDIRECTS) throw new Error("Feed redirected too many times");
        url = await assertPublicHttpsUrl(new URL(response.headers.get("location"), url).toString());
        continue;
      }
      if (!response.ok) throw new Error(`Feed returned HTTP ${response.status}`);
      const contentType = String(response.headers.get("content-type") || "").toLowerCase();
      if (contentType && !/xml|text\/plain|octet-stream/.test(contentType)) {
        throw new Error(`Feed returned unexpected content type "${contentType}"`);
      }
      return await readLimited(response, maxBytes);
    }
  } finally {
    clearTimeout(timer);
  }
};
