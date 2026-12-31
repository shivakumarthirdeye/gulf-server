import { sendEmail } from "./email.service.js";
import {
  advertisementApprovalEmailTemplate,
  advertisementRejectionEmailTemplate,
  dealerApprovalEmailTemplate,
  dealerIncompleteEmailTemplate,
  dealerRejectionEmailTemplate,
  vehicleApprovalEmailTemplate,
  vehicleRejectionEmailTemplate,
} from "../templates/email/reviewStatus.templates.js";

const getUserName = (user) => user?.fullName || user?.name || "there";

const safeSendReviewEmail = async ({ to, template, context }) => {
  if (!to) {
    return;
  }

  try {
    await sendEmail({
      to,
      ...template,
    });
  } catch (error) {
    console.error(
      `[reviewNotification.email.js: ${context}]`,
      error.message || error,
    );
  }
};

export const sendAdvertisementApprovalEmail = async ({ user, advertisement }) => {
  await safeSendReviewEmail({
    to: user?.email,
    context: "advertisement approval",
    template: advertisementApprovalEmailTemplate({
      userName: getUserName(user),
      advertisement,
    }),
  });
};

export const sendAdvertisementRejectionEmail = async ({
  user,
  advertisement,
  reason,
}) => {
  await safeSendReviewEmail({
    to: user?.email,
    context: "advertisement rejection",
    template: advertisementRejectionEmailTemplate({
      userName: getUserName(user),
      advertisement,
      reason,
    }),
  });
};

export const sendVehicleApprovalEmail = async ({ user, listing }) => {
  await safeSendReviewEmail({
    to: user?.email,
    context: "vehicle listing approval",
    template: vehicleApprovalEmailTemplate({
      userName: getUserName(user),
      listing,
    }),
  });
};

export const sendVehicleRejectionEmail = async ({
  user,
  listing,
  reason,
  note,
}) => {
  await safeSendReviewEmail({
    to: user?.email,
    context: "vehicle listing rejection",
    template: vehicleRejectionEmailTemplate({
      userName: getUserName(user),
      listing,
      reason,
      note,
    }),
  });
};

export const sendDealerApprovalEmail = async ({ user, dealer }) => {
  await safeSendReviewEmail({
    to: user?.email || dealer?.business?.email,
    context: "dealer approval",
    template: dealerApprovalEmailTemplate({
      userName: getUserName(user),
      dealer,
    }),
  });
};

export const sendDealerRejectionEmail = async ({
  user,
  dealer,
  reason,
  note,
}) => {
  await safeSendReviewEmail({
    to: user?.email || dealer?.business?.email,
    context: "dealer rejection",
    template: dealerRejectionEmailTemplate({
      userName: getUserName(user),
      dealer,
      reason,
      note,
    }),
  });
};

export const sendDealerIncompleteEmail = async ({
  user,
  dealer,
  reason,
  note,
}) => {
  await safeSendReviewEmail({
    to: user?.email || dealer?.business?.email,
    context: "dealer incomplete",
    template: dealerIncompleteEmailTemplate({
      userName: getUserName(user),
      dealer,
      reason,
      note,
    }),
  });
};
