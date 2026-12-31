import {
  createFigmaEmailTemplate,
  escapeHtml,
} from "./baseEmailTemplate.js";

export const createAdvertisementRejectionEmail = ({
  fullName,
  advertisementId,
  advertisementName,
  reason,
  remark,
}) => {
  const safeName = escapeHtml(fullName || "there");
  const safeAdId = escapeHtml(advertisementId || "your advertisement");
  const safeAdName = escapeHtml(advertisementName || "Advertisement");
  const safeReason = escapeHtml(reason);
  const safeRemark = escapeHtml(remark);

  return {
    subject: `GulfInCart advertisement rejected - ${advertisementId || safeAdName}`,
    text:
      `Hi ${fullName || "there"}, your GulfInCart advertisement ${advertisementId || advertisementName} was rejected.\n\n` +
      `Reason: ${reason}\n\nRemark: ${remark}\n\n` +
      "Please update the advertisement details and submit again.",
    html: createFigmaEmailTemplate({
      heroTitle: "Advertisement Status Updated",
      lead: "Your advertisement needs changes before it can go live.",
      bodyLines: [
        "Review Update",
        `Hi ${safeName},`,
        "Your GulfInCart advertisement review has been completed, but it could not be approved yet.",
        "Advertisement Details",
        `Advertisement - ${safeAdName}`,
        `Advertisement ID - ${safeAdId}`,
        `Reason - ${safeReason}`,
        `Admin Remark - ${safeRemark}`,
        "Please update the advertisement details and submit it again for review.",
      ],
      ctaLabel: "Review Advertisement",
      ctaUrl: `${(process.env.FRONTEND_URL || "https://gulfincart.com").replace(/\/$/, "")}/profile/advertisements`,
    }),
  };
};
