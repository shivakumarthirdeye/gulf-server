const SUPPORTED_LANGUAGES = new Set(["en", "ar"]);
const MAX_TEXT_LENGTH = 5000;
const MAX_BATCH_BYTES = 25000;
const MAX_BATCH_ITEMS = 128;
const CACHE_VERSION = 1;
const inFlight = new Map();
const recentTranslations = new Map();
const RECENT_TRANSLATION_LIMIT = 1000;
const RECENT_TRANSLATION_TTL = 60 * 60 * 1000;

let warnedMissingKey = false;

export const resolveLanguage = (req = {}) => {
  const rawLanguage =
    req.query?.lang ||
    req.query?.language ||
    req.headers?.["x-language"] ||
    req.headers?.["accept-language"] ||
    "en";
  const language = String(rawLanguage).toLowerCase().split(",")[0].split("-")[0].trim();

  return SUPPORTED_LANGUAGES.has(language) ? language : "en";
};

const getApiKey = () =>
  process.env.GOOGLE_TRANSLATE_API_KEY ||
  process.env.GOOGLE_TRANSLATION_API_KEY ||
  process.env.GOOGLE_CLOUD_TRANSLATION_API_KEY ||
  process.env.CLOUD_TRANSLATION_API_KEY ||
  process.env.TRANSLATE_API_KEY ||
  "";

const decodeHtmlEntities = (value = "") =>
  String(value)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

const getValue = (target, path) =>
  String(path)
    .split(".")
    .reduce((current, key) => (current == null ? undefined : current[key]), target);

const setValue = (target, path, value) => {
  const parts = String(path).split(".");
  const last = parts.pop();
  let current = target;

  for (const part of parts) {
    if (!current[part] || typeof current[part] !== "object") {
      current[part] = {};
    }

    current = current[part];
  }

  current[last] = value;
};

const getCacheEntry = (document, language, path) =>
  getValue(document, `translations.${language}.${path}`);

