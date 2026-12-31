# Invoice PDF template

`invoice.template.html` is the shared downloaded/printed invoice design for Admin,
Dealer and User. Edit HTML/CSS here; keep placeholders in `{{name}}` format.
The renderer rejects unknown placeholders instead of downloading a broken invoice.
`{{lineItems}}` is the only HTML slot; customer and purchase values are escaped.
The logo is embedded from `assets/logo.png`, so PDFs do not depend on external assets.

The existing invoice JSON API remains available for the website's detail views.
PDF downloads use these routes under `/api/v1/payments`:

- `/:paymentId/invoice/download` — authenticated owner.
- `/admin/:paymentId/invoice/download` — authenticated admin.
- `/dealer-subscriptions/:paymentId/invoice/download` — owned subscription ID;
  resolves its payment, with a fallback for paid legacy billing records.
- `/advertisements/:paymentId/invoice/download` — owned advertisement ID;
  resolves its payment or its funding dealer subscription.
- `/:paymentId/invoice/download-link?token=...` — invoice-specific signed email
  link, valid for seven days. Afterwards download from the logged-in account.

Unsuccessful payments and grants without a payment receipt do not produce paid invoices.
Payment emails use the same invoice data and PDF generator. Previously sent emails
retain their old links; their website invoice pages now download the shared PDF.

## Runtime

Run `npm ci`. The Docker image installs Chromium and Arabic fonts; rebuild it after
updating dependencies. On other servers install Chrome/Chromium and set
`PUPPETEER_EXECUTABLE_PATH`. The renderer also detects standard Windows Chrome/Edge
and Linux Chromium locations. It uses a fresh browser per request and closes it
after rendering, with external network requests and JavaScript disabled.

Set `PUBLIC_API_URL` to the public API base including `/api/v1` for emailed links
(default: `https://api.gulfincart.com/api/v1`). `JWT_ACCESS_SECRET` signs those links.
Set `INVOICE_VAT_NUMBER` to the actual company VAT registration number if applicable;
an absent registration number is never fabricated. Tax, add-ons and bundle discounts
come from stored purchase/payment values, not current plan prices.
New plan payments save a tax snapshot with the charge when the resolved quote
matches the amount being paid. Historical records without a complete breakdown
show `Not itemized in record`; they do not claim zero VAT or recalculate old tax.

Verification: `node --test tests/invoicePdf.test.js`. Requires local HTTP access and
Chrome/Chromium for the PDF route integration tests; no database or SMTP is used.
