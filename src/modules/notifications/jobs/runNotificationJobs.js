import dotenv from "dotenv";
dotenv.config();

import connectDB from "../../../config/database.js";
import { runNotificationCronJobs } from "./notificationCron.runner.js";

const run = async () => {
  await connectDB();
  const results = await runNotificationCronJobs();

  console.log(JSON.stringify(results, null, 2));
  process.exit(0);
};

run().catch((error) => {
  console.error("[notification-jobs:run]", error);
  process.exit(1);
});
