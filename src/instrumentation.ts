export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.ENABLE_CRON === "0") return;

  const g = globalThis as typeof globalThis & { __frontierCronStarted?: boolean };
  if (g.__frontierCronStarted) return;
  g.__frontierCronStarted = true;

  try {
    const cron = await import("node-cron");
    const { getDb } = await import("@/db");
    const { getEffectiveSettings } = await import("@/lib/llm/config");
    const { runSync } = await import("@/lib/collectors/orchestrator");

    // Ensure SQLite schema exists on boot
    getDb();
    const settings = getEffectiveSettings();
    const expr = cron.validate(settings.syncCron)
      ? settings.syncCron
      : "30 7 * * *";
    const timezone = process.env.TZ || "Asia/Shanghai";

    cron.schedule(
      expr,
      () => {
        console.log(`[cron] Triggering daily sync (${expr} ${timezone})`);
        runSync("all").catch((err) => {
          console.error("[cron] Daily sync failed:", err);
        });
      },
      { timezone }
    );
    console.log(`[cron] Scheduled daily sync: "${expr}" (${timezone})`);
  } catch (err) {
    console.error("[cron] Failed to initialize scheduler:", err);
  }
}
