import mongoose from "mongoose";

import connectDB from "../config/database.js";
import SiteVisitor from "../modules/homeStats/siteVisitor.model.js";

const country = "BH";
const unassigned = {
  $or: [{ countryIsos: { $exists: false } }, { countryIsos: { $size: 0 } }],
};

const countVisitors = async (session = null) => ({
  total: await SiteVisitor.countDocuments({}).session(session),
  bahrain: await SiteVisitor.countDocuments({ countryIsos: country }).session(session),
  unassigned: await SiteVisitor.countDocuments(unassigned).session(session),
});

async function run() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== "--apply")) {
    throw new Error("Usage: node src/scripts/backfillVisitorCountry.js [--apply]");
  }

  mongoose.set("autoIndex", false);
  mongoose.set("autoCreate", false);
  await connectDB();

  if (args.length === 0) {
    console.log(JSON.stringify({ mode: "dry-run", ...(await countVisitors()) }));
    return;
  }

  const result = await mongoose.connection.transaction(async (session) => {
    const before = await countVisitors(session);
    const { modifiedCount } = await SiteVisitor.updateMany(
      unassigned,
      { $addToSet: { countryIsos: country } },
      { session },
    );
    const after = await countVisitors(session);

    if (modifiedCount !== before.unassigned || after.unassigned !== 0 ||
        after.total !== before.total || after.bahrain !== before.bahrain + modifiedCount) {
      throw new Error("Verification mismatch. The transaction was aborted.");
    }
    return { mode: "apply", before, after, modifiedCount };
  }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });

  console.log(JSON.stringify(result));
}

try {
  await run();
} catch (error) {
  // Connection errors may include credential-bearing connection details.
  console.error(`Visitor country backfill failed (${error.name}${error.code ? `, code ${error.code}` : ""}).`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
