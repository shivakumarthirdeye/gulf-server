import {
  createFigmaEmailTemplate,
  escapeHtml,
} from "../../utils/mailTemplates/baseEmailTemplate.js";

const getFrontendUrl = () => {
  return (process.env.FRONTEND_URL || "https://gulfincart.com").replace(/\/$/, "");
};

const getListingTitle = (listing) =>
  listing?.vehicleInfo?.title ||
  (String(listing?.category?.vehicleFormType || "").toUpperCase() === "SPECIAL_NUMBER" &&
  listing?.vehicleInfo?.plateNumber
    ? `Special Number ${listing.vehicleInfo.plateNumber}`
    : "") ||
  [
    listing?.vehicleInfo?.manufacturingYear,
    listing?.vehicleInfo?.brand?.name,
    listing?.vehicleInfo?.catalogModel?.name,
    listing?.vehicleInfo?.variantTrim,
  ]
    .filter(Boolean)
    .join(" ") ||
  listing?.listingId ||
  "Listing";

const getPrice = (listing) =>
  listing?.pricing?.price ? `BHD ${Number(listing.pricing.price).toLocaleString("en-US")}` : "";

const line = (label, value) =>
  value !== undefined && value !== null && value !== ""
    ? `${escapeHtml(label)} - ${escapeHtml(value)}`
    : "";

const getDealerPlanName = (dealer) =>
  dealer?.selectedPlan?.planNameSnapshot ||
  dealer?.subscription?.planNameSnapshot ||
  dealer?.business?.subscriptionPlan ||
  "Prestige Page";

const getDealerListingLimit = (dealer) =>
  dealer?.selectedPlan?.listingLimitSnapshot ||
  dealer?.subscription?.listingLimit ||
  dealer?.planLimitsSnapshot?.listingLimit ||
  "";

