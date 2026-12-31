export const escapeHtml = (value) => {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
};

const getFrontendUrl = () => {
  return (process.env.FRONTEND_URL || "https://gulfincart.com").replace(/\/$/, "");
};

const getHeroBackgroundUrl = () => {
  return process.env.EMAIL_HERO_IMAGE_URL || `${getFrontendUrl()}/images/footer.png`;
};

const renderBodyLines = (lines = []) =>
  lines
    .filter((line) => line !== undefined && line !== null && line !== "")
    .map((line) => `<p style="margin:0 0 12px">${line}</p>`)
    .join("");

export const createFigmaEmailTemplate = ({
  heroTitle,
  lead,
  bodyLines = [],
  ctaLabel = "",
  ctaUrl = "",
}) => {
  const safeHeroTitle = escapeHtml(heroTitle);
  const safeLead = escapeHtml(lead);
  const safeCtaLabel = escapeHtml(ctaLabel);
  const safeCtaUrl = escapeHtml(ctaUrl || getFrontendUrl());
  const heroBackgroundUrl = escapeHtml(getHeroBackgroundUrl());
  const ctaBlock =
    safeCtaLabel && safeCtaUrl
      ? `
        <tr>
          <td align="center" style="padding:84px 24px 0">
            <a href="${safeCtaUrl}" style="background:#2855df;border-radius:10px;box-shadow:0 8px 14px rgba(40,85,223,.22);color:#ffffff;display:inline-block;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:700;line-height:44px;text-align:center;text-decoration:none;width:324px;max-width:100%">
              ${safeCtaLabel}
            </a>
          </td>
        </tr>
      `
      : "";

  return `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0;padding:0;background:#ffffff;border-collapse:collapse">
      <tr>
        <td align="center" background="${heroBackgroundUrl}" style="background-color:#2b261f;background-image:linear-gradient(90deg,rgba(8,9,10,.92),rgba(68,62,52,.74),rgba(151,119,75,.62)),url('${heroBackgroundUrl}');background-position:center;background-size:cover;padding:0">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse">
            <tr>
              <td align="center" style="padding:92px 24px 86px">
                <h1 style="color:#ffffff !important;font-family:Arial,Helvetica,sans-serif;font-size:44px;font-weight:800;letter-spacing:0;line-height:1.15;margin:0;text-align:center">
                  ${safeHeroTitle}
                </h1>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td align="center" style="background:#ffffff;padding:74px 20px 96px">
          <table role="presentation" width="746" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;max-width:746px;width:100%">
            <tr>
              <td align="center" style="padding:0 0 72px">
                <img src="https://gulfincart.s3.ap-south-1.amazonaws.com/ui/logo-for-navbar.png" alt="GulfInCart" width="200" style="border:0;display:block;height:auto;max-width:100%;width:200px" />
              </td>
            </tr>
            ${
              safeLead
                ? `
            <tr>
              <td align="center" style="padding:0 0 54px">
                <h2 style="color:#000000;font-family:Arial,Helvetica,sans-serif;font-size:24px;font-weight:800;letter-spacing:0;line-height:1.35;margin:0;text-align:center">
                  ${safeLead}
                </h2>
              </td>
            </tr>
          `
                : ""
            }
            <tr>
              <td align="left" style="color:#000000;font-family:Arial,Helvetica,sans-serif;font-size:21px;font-weight:400;letter-spacing:0;line-height:1.9;padding:0 0 0">
                ${renderBodyLines(bodyLines)}
              </td>
            </tr>
            ${ctaBlock}
          </table>
        </td>
      </tr>
    </table>
  `;
};

export const createBaseEmailTemplate = ({ title, body }) => {
  return createFigmaEmailTemplate({
    heroTitle: title,
    lead: "",
    bodyLines: [body],
  });
};
