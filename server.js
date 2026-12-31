
import "dotenv/config";

import app from "./src/app.js";
import connectDB from "./src/config/database.js";
import Lead from "./src/modules/leads/lead.model.js";
import { startNotificationCronScheduler } from "./src/modules/notifications/jobs/notificationCron.runner.js";
import { startPaymentIntentExpiryScheduler } from "./src/modules/payment/paymentExpiry.job.js";
import { startFeedImportScheduler } from "./src/modules/feedImport/feedImport.scheduler.js";
import { validateTapConfiguration } from "./src/modules/payment/providers/tap.provider.js";
import { validateProductionEnvironment } from "./src/config/production.js";

const PORT = process.env.PORT || 8080;
const PAYMENT_GATEWAY_BYPASS_ENABLED = ["true", "1", "yes", "on"].includes(
  String(process.env.PAYMENT_GATEWAY_BYPASS || "").trim().toLowerCase(),
);

const startServer = async () => {
  validateProductionEnvironment();
  if (!PAYMENT_GATEWAY_BYPASS_ENABLED) {
    validateTapConfiguration();
  }

  await connectDB();
  await Lead.syncIndexes();

  app.listen(PORT, () => {
    console.log(`Gulf server running on ${PORT}`);
    startPaymentIntentExpiryScheduler();
    startNotificationCronScheduler();
    startFeedImportScheduler();
  });
};

startServer().catch((error) => {
  console.error("Server startup failed", error);
  process.exit(1);
});
