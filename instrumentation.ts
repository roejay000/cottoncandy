// Next.js instrumentation hook — runs once when the server starts.
// Auto-resumes the bot if it was running before the instance recycled,
// and syncs trade history from Supabase (if configured) so the bot
// picks up where it left off even after a full instance recycle.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { ensureRunning } = await import("./lib/bot");
    const { getState, syncFromSupabase, isCloudPersistenceConfigured } = await import("./lib/store");
    const s = getState();
    // Sync from Supabase first (if configured) — restores trade history
    if (isCloudPersistenceConfigured()) {
      console.log("[instrumentation] Supabase configured, syncing trade history...");
      try {
        const result = await syncFromSupabase();
        if (result.merged) {
          console.log(`[instrumentation] restored ${result.loaded} trades from Supabase`);
        } else {
          console.log("[instrumentation] no trades in Supabase yet");
        }
      } catch (e: any) {
        console.error("[instrumentation] Supabase sync failed:", e.message);
      }
    } else {
      console.log("[instrumentation] Supabase not configured, using local JSON only");
    }
    // Then auto-resume the bot if it was running
    if (s.bot.running) {
      console.log("[instrumentation] bot was running, auto-resuming...");
      ensureRunning();
    } else {
      console.log("[instrumentation] bot was not running, leaving stopped");
    }
  }
}
