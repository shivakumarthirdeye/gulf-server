import {
  createFigmaEmailTemplate,
  escapeHtml,
} from "./baseEmailTemplate.js";

const getFrontendUrl = () => {
  return (process.env.FRONTEND_URL || "https://gulfincart.com").replace(/\/$/, "");
};

const formatDateTime = (value) => {
  if (!value) {
    return "";
  }

  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })
    .format(new Date(value))
    .replace(",", "");
};

const formatDate = (value) => {
  if (!value) {
    return "";
  }

  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date(value));
};

const line = (label, value) =>
  value !== undefined && value !== null && value !== ""
    ? `${escapeHtml(label)} - ${escapeHtml(value)}`
    : "";

export const createCustomerInquiryEmail = ({
  sellerName,
  listingTitle,
  customerName,
  inquiryTime,
  customerMessage,
  ctaUrl,
}) => {
  const safeSellerName = escapeHtml(sellerName || "there");
  const safeListingTitle = escapeHtml(listingTitle || "2023 Toyota Land Cruiser VX");
  const safeCustomerName = escapeHtml(customerName || "Mohammed Hassan");
  const safeInquiryTime = escapeHtml(formatDateTime(inquiryTime) || "08 July 2026 - 10:45 AM");
  const safeCustomerMessage = escapeHtml(
    customerMessage ||
      "Hello, I'm interested in this listing. Is it still available? Can I arrange a viewing this weekend?",
  );

  return {
    subject: "You have a new GulfInCart customer inquiry",
    text:
      `Hi ${sellerName || "there"}, a customer has shown interest in your listing.\n\n` +
      `Listing - ${listingTitle || "2023 Toyota Land Cruiser VX"}\n` +
      `Customer - ${customerName || "Mohammed Hassan"}\n` +
      `Inquiry Time - ${safeInquiryTime}\n\n` +
      `Customer Message - ${customerMessage || safeCustomerMessage}\n\n` +
      "Respond quickly to increase your chances of closing the sale.",
    html: createFigmaEmailTemplate({
      heroTitle: "You Have a New Customer Inquiry",
      lead: "A buyer is interested in your listing.",
      bodyLines: [
        "New Inquiry Received",
        `Hi ${safeSellerName},`,
        "A customer has shown interest in your listing.",
        `Listing - ${safeListingTitle}`,
        `Customer - ${safeCustomerName}`,
        `Inquiry Time - ${safeInquiryTime}`,
        "Customer Message-",
        safeCustomerMessage,
        "Respond quickly to increase your chances of closing the sale.",
      ],
      ctaLabel: "View Inquiry",
      ctaUrl: ctaUrl || `${getFrontendUrl()}/profile/leads`,
    }),
  };
};

export const createPaymentInvoiceEmail = ({
  fullName,
  productName,
  vehicleTitle,
  amountPaid,
  currency = "BHD",
  paymentMethod,
  transactionId,
  paymentDate,
  invoiceUrl,
}) => {
  const displayProductName = productName || "GulfInCart purchase";
  const displayVehicleTitle = vehicleTitle || "-";
  const displayAmount =
    amountPaid !== undefined && amountPaid !== null && amountPaid !== ""
      ? `${currency} ${amountPaid}`
      : `${currency} 0.000`;
  const displayPaymentMethod = paymentMethod || "-";
  const displayTransactionId = transactionId || "-";
  const displayPaymentDate = formatDate(paymentDate) || "-";
  const safeName = escapeHtml(fullName || "there");

  return {
    subject: "Payment Successful - Your Invoice is Ready",
    text:
      `Hi ${fullName || "there"}, we have successfully received your payment.\n\n` +
      `Product - ${displayProductName}\n` +
      `Listing - ${displayVehicleTitle}\n` +
      `Amount Paid - ${displayAmount}\n` +
      `Payment Method - ${displayPaymentMethod}\n` +
      `Transaction ID - ${displayTransactionId}\n` +
      `Payment Date - ${displayPaymentDate}\n\n` +
      `Download your invoice: ${invoiceUrl || `${getFrontendUrl()}/profile/wallet/transactions`}\nThis download link expires after 7 days; you can also download from your account.`,
    html: createFigmaEmailTemplate({
      heroTitle: "Payment Successful",
      lead: "Payment Successful - Your Invoice is Ready",
      bodyLines: [
        "Payment Successful",
        `Hi ${safeName},`,
        "We've successfully received your payment.",
        "Order Summary",
        line("Product", displayProductName),
        line("Listing", displayVehicleTitle),
        line("Amount Paid", displayAmount),
        line("Payment Method", displayPaymentMethod),
        line("Transaction ID", displayTransactionId),
        line("Payment Date", displayPaymentDate),
        "Your invoice is now available for download.",
      ],
      ctaLabel: "Download Invoice",
      ctaUrl: invoiceUrl || `${getFrontendUrl()}/profile/wallet/transactions`,
    }),
  };
};

export const createListingExpiryEmail = ({
  fullName,
  listingTitle,
  expiresAt,
  status = "expired",
  ctaUrl,
}) => {
  const isExpired = status === "expired";
  const displayListingTitle = listingTitle || "Your listing";
  const displayExpiryDate = formatDate(expiresAt) || "soon";
  const safeName = escapeHtml(fullName || "there");
  const safeListingTitle = escapeHtml(displayListingTitle);
  const safeExpiryDate = escapeHtml(displayExpiryDate);
  const subject = isExpired
    ? "Your GulfInCart listing has expired"
    : "Your GulfInCart listing expires soon";
  const lead = isExpired
    ? "Your listing is no longer visible to buyers."
    : "Your listing will expire soon.";
  const statusLine = isExpired
    ? `Your listing expired on ${safeExpiryDate}.`
    : `Your listing is scheduled to expire on ${safeExpiryDate}.`;

  return {
    subject,
    text:
      `Hi ${fullName || "there"},\n\n` +
      `${isExpired ? "Your listing has expired." : "Your listing expires soon."}\n\n` +
      `Listing - ${displayListingTitle}\n` +
      `Expiry Date - ${displayExpiryDate}\n\n` +
      "Visit your listings to renew or manage it.",
    html: createFigmaEmailTemplate({
      heroTitle: isExpired ? "Listing Expired" : "Listing Expiring Soon",
      lead,
      bodyLines: [
        `Hi ${safeName},`,
        statusLine,
        `Listing - ${safeListingTitle}`,
        `Expiry Date - ${safeExpiryDate}`,
        "Visit your listings to renew or manage it.",
      ],
      ctaLabel: "Manage Listing",
      ctaUrl: ctaUrl || `${getFrontendUrl()}/profile/my-listings`,
    }),
  };
};