const shouldTranslateText = (text) =>
  /[A-Za-z]/.test(text) &&
  !/^https?:\/\//i.test(text) &&
  !(/^[A-Z0-9\s.,:+\-_/()[\]#%]+$/.test(text) && /\d/.test(text));

const splitText = (text) => {
  const parts = [];
  let remaining = text;
  while (remaining.length > MAX_TEXT_LENGTH) {
    const boundary = remaining.lastIndexOf(" ", MAX_TEXT_LENGTH);
    let end = boundary > MAX_TEXT_LENGTH / 2 ? boundary : MAX_TEXT_LENGTH;
    if (/[\uD800-\uDBFF]/.test(remaining[end - 1])) end--;
    parts.push(remaining.slice(0, end));
    remaining = remaining.slice(end);
  }
  parts.push(remaining);
  return parts;
};

// The caller supplies sanitized HTML. Translate only text between tags so URLs,
// styles, and inline markup stay intact and never enter the provider payload.
const prepareParts = (source, html) => {
  const segments = html ? source.split(/(<(?:[^"'<>]|"[^"]*"|'[^']*')*>)/g) : [source];

  return segments.flatMap((segment, index) => {
    if (html && index % 2 === 1) return [{ value: segment, translate: false }];
    return splitText(segment).map((part) => ({
      value: part,
      translate: shouldTranslateText(html ? part.replace(/&[\w#]+;/g, "") : part),
    }));
  });
};

const getValidEntry = (document, language, path, source, html) => {
  const entry = getCacheEntry(document, language, path);
  if (entry?.source !== source || !entry.value?.trim()) return null;
  return entry.version === CACHE_VERSION || (!html && entry.value !== source)
    ? entry
    : null;
};

export const hasCachedTranslation = (document, language, path, html = false) => {
  const source = String(getValue(document, path) ?? "").trim();
  return !prepareParts(source, html).some((part) => part.translate) ||
    Boolean(getValidEntry(document, language, path, source, html));
};

const requestTranslations = async (texts, language, format) => {
  const apiKey = getApiKey();
  if (!apiKey) {
    if (!warnedMissingKey) {
      console.warn("[translation] Google Translation API key is missing.");
      warnedMissingKey = true;
    }
    return [];
  }

  try {
    const response = await fetch(
      `https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ q: texts, source: "en", target: language, format }),
      },
    );
    if (!response.ok) {
      console.error("[translation] Google Translation API failed", response.status);
      return [];
    }

    const payload = await response.json();
    return (payload?.data?.translations || []).map(({ translatedText }) => {
      if (typeof translatedText !== "string" || !translatedText.trim()) return null;
      return format === "html" ? translatedText : decodeHtmlEntities(translatedText);
    });
  } catch (error) {
    console.error("[translation] Google Translation API error", error.name);
    return [];
  }
};

const getTranslation = (language, format, text, owned) => {
  const key = JSON.stringify([language, format, text]);
  const recent = recentTranslations.get(key);
  if (recent?.expiresAt > Date.now()) return Promise.resolve(recent.value);
  if (recent) recentTranslations.delete(key);

  const active = inFlight.get(key);
  if (active) return active;

  const { promise, resolve } = Promise.withResolvers();
  inFlight.set(key, promise);
  owned.push({
    key, format, text,
    resolve(value) {
      if (value && text.length <= 256 && value.length <= 512) {
        if (recentTranslations.size >= RECENT_TRANSLATION_LIMIT) {
          recentTranslations.delete(recentTranslations.keys().next().value);
        }
        recentTranslations.set(key, { value, expiresAt: Date.now() + RECENT_TRANSLATION_TTL });
      }
      resolve(value);
    },
  });
  return promise;
};

const sendBatches = async (items, language, format) => {
  let batch = [];
  let bytes = 0;
  const send = async () => {
    if (!batch.length) return;
    const translations = await requestTranslations(batch.map(({ text }) => text), language, format);
    batch.forEach(({ resolve }, index) => resolve(translations[index] ?? null));
    batch = [];
    bytes = 0;
  };

  for (const item of items) {
    const size = Buffer.byteLength(JSON.stringify(item.text)) + 1;
    if (bytes + size > MAX_BATCH_BYTES || batch.length >= MAX_BATCH_ITEMS) await send();
    batch.push(item);
    bytes += size;
  }
  await send();
};

export const translateDocuments = async ({
  documents = [],
  model = null,
  language = "en",
  paths = [],
  htmlPaths = [],
}) => {
  if (language === "en" || !SUPPORTED_LANGUAGES.has(language) || !Array.isArray(documents) || !documents.length || !paths.length) {
    return documents;
  }

  const owned = [];
  const pending = [];

  const queue = (document, path, value, html) => {
    if (typeof value !== "string" || !value.trim()) return;
    const source = value.trim();
    const cached = getValidEntry(document, language, path, source, html);
    if (cached) {
      setValue(document, path, cached.value);
      return;
    }

    const parts = prepareParts(source, html);
    if (!parts.some((part) => part.translate)) return;

    const translated = parts.map(({ value: part, translate }) => {
      if (!translate) return part;
      const text = part.trim();
      return getTranslation(language, html ? "html" : "text", text, owned)
        .then((result) => result === null ? null : part.replace(text, () => result));
    });
    pending.push({ document, path, source, translated });
  };

  try {
    for (const document of documents) {
      for (const path of paths) {
        const value = getValue(document, path);
        if (Array.isArray(value)) {
          value.forEach((item, index) => queue(document, `${path}.${index}`, item, false));
        } else {
          queue(document, path, value, htmlPaths.includes(path));
        }
      }
    }

    await Promise.all(["text", "html"].map((format) =>
      sendBatches(owned.filter((item) => item.format === format), language, format),
    ));

    const updates = new Map();
    for (const { document, path, source, translated } of pending) {
      const parts = await Promise.all(translated);
      if (parts.includes(null)) continue;

      const value = parts.join("");
      const cachePath = `translations.${language}.${path}`;
      const entry = { source, value, translatedAt: new Date(), version: CACHE_VERSION };
      setValue(document, path, value);
      setValue(document, cachePath, entry);

      const id = document._id || document.id;
      if (model && id) {
        if (!updates.has(String(id))) updates.set(String(id), { id, fields: {} });
        updates.get(String(id)).fields[cachePath] = entry;
      }
    }

    await Promise.all([...updates.values()].map(async ({ id, fields }) => {
      try {
        await model.updateOne({ _id: id }, { $set: fields }, { timestamps: false });
      } catch (error) {
        console.error("[translation] Failed to cache translated fields", error);
      }
    }));
    return documents;
  } finally {
    for (const { key, resolve } of owned) {
      resolve(null);
      inFlight.delete(key);
    }
  }
};

export const translateDocument = async ({ document, model = null, language = "en", paths = [] }) => {
  if (!document) return document;

  await translateDocuments({ documents: [document], model, language, paths });

  return document;
};