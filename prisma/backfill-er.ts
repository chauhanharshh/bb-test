import "dotenv/config";
import { backfillERData } from "../src/lib/migrate-er-data.js";
import prisma from "../src/lib/prisma.js";

async function main() {
  console.log("🚀 Starting Safe Idempotent ER Data Backfill...");
  const result = await backfillERData();
  if (!result.success) {
    console.error("❌ Backfill finished with warnings/errors.");
    process.exitCode = 1;
  } else {
    console.log("✅ Backfill complete:", result.stats);
  }
  await prisma.$disconnect();
}

main();
