import type { LocalDb } from "./local-db";
import { SyncNetworkError, syncOnce, type RemoteStore } from "./sync-engine";

export type SyncStatus = "idle" | "syncing" | "offline" | "error";

export interface SyncState {
  status: SyncStatus;
  lastSyncedAt: string | null;
  error: string | null;
}

const PERIODIC_MS = 30_000;
const DEBOUNCE_MS = 700;

/**
 * Runs the sync engine in the browser: shortly after every local change, when
 * the connection comes back, when the app returns to the foreground, and on a
 * slow timer. Only one sync runs at a time.
 */
class SyncManager {
  private db: LocalDb | null = null;
  private remote: RemoteStore | null = null;
  /** Resolves true when it's safe to sync, or a reason to wait. */
  private canSync: () => Promise<true | string> = async () => true;
  private state: SyncState = { status: "idle", lastSyncedAt: null, error: null };
  private listeners = new Set<() => void>();
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private failures = 0;

  private onOnline = () => this.request(0);
  private onOffline = () => this.set({ status: "offline" });
  private onVisible = () => {
    if (document.visibilityState === "visible") this.request(0);
    // Leaving the app: flush right away so a change isn't stranded on this device.
    else void this.syncNow();
  };

  start(db: LocalDb, remote: RemoteStore, canSync?: () => Promise<true | string>) {
    this.stop();
    this.db = db;
    this.remote = remote;
    if (canSync) this.canSync = canSync;
    window.addEventListener("online", this.onOnline);
    window.addEventListener("offline", this.onOffline);
    document.addEventListener("visibilitychange", this.onVisible);
    this.interval = setInterval(() => this.request(0), PERIODIC_MS);
    this.request(0);
  }

  stop() {
    window.removeEventListener("online", this.onOnline);
    window.removeEventListener("offline", this.onOffline);
    document.removeEventListener("visibilitychange", this.onVisible);
    if (this.interval) clearInterval(this.interval);
    if (this.debounce) clearTimeout(this.debounce);
    this.interval = this.debounce = null;
    this.db = this.remote = null;
  }

  /** Schedule a sync soon (coalesces bursts of edits, e.g. typing). */
  request(delay = DEBOUNCE_MS) {
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.syncNow(), delay);
  }

  async syncNow(): Promise<void> {
    if (!this.db || !this.remote) return;
    if (this.running) {
      this.again = true;
      return this.running;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      this.set({ status: "offline" });
      return;
    }
    const db = this.db;
    const remote = this.remote;
    this.running = (async () => {
      do {
        this.again = false;
        this.set({ status: "syncing" });
        try {
          const ready = await this.canSync();
          if (ready !== true) {
            this.failures++;
            this.set({ status: "error", error: ready });
            this.request(Math.min(2000 * 2 ** (this.failures - 1), PERIODIC_MS));
            break;
          }
          await syncOnce(db, remote);
          this.failures = 0;
          this.set({ status: "idle", lastSyncedAt: new Date().toISOString(), error: null });
        } catch (e) {
          this.failures++;
          const offline = typeof navigator !== "undefined" && !navigator.onLine;
          this.set({
            status: offline ? "offline" : "error",
            error: friendlyError(e),
          });
          if (!(e instanceof SyncNetworkError)) console.error("[sync]", e);
          // Back off: 2s, 4s, 8s … capped at the periodic interval.
          this.request(Math.min(2000 * 2 ** (this.failures - 1), PERIODIC_MS));
          break;
        }
      } while (this.again);
    })();
    try {
      await this.running;
    } finally {
      this.running = null;
    }
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.state;

  private set(partial: Partial<SyncState>) {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((fn) => fn());
  }
}

export const syncManager = new SyncManager();

function friendlyError(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return "can't reach the server";
  }
  if (/jwt|token/i.test(message)) return "your session needs refreshing — it will retry";
  return message;
}