const createTextTemplate = ({ greetingName, intro, statusLabel, lines = [], reason, note }) =>
  [
    `Hi ${greetingName || "there"},`,
    intro,
    statusLabel ? `Status: ${statusLabel}` : "",
    ...lines,
    reason ? `Reason: ${reason}` : "",
    note ? `Admin note: ${note}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

const buildReviewTemplate = ({
  subject,
  heroTitle,
  lead,
  greetingName,
  intro,
  statusLabel,
  bodyLines,
  reason,
  note,
  ctaLabel,
  ctaUrl,
}) => ({
  subject,
  text: createTextTemplate({
    greetingName,
    intro,
    statusLabel,
    lines: bodyLines.map((bodyLine) => String(bodyLine).replace(/<[^>]*>/g, "")),
    reason,
    note,
  }),
  html: createFigmaEmailTemplate({
    heroTitle,
    lead,
    bodyLines,
    ctaLabel,
    ctaUrl,
  }),
});

export const advertisementApprovalEmailTemplate = ({ userName, advertisement }) =>
  buildReviewTemplate({
    subject: "Your GulfInCart advertisement is approved",
    heroTitle: "Advertisement Status Updated",
    lead: "Your advertisement is now live and visible to buyers across the Gulf.",
    greetingName: userName,
    intro: "Your advertisement has been approved and is now ready to appear on GulfInCart.",
    statusLabel: "Approved",
    ctaLabel: "View My Advertisements",
    ctaUrl: `${getFrontendUrl()}/profile/advertisements`,
    bodyLines: [
      "Great News!",
      `Hi ${escapeHtml(userName || "there")},`,
      "Your advertisement has been successfully approved and is now live on GulfInCart.",
      "Advertisement Details",
      line("Advertisement", advertisement?.name || advertisement?.advertisementId),
      line("Advertisement ID", advertisement?.advertisementId),
      line("Duration", advertisement?.durationDays ? `${advertisement.durationDays} days` : ""),
      "Interested buyers can now discover your promotion across GulfInCart.",
    ],
  });

export const advertisementRejectionEmailTemplate = ({ userName, advertisement, reason }) =>
  buildReviewTemplate({
    subject: "Your GulfInCart advertisement needs changes",
    heroTitle: "Advertisement Status Updated",
    lead: "Your advertisement needs changes before it can go live.",
    greetingName: userName,
    intro: "Your advertisement was reviewed and could not be approved in its current form.",
    statusLabel: "Rejected",
    reason,
    ctaLabel: "Review Advertisement",
    ctaUrl: `${getFrontendUrl()}/profile/advertisements`,
    bodyLines: [
      "Review Update",
      `Hi ${escapeHtml(userName || "there")},`,
      "Your advertisement was reviewed and needs a few changes before approval.",
      "Advertisement Details",
      line("Advertisement", advertisement?.name || advertisement?.advertisementId),
      line("Advertisement ID", advertisement?.advertisementId),
      reason ? line("Reason", reason) : "",
      "Please update the advertisement details and submit it again for review.",
    ],
  });

export const vehicleApprovalEmailTemplate = ({ userName, listing }) =>
  buildReviewTemplate({
    subject: "Your GulfInCart listing is approved",
    heroTitle: "Listing Status Updated",
    lead: "Your listing is now live and visible to buyers across the Gulf.",
    greetingName: userName,
    intro: "Your listing has been approved and published on GulfInCart.",
    statusLabel: "Approved & Live",
    ctaLabel: "View My Listing",
    ctaUrl: `${getFrontendUrl()}/profile/my-listings`,
    bodyLines: [
      "Great News!",
      `Hi ${escapeHtml(userName || "there")},`,
      "Your listing has been successfully approved and is now live on GulfInCart.",
      "Listing Details",
      line("Listing", getListingTitle(listing)),
      line("Category", listing?.category?.name || listing?.category),
      line("Price", getPrice(listing)),
      line("Listing ID", listing?.listingId),
      "Status - Approved & Live",
      "Interested buyers can now discover your listing and contact you directly through call, WhatsApp, or email.",
    ],
  });

export const vehicleRejectionEmailTemplate = ({ userName, listing, reason, note }) =>
  buildReviewTemplate({
    subject: "Your GulfInCart listing needs changes",
    heroTitle: "Listing Status Updated",
    lead: "Your listing needs changes before it can go live.",
    greetingName: userName,
    intro: "Your listing was reviewed and could not be approved in its current form.",
    statusLabel: "Rejected",
    reason,
    note,
    ctaLabel: "Review My Listing",
    ctaUrl: `${getFrontendUrl()}/profile/my-listings`,
    bodyLines: [
      "Review Update",
      `Hi ${escapeHtml(userName || "there")},`,
      "Your listing was reviewed and needs a few changes before approval.",
      "Listing Details",
      line("Listing", getListingTitle(listing)),
      line("Listing ID", listing?.listingId),
      reason ? line("Reason", reason) : "",
      note ? line("Admin Note", note) : "",
      "Please update your listing and submit it again for review.",
    ],
  });

export const dealerApprovalEmailTemplate = ({ userName, dealer }) =>
  buildReviewTemplate({
    subject: "Your GulfInCart dealer profile is approved",
    heroTitle: "Welcome Dealer",
    lead: "Your Business Showcase has been approved",
    greetingName: userName,
    intro: "Your dealer profile has been verified and approved. You can now use dealer features on GulfInCart.",
    statusLabel: "Approved",
    ctaLabel: "View My Listing",
    ctaUrl: `${getFrontendUrl()}/profile`,
    bodyLines: [
      "Congratulations!",
      `Hi ${escapeHtml(dealer?.business?.name || userName || "there")},`,
      "Your Business Showcase application has been successfully verified.",
      "Your dealership is now visible to buyers across the Gulf.",
      "Business Details",
      line("Business Name", dealer?.business?.name),
      line("Subscription Plan", getDealerPlanName(dealer)),
      line(
        "Active Listings",
        getDealerListingLimit(dealer) ? `${getDealerListingLimit(dealer)} Listings` : "",
      ),
      "Verification Status - Approved",
      "You can now showcase your inventory, receive customer inquiries, and promote your dealership through GulfInCart.",
    ],
  });

export const dealerRejectionEmailTemplate = ({ userName, dealer, reason, note }) =>
  buildReviewTemplate({
    subject: "Your GulfInCart dealer verification was rejected",
    heroTitle: "Dealer Status Updated",
    lead: "Your Business Showcase needs changes before approval.",
    greetingName: userName,
    intro:
      "Your dealer verification was reviewed and could not be approved in its current form. You can update the requested details and resubmit without another payment.",
    statusLabel: "Rejected",
    reason,
    note,
    ctaLabel: "Review Application",
    ctaUrl: `${getFrontendUrl()}/become-a-dealer/setup`,
    bodyLines: [
      "Review Update",
      `Hi ${escapeHtml(dealer?.business?.name || userName || "there")},`,
      "Your Business Showcase application needs changes before it can be verified.",
      "Business Details",
      line("Business Name", dealer?.business?.name),
      line("Application ID", dealer?.appId),
      reason ? line("Reason", reason) : "",
      note ? line("Admin Note", note) : "",
      "Please update the requested details and resubmit your application.",
    ],
  });

export const dealerIncompleteEmailTemplate = ({ userName, dealer, reason, note }) =>
  buildReviewTemplate({
    subject: "Your GulfInCart dealer application needs more information",
    heroTitle: "Dealer Status Updated",
    lead: "Your Business Showcase needs more information.",
    greetingName: userName,
    intro:
      "Your dealer application has been reviewed and needs more information before approval. You can update the requested details and resubmit without another payment.",
    statusLabel: "Incomplete",
    reason,
    note,
    ctaLabel: "Review Application",
    ctaUrl: `${getFrontendUrl()}/become-a-dealer/setup`,
    bodyLines: [
      "More Information Required",
      `Hi ${escapeHtml(dealer?.business?.name || userName || "there")},`,
      "Your Business Showcase application needs more information before it can be verified.",
      "Business Details",
      line("Business Name", dealer?.business?.name),
      line("Application ID", dealer?.appId),
      reason ? line("Reason", reason) : "",
      note ? line("Admin Note", note) : "",
      "Please add the missing information and resubmit your application.",
    ],
  });
