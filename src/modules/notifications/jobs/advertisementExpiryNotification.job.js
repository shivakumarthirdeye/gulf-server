import Advertisement from "../../advertisement/advertisement.model.js";
import { sendNotificationToUser } from "../notification.service.js";
import {
  getDayWindowFromNow,
  hasNotificationForEntity,
} from "./notificationJob.utils.js";

export const sendAdvertisementExpiryRemindersJob = async () => {
  const { start, end } = getDayWindowFromNow(3);
  const advertisements = await Advertisement.find({
    createdByUser: { $ne: null },
    status: "ACTIVE",
    isDeleted: { $ne: true },
    endsAt: { $gte: start, $lte: end },
  }).select("createdByUser advertisementId name endsAt");

  let sent = 0;
  let skipped = 0;

  for (const advertisement of advertisements) {
    const alreadySent = await hasNotificationForEntity({
      type: "ADVERTISEMENT_EXPIRING_SOON",
      entityKey: "advertisementId",
      entityId: advertisement._id,
    });

    if (alreadySent) {
      skipped += 1;
      continue;
    }

    await sendNotificationToUser({
      userId: advertisement.createdByUser,
      type: "ADVERTISEMENT_EXPIRING_SOON",
      title: "Advertisement expires in 3 days",
      body: `${
        advertisement.name || "Your advertisement"
      } expires soon. Renew it to keep your campaign active.`,
      link: `/profile/advertisements/${advertisement._id}`,
      data: {
        advertisementId: advertisement._id,
        publicAdvertisementId: advertisement.advertisementId,
        endsAt: advertisement.endsAt,
      },
    });

    sent += 1;
  }

  return { scanned: advertisements.length, sent, skipped };
};

export const expireAdvertisementsJob = async () => {
  const now = new Date();
  const advertisements = await Advertisement.find({
    createdByUser: { $ne: null },
    status: "ACTIVE",
    isDeleted: { $ne: true },
    endsAt: { $ne: null, $lte: now },
  }).select("createdByUser advertisementId name endsAt");

  let expired = 0;
  let notified = 0;

  for (const advertisement of advertisements) {
    advertisement.status = "EXPIRED";
    await advertisement.save();
    expired += 1;

    const alreadySent = await hasNotificationForEntity({
      type: "ADVERTISEMENT_EXPIRED",
      entityKey: "advertisementId",
      entityId: advertisement._id,
    });

    if (alreadySent) {
      continue;
    }

    await sendNotificationToUser({
      userId: advertisement.createdByUser,
      type: "ADVERTISEMENT_EXPIRED",
      title: "Advertisement expired",
      body: `${
        advertisement.name || "Your advertisement"
      } has expired and is no longer active.`,
      link: `/profile/advertisements/${advertisement._id}`,
      data: {
        advertisementId: advertisement._id,
        publicAdvertisementId: advertisement.advertisementId,
        endsAt: advertisement.endsAt,
      },
    });

    notified += 1;
  }

  return { scanned: advertisements.length, expired, notified };
};
