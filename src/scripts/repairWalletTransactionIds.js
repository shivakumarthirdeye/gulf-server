import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../config/database.js";
import { repairWalletTransactionIdsService } from "../modules/wallet/wallet.service.js";

dotenv.config();

const run = async () => {
  await connectDB();

  const result = await repairWalletTransactionIdsService();

  console.log(
    JSON.stringify(
      {
        message: "Wallet transaction IDs repaired",
        repairedCount: result.repairedCount,
        currentMaxSequence: result.currentMaxSequence,
      },
      null,
      2,
    ),
  );
};

run()
  .catch((error) => {
    console.error("Wallet transaction ID repair failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
