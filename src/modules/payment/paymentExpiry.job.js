import { expireStalePaymentIntentsService } from "./payment.service.js";

const PAYMENT_EXPIRY_JOB_INTERVAL_MS = 5 * 60 * 1000;

export const expirePaymentIntentsJob = async () => {
  // Reuse the existing cron runner style so stale payment sessions are cleaned
  // without adding a new queue/scheduler dependency.
  return expireStalePaymentIntentsService();
};

export const startPaymentIntentExpiryScheduler = () => {
  // A lightweight interval is enough here because no queue/cron package exists
  // in the API process, and expired holds must be released without waiting for
  // manual maintenance scripts.
  const run = () => {
    expirePaymentIntentsJob().catch((error) => {
      console.error("[payment-expiry-job]", error);
    });
  };

  run();
  return setInterval(run, PAYMENT_EXPIRY_JOB_INTERVAL_MS);
};
