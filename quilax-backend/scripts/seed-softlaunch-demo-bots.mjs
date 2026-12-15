#!/usr/bin/env node
/**
 * Seed soft-launch demo bots for App Review (~150).
 *
 * Usage:
 *   DATABASE_URL='postgresql://…' node scripts/seed-softlaunch-demo-bots.mjs
 *   COUNT=150 node scripts/seed-softlaunch-demo-bots.mjs
 */
import 'dotenv/config';
import prisma from '../src/lib/prisma.js';
import { seedSoftlaunchDemoBots } from '../src/services/softlaunchDemoBotsService.js';
import { DEFAULT_DEMO_SOFTBOT_COUNT } from '../src/utils/demoSoftbots.js';

const count = Number(process.env.COUNT || DEFAULT_DEMO_SOFTBOT_COUNT);

try {
  const result = await seedSoftlaunchDemoBots({ count });
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect().catch(() => {});
}
