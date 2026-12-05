import { advanceExpiredQuizRuns } from "../services/quizEngine.js";

let schedulerInterval = null;
let tickInFlight = false;

export function startQuizScheduler() {
  if (schedulerInterval) {
    console.log("⚠️ Quiz scheduler already running");
    return;
  }

  console.log("🔄 Starting quiz scheduler...");

  // Every second for live phases; skip overlapping ticks under load.
  schedulerInterval = setInterval(async () => {
    if (tickInFlight) return;
    tickInFlight = true;
    try {
      await advanceExpiredQuizRuns();
    } catch (err) {
      console.error("❌ Scheduler error:", err);
    } finally {
      tickInFlight = false;
    }
  }, 1000);

  console.log("✅ Quiz scheduler started (runs every 1 second)");
}

export function stopQuizScheduler() {
  if (schedulerInterval) {
    clearInterval(schedulerInterval);
    schedulerInterval = null;
    console.log("⏹️ Quiz scheduler stopped");
  }
}
