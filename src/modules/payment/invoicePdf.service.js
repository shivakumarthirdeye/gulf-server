import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import puppeteer from "puppeteer-core";
import jwt from "jsonwebtoken";
import ApiError from "../../utils/ApiError.js";

const templateUrl = new URL("../../templates/invoice/invoice.template.html", import.meta.url);
const logoUrl = new URL("../../templates/invoice/assets/logo.png", import.meta.url);
const escapeHtml = (value) => String(value ?? "-").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);
const date = (value) => value && Number.isFinite(new Date(value).getTime())
  ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(value)) : "-";
const amount = (value) => Number(value || 0).toFixed(3);

export const renderInvoiceHtml = async (invoice) => {
  const [template, logo] = await Promise.all([readFile(templateUrl, "utf8"), readFile(logoUrl)]);
  const meta = invoice.meta || {};
  const fields = {
    logoUrl: `data:image/png;base64,${logo.toString("base64")}`,
    invoiceNumber: invoice.invoiceNumber,
    invoiceDate: date(invoice.issuedAt), paymentDate: date(invoice.paidAt),
    paymentStatus: invoice.status === "CAPTURED" ? "PAID" : invoice.status,
    customerName: invoice.billedTo?.name, customerEmail: invoice.billedTo?.email || "-",
    customerPhone: invoice.billedTo?.phone || "-", customerCountry: invoice.billedTo?.country || "-",
    companyName: invoice.billedTo?.companyName || "-",
    transactionId: invoice.paymentId, paymentMethod: invoice.paymentMethod, currency: invoice.currency,
    purchaseCategory: String(meta.category || invoice.purpose || "").replaceAll("_", " "),
    packageName: meta.packageName || invoice.lineItems?.[0]?.description,
    listingId: meta.listingId || "-", itemName: meta.itemName || "-",
    packageDuration: meta.duration || "-", quantity: meta.bundleQuantity || 1,
    activationDate: date(meta.validFrom), expiryDate: date(meta.validUntil),
    vatNumber: process.env.INVOICE_VAT_NUMBER || "Not provided",
    subtotal: amount(invoice.subtotal), addons: amount(invoice.addons), discount: amount(invoice.discount),
    vatRate: Number(invoice.vatRate || 0), vatAmount: amount(invoice.vatAmount),
    taxLabel: invoice.taxKnown ? (invoice.vatRate == null ? "VAT" : `VAT (${invoice.vatRate}%)`) : "Tax breakdown",
    taxAmountDisplay: invoice.taxKnown ? `${invoice.currency} ${amount(invoice.vatAmount)}` : "Not itemized in record",
    total: amount(invoice.total), walletAmount: amount(invoice.walletAmount), onlineAmount: amount(invoice.onlineAmount),
  };
  const rows = (invoice.lineItems || []).map((item) => `<tr><td>${escapeHtml(item.description)}<small>${escapeHtml(item.reference || "")}</small></td><td class="num">${escapeHtml(item.quantity || 1)}</td><td class="num">${escapeHtml(invoice.currency)} ${amount(item.amount / (item.quantity || 1))}</td><td class="num">${escapeHtml(invoice.currency)} ${amount(item.amount)}</td></tr>`).join("");
  return template.replace(/{{\s*(\w+)\s*}}/g, (_, key) => {
    if (key === "lineItems") return rows;
    if (!(key in fields)) throw new Error(`Unknown invoice placeholder: ${key}`);
    return escapeHtml(fields[key]);
  });
};

const browserPath = () => {
  const candidates = [process.env.PUPPETEER_EXECUTABLE_PATH,
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "/usr/bin/chromium-browser", "/usr/bin/chromium", "/usr/bin/google-chrome"];
  const executablePath = candidates.find((candidate) => candidate && existsSync(candidate));
  if (!executablePath) throw new Error("Invoice PDF requires Chromium. Set PUPPETEER_EXECUTABLE_PATH to its executable.");
  return executablePath;
};

export const generateInvoicePdf = async (invoice) => {
  const html = await renderInvoiceHtml(invoice);
  const browser = await puppeteer.launch({
    executablePath: browserPath(), headless: true,
    args: process.env.PUPPETEER_NO_SANDBOX === "true" ? ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"] : [],
  });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", (request) => request.url().startsWith("data:") || request.url() === "about:blank" ? request.continue() : request.abort());
    await page.setContent(html, { waitUntil: "load", timeout: 30000 });
    return Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true, timeout: 30000 }));
  } finally {
    await browser.close();
  }
};

export const createInvoiceDownloadUrl = ({ paymentId, userId }) => {
  const token = jwt.sign({ paymentId }, process.env.JWT_ACCESS_SECRET, {
    algorithm: "HS256", subject: String(userId), audience: "invoice-download", issuer: "gulfincart", expiresIn: "7d",
  });
  const base = (process.env.PUBLIC_API_URL || "https://api.gulfincart.com/api/v1").replace(/\/$/, "");
  return `${base}/payments/${encodeURIComponent(paymentId)}/invoice/download-link?token=${encodeURIComponent(token)}`;
};

export const verifyInvoiceDownloadToken = (token, paymentId) => {
  try {
    if (typeof token !== "string") throw new Error("Missing token");
    const payload = jwt.verify(token, process.env.JWT_ACCESS_SECRET, {
      algorithms: ["HS256"], audience: "invoice-download", issuer: "gulfincart",
    });
    if (payload.paymentId !== paymentId || !payload.sub) throw new Error("Invoice mismatch");
    return payload.sub;
  } catch {
    throw ApiError(401, "Invalid or expired invoice link. Download the invoice from your account.");
  }
};
