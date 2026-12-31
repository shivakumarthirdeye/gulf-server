import ApiError from "../../utils/ApiError.js";

const invalidLink = () => ApiError(
  422,
  "We couldn't find a location in this link. In Google Maps, select a place or drop a pin, then tap Share → Copy link.",
  { field: "mapsLink" },
);
const lookupUnavailable = () => ApiError(
  503,
  "Couldn't check the Google Maps link right now. Please try again.",
  { field: "mapsLink" },
);

export const hasListingCoordinates = (location) =>
  Number.isFinite(location?.latitude) && Math.abs(location.latitude) <= 90 &&
  Number.isFinite(location?.longitude) && Math.abs(location.longitude) <= 180;

function readCoordinates(value) {
  const match = value?.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const coordinates = { latitude: Number(match[1]), longitude: Number(match[2]) };
  return hasListingCoordinates(coordinates) ? coordinates : null;
}

const googleMapsHosts = new Set([
  "google.com", "www.google.com", "maps.google.com",
  "www.google.com.bh", "www.google.com.sa", "www.google.ae",
  "www.google.com.kw", "www.google.com.om", "www.google.com.qa",
]);
const isShortLink = (url) =>
  url.hostname === "maps.app.goo.gl" ||
  (url.hostname === "goo.gl" && url.pathname.startsWith("/maps/"));

function readMapsUrl(value) {
  const url = URL.parse(value);
  if (!url || !["http:", "https:"].includes(url.protocol) ||
      url.username || url.password || url.port ||
      !(isShortLink(url) || (
        googleMapsHosts.has(url.hostname) &&
        (url.hostname === "maps.google.com" || /^\/maps(?:\/|$)/.test(url.pathname))
      ))) {
    throw invalidLink();
  }
  url.protocol = "https:";
  return url;
}

async function expandShortLink(url) {
  const signal = AbortSignal.timeout(5000);
  for (let hop = 0; isShortLink(url) && hop < 4; hop += 1) {
    let response;
    try {
      response = await fetch(url, { redirect: "manual", signal });
    } catch {
      throw lookupUnavailable();
    }
    const redirect = response.headers.get("location");
    await response.body?.cancel().catch(() => {});
    if (response.status >= 500 || response.status === 429) throw lookupUnavailable();
    if (response.status < 300 || response.status >= 400 || !redirect) throw invalidLink();
    const next = URL.parse(redirect, url);
    if (!next) throw invalidLink();
    url = readMapsUrl(next.href);
  }
  if (isShortLink(url)) throw invalidLink();
  return url;
}

function decodeSegment(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    throw invalidLink();
  }
}

function readTarget(url) {
  const [, , mode, ...segments] = url.pathname.split("/");
  const detailsIndex = segments.findIndex((segment) =>
    segment.startsWith("@") || segment.startsWith("data="));
  const targetSegments = (detailsIndex === -1 ? segments : segments.slice(0, detailsIndex))
    .join("/").replace(/\/+$/, "").split("/");
  const data = decodeSegment(segments.find((segment) => segment.startsWith("data=")) || "");
  if (mode === "dir" || url.searchParams.has("destination") || url.searchParams.has("daddr")) {
    const explicitDestination = url.searchParams.get("destination") || url.searchParams.get("daddr");
    const destination = explicitDestination ||
      (targetSegments.length >= 2 ? decodeSegment(targetSegments.at(-1)) : "");
    const endpoints = [...data.matchAll(/!1m\d+!1m\d+!1s[^!]+!2m2!1d([\d.-]+)!2d([\d.-]+)/g)];
    const endpoint = !explicitDestination && targetSegments.length >= 2 &&
      endpoints.length === targetSegments.filter(Boolean).length ? endpoints.at(-1) : null;
    const coordinates = readCoordinates(destination) ||
      (endpoint ? readCoordinates(`${endpoint[2]},${endpoint[1]}`) : null);
    return { coordinates, query: destination };
  }

  const query = url.searchParams.get("query") || url.searchParams.get("q") ||
    (["place", "search"].includes(mode) && targetSegments.length
      ? decodeSegment(targetSegments[0])
      : "");
  const pins = [...new Set([...data.matchAll(/!3d([\d.-]+)!4d([\d.-]+)(?=!|$)/g)]
    .map((pin) => `${pin[1]},${pin[2]}`))];
  return {
    coordinates: readCoordinates(query) || (mode === "place" && pins.length === 1
      ? readCoordinates(pins[0])
      : null),
    query,
  };
}

async function lookUpAddress(query, country) {
  const locationIqToken = process.env.LOCATIONIQ_ACCESS_TOKEN?.trim();
  const endpoint = locationIqToken
    ? "https://eu1.locationiq.com/v1/search"
    : process.env.LISTING_MAP_GEOCODER_URL;
  if (!endpoint || !query || /^[\d.,\s-]+$/.test(query)) throw invalidLink();
  const url = URL.parse(endpoint);
  if (!url) throw lookupUnavailable();
  url.searchParams.set("format", locationIqToken ? "json" : "jsonv2");
  if (locationIqToken) url.searchParams.set("key", locationIqToken);
  url.searchParams.set("limit", "2");
  url.searchParams.set("q", [query, country].filter(Boolean).join(", "));
  let results;
  try {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(3500),
    });
    if (response.status === 404) {
      results = [];
    } else {
      if (!response.ok) throw new Error("Address lookup failed");
      results = await response.json();
    }
  } catch {
    throw lookupUnavailable();
  }
  if (!Array.isArray(results) || results.length !== 1) throw invalidLink();
  const coordinates = readCoordinates(`${results[0].lat},${results[0].lon}`);
  if (!coordinates) throw invalidLink();
  return coordinates;
}

// Reuse the preview result when the seller continues, including in-flight lookups.
const recentLookups = new Map();
export function resolveListingMapLink(link, country) {
  if (typeof link !== "string" || link.length > 2048) throw invalidLink();
  const url = readMapsUrl(link);
  const key = JSON.stringify([url.href, country || ""]);
  const existing = recentLookups.get(key);
  if (existing?.expires > Date.now()) return existing.result;
  recentLookups.delete(key);
  if (recentLookups.size >= 500) recentLookups.delete(recentLookups.keys().next().value);

  const entry = { expires: Date.now() + 10 * 60 * 1000 };
  entry.result = (async () => {
    const target = readTarget(await expandShortLink(url));
    return target.coordinates || lookUpAddress(target.query, country);
  })().catch((error) => {
    if (error.statusCode !== 422 && recentLookups.get(key) === entry) recentLookups.delete(key);
    throw error;
  });
  recentLookups.set(key, entry);
  return entry.result;
}
