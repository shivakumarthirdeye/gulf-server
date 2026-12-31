/*
| Parser for AutoMax-style XML inventory feeds:
|
|   <listings>
|     <listing>
|       <image><url>…</url><tag>Vehicle</tag></image>
|       <vehicle_offer_id>…</vehicle_offer_id>
|       <make>…</make> …
|     </listing>
|   </listings>
|
| Every listing is a flat list of text fields plus <image> blocks, so a small
| purpose-built parser is enough (no XML dependency, no entity expansion
| beyond the standard XML entities, so no XXE / billion-laughs risk).
*/

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

export const decodeXmlText = (value = "") =>
  String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner) => inner)
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
      if (entity[0] === "#") {
        const code = entity[1].toLowerCase() === "x"
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      }
      return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
    })
    .trim();

// Feed text may carry HTML (descriptions); keep plain text only.
export const toPlainText = (value = "") =>
  decodeXmlText(value)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match) => decodeXmlText(match))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const LISTING_BLOCK = /<listing\b[^>]*>([\s\S]*?)<\/listing>/gi;
const IMAGE_BLOCK = /<image\b[^>]*>([\s\S]*?)<\/image>/gi;
// Simple leaf elements: <tag>text</tag> or <tag/>.
const LEAF_FIELD = /<([a-z][a-z0-9_]*)\b[^>]*?(?:\/>|>([\s\S]*?)<\/\1>)/gi;

const parseListingBlock = (block) => {
  const images = [];
  const withoutImages = block.replace(IMAGE_BLOCK, (_, inner) => {
    const url = inner.match(/<url\b[^>]*>([\s\S]*?)<\/url>/i);
    const tag = inner.match(/<tag\b[^>]*>([\s\S]*?)<\/tag>/i);
    if (url) images.push({ url: decodeXmlText(url[1]), tag: tag ? decodeXmlText(tag[1]) : "" });
    return "";
  });

  const fields = {};
  for (const match of withoutImages.matchAll(LEAF_FIELD)) {
    const name = match[1].toLowerCase();
    // First occurrence wins (the feed has a single value per field).
    if (!(name in fields)) fields[name] = match[2] ?? "";
  }

  return { fields, images };
};

/*
| Returns { title, listings: [{ fields, images }] }.
| Throws when the document is not an AutoMax-style listings feed.
*/
export const parseAutomaxFeed = (xml) => {
  const text = String(xml || "");
  if (!/<listings\b/i.test(text)) {
    throw new Error("Feed is not a <listings> XML document");
  }
  if (/<!ENTITY/i.test(text)) {
    throw new Error("Feed contains XML entity declarations, which are not allowed");
  }

  const header = text.split(/<listing\b/i)[0];
  const titleMatch = header.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);

  const listings = [];
  for (const match of text.matchAll(LISTING_BLOCK)) {
    listings.push(parseListingBlock(match[1]));
  }

  return { title: titleMatch ? decodeXmlText(titleMatch[1]) : "", listings };
};
