/**
 * Automatic calendar sync.
 *
 * A free web service sleeps when idle and starts a fresh process on the next
 * request, so the first pass runs at startup — every wake refreshes the stays —
 * and a timer keeps long sessions current. The work is idempotent: an unchanged
 * feed answers 304 and creates nothing.
 */
import { syncAllPortfolios } from './ics/sync.ts';

const INTERVAL_MS = Math.max(5, Number(process.env.CALENDAR_SYNC_MINUTES ?? 30)) * 60_000;

let inFlight = false;
let timer: ReturnType<typeof setInterval> | null = null;

export interface CalendarSyncResult {
  triggered: boolean;
  portfolios: number;
  feeds: number;
  failed: number;
  durationMs: number;
  error: string | null;
}

export async function runCalendarSync(
  log: (message: string) => void = (message) => console.log(message)
): Promise<CalendarSyncResult> {
  if (inFlight) {
    return {
      triggered: false,
      portfolios: 0,
      feeds: 0,
      failed: 0,
      durationMs: 0,
      error: 'a sync is already running',
    };
  }
  inFlight = true;
  const started = Date.now();
  try {
    const { portfolios, outcomes } = await syncAllPortfolios();
    const failed = outcomes.filter((outcome) => outcome.status === 'failed').length;
    const result: CalendarSyncResult = {
      triggered: true,
      portfolios,
      feeds: outcomes.length,
      failed,
      durationMs: Date.now() - started,
      error: null,
    };
    log(
      `calendar sync: ${portfolios} portfolio(s), ${outcomes.length} feed(s), ` +
        `${failed} failed in ${result.durationMs}ms`
    );
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`calendar sync failed: ${message}`);
    return {
      triggered: true,
      portfolios: 0,
      feeds: 0,
      failed: 0,
      durationMs: Date.now() - started,
      error: message,
    };
  } finally {
    inFlight = false;
  }
}

export function startCalendarSync(
  log: (message: string) => void = (message) => console.log(message)
): () => void {
  void runCalendarSync(log);
  timer = setInterval(() => void runCalendarSync(log), INTERVAL_MS);
  timer.unref?.();
  return () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
}
