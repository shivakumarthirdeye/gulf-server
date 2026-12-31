import {
  expireAdvertisementsJob,
  sendAdvertisementExpiryRemindersJob,
} from "./advertisementExpiryNotification.job.js";
import {
  expireBusinessSubscriptionsJob,
  rolloverBusinessSubscriptionCyclesJob,
  sendBusinessSubscriptionExpiryRemindersJob,
} from "./businessSubscriptionExpiryNotification.job.js";
import {
  expireListingsJob,
  sendListingExpiryRemindersJob,
} from "./listingExpiryNotification.job.js";
import { expirePaymentIntentsJob } from "../../payment/paymentExpiry.job.js";
import { runJobSafely } from "./notificationJob.utils.js";

const NOTIFICATION_CRON_INTERVAL_MS = 3 * 60 * 1000;
let notificationCronTimer = null;
let isNotificationCronRunning = false;

const notificationJobs = [
  ["listing-expiry-reminders", sendListingExpiryRemindersJob],
  ["expire-listings", expireListingsJob],
  ["expire-payment-intents", expirePaymentIntentsJob],
  ["advertisement-expiry-reminders", sendAdvertisementExpiryRemindersJob],
  ["expire-advertisements", expireAdvertisementsJob],
  [
    "business-subscription-expiry-reminders",
    sendBusinessSubscriptionExpiryRemindersJob,
  ],
  ["rollover-business-subscription-cycles", rolloverBusinessSubscriptionCyclesJob],
  ["expire-business-subscriptions", expireBusinessSubscriptionsJob],
];

export const runNotificationCronJobs = async () => {
  const results = [];

  for (const [jobName, job] of notificationJobs) {
    results.push(await runJobSafely(jobName, job));
  }

  return results;
};

export const startNotificationCronScheduler = () => {
  if (notificationCronTimer) {
    return notificationCronTimer;
  }

  const run = async () => {
    if (isNotificationCronRunning) {
      console.warn("[notification-cron] Previous run still in progress; skipping this tick");
      return;
    }

    isNotificationCronRunning = true;

    try {
      const results = await runNotificationCronJobs();
      const completedWork = results.filter(({ success, result }) =>
        success && Object.entries(result).some(([key, count]) =>
          key !== "scanned" && key !== "skipped" && count > 0
        )
      );
      if (completedWork.length > 0) {
        console.log("[notification-cron]", JSON.stringify(completedWork));
      }
    } catch (error) {
      console.error("[notification-cron]", error);
    } finally {
      isNotificationCronRunning = false;
    }
  };

  run();
  notificationCronTimer = setInterval(run, NOTIFICATION_CRON_INTERVAL_MS);
  return notificationCronTimer;
};
