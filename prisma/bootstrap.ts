// Runs on every production start (after `prisma migrate deploy`):
//  1. creates/updates the admin user from ADMIN_EMAIL / ADMIN_PASSWORD (if set),
//  2. removes the retired "Demo Diner" store if it is still there,
//  3. adds Big Demo Diner when there are no menus at all (first start). It is never wiped once created.
//  4. fills in any missing order-screen setup (layout, pins, prefixes, Pizza / Sandwich Mods categories).
import "dotenv/config";
import { createPrismaClient } from "../lib/db";
import { seedAdminFromEnv } from "./admin";
import { seedBigDemo, upgradeBigDemoPos } from "./big-demo-data";

const RETIRED_STORE_IDS = ["demo-diner"];

const prisma = createPrismaClient();

async function main() {
  await seedAdminFromEnv(prisma);

  const removed = await prisma.store.deleteMany({ where: { id: { in: RETIRED_STORE_IDS } } });
  if (removed.count) console.log(`[bootstrap] removed retired store(s): ${RETIRED_STORE_IDS.join(", ")}`);

  // Only on an empty database: once there are menus, a deleted Big Demo Diner stays deleted.
  if ((await prisma.store.count()) === 0) {
    await seedBigDemo(prisma);
    console.log("[bootstrap] added Big Demo Diner.");
  }
  // Order-screen setup for stores seeded before it existed (fills gaps only; never overwrites edits).
  await upgradeBigDemoPos(prisma);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
