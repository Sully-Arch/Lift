"use client";

import { setPref, usePref, type PrefName } from "@/lib/prefs";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { ChevronLeft, Download, LogOut, RefreshCw } from "lucide-react";
import { useApp, useData, useSyncState } from "@/components/Providers";
import { Button, Card, ConfirmSheet, IconButton, PageHeader, Spinner, cx } from "@/components/ui";
import { getTheme, setTheme, type ThemeChoice } from "@/lib/theme";
import { APP_VERSION } from "@/lib/version";
import { buildCsvExport, buildJsonExport, saveFile } from "@/lib/export";
import { syncManager } from "@/lib/sync-manager";
import type { RejectedRow } from "@/lib/sync-engine";
import { todayKey } from "@/lib/dates";

export default function SettingsPage() {
  const { signOut, sessionActive } = useApp();
  const { db, user } = useData();
  const router = useRouter();
  const sync = useSyncState();
  const pending = useLiveQuery(() => db.outbox.count(), [db]) ?? 0;
  const rejected = useLiveQuery(() => db.getMeta<RejectedRow[]>("rejected"), [db]);
  const [exporting, setExporting] = useState<"json" | "csv" | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  async function exportData(kind: "json" | "csv") {
    setExporting(kind);
    try {
      // Pick up the latest changes from other devices, but don't keep the user waiting.
      await Promise.race([syncManager.syncNow(), new Promise((r) => setTimeout(r, 2500))]);
      const stamp = todayKey();
      if (kind === "json") {
        const data = await buildJsonExport(db);
        await saveFile(`lift-export-${stamp}.json`, JSON.stringify(data, null, 2), "application/json");
      } else {
        await saveFile(`lift-sets-${stamp}.csv`, await buildCsvExport(db), "text/csv;charset=utf-8");
      }
    } finally {
      setExporting(null);
    }
  }

  async function doSignOut() {
    await signOut();
    // Full reload so no in-memory state from this account survives.
    window.location.replace("/login");
  }

  const statusLine =
    sync.status === "offline"
      ? "Offline — changes are saved on this device and will upload when you're back online."
      : sync.status === "syncing"
        ? "Syncing…"
        : sync.status === "error"
          ? `Couldn't sync: ${sync.error ?? "unknown error"}. Retrying automatically.`
          : pending > 0
            ? "Waiting to upload…"
            : sync.lastSyncedAt
              ? `Up to date · ${new Date(sync.lastSyncedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
              : "Up to date";

  return (
    <>
      <PageHeader
        title="Settings"
        left={
          <IconButton label="Back" className="-ml-2 text-fg" onClick={() => router.back()}>
            <ChevronLeft size={24} />
          </IconButton>
        }
      />
      <main className="mx-auto max-w-xl space-y-6 px-4 pt-2">
        <Section title="Appearance">
          <ThemePicker />
        </Section>

        <Section title="Workout">
          <Card>
            <PrefSwitch
              name="hideOthersWhenDone"
              title="Hide other workouts when done"
              body="After you finish today's workout, the Workout tab only shows that you're done."
            />
          </Card>
        </Section>

        <Section title="Account">
          <Card className="divide-y divide-line">
            <div className="px-4 py-3.5">
              <p className="text-[13px] text-muted">Logged in as</p>
              <p className="truncate font-medium">{user.email ?? "—"}</p>
              <p className="mt-0.5 text-[12px] text-faint">You stay logged in on this device until you log out.</p>
            </div>
            {!sessionActive && (
              <div className="flex items-center gap-3 px-4 py-3.5">
                <p className="min-w-0 flex-1 text-[13px] text-muted">
                  Your session expired. Your data is safe here; sign in again to resume syncing.
                </p>
                <Button size="sm" onClick={() => router.push("/login")}>
                  Sign in
                </Button>
              </div>
            )}
          </Card>
        </Section>

        <Section title="Sync">
          <Card className="divide-y divide-line">
            <div className="flex items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {pending === 0 ? "All changes saved to the cloud" : `${pending} ${pending === 1 ? "change" : "changes"} pending`}
                </p>
                <p className="text-[13px] text-muted">{statusLine}</p>
              </div>
              <Button variant="secondary" size="sm" disabled={sync.status === "syncing"} onClick={() => syncManager.syncNow()}>
                <RefreshCw size={14} className={sync.status === "syncing" ? "animate-spin" : undefined} />
                Sync
              </Button>
            </div>
            {rejected && rejected.length > 0 && (
              <div className="px-4 py-3 text-[13px] text-muted">
                {rejected.length} {rejected.length === 1 ? "change was" : "changes were"} refused by the server and kept
                on this device only. Latest: {rejected[rejected.length - 1].message}
              </div>
            )}
          </Card>
        </Section>

        <Section title="Export">
          <Card className="divide-y divide-line">
            <ExportRow
              title="JSON"
              body="Complete backup: exercises, workouts and every set."
              busy={exporting === "json"}
              onClick={() => exportData("json")}
            />
            <ExportRow
              title="CSV"
              body="One row per set, for spreadsheets."
              busy={exporting === "csv"}
              onClick={() => exportData("csv")}
            />
          </Card>
        </Section>

        <Button variant="danger" size="lg" className="w-full" onClick={() => setConfirmSignOut(true)}>
          <LogOut size={18} />
          Log out
        </Button>
        <p className="pb-2 text-center text-[12px] text-faint">Lift {APP_VERSION}</p>
      </main>

      <ConfirmSheet
        open={confirmSignOut}
        onClose={() => setConfirmSignOut(false)}
        title="Log out?"
        body={
          pending > 0
            ? `${pending} ${pending === 1 ? "change hasn't" : "changes haven't"} reached the cloud yet and will be lost if you log out now. Connect to the internet and sync first.`
            : "Your data stays safe in the cloud. This device's copy will be cleared."
        }
        confirmLabel={pending > 0 ? "Log out anyway" : "Log out"}
        onConfirm={doSignOut}
      />
    </>
  );
}

function PrefSwitch({ name, title, body }: { name: PrefName; title: string; body: string }) {
  const on = usePref(name);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => setPref(name, !on)}
      className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
    >
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        <p className="text-[13px] text-muted">{body}</p>
      </div>
      <span
        aria-hidden
        className={cx(
          "relative h-[30px] w-[50px] shrink-0 rounded-full transition-colors",
          on ? "bg-accent" : "bg-surface-2",
        )}
      >
        <span
          className={cx(
            "absolute top-[3px] left-[3px] size-6 rounded-full shadow transition-transform",
            on ? "translate-x-5 bg-accent-fg" : "bg-faint",
          )}
        />
      </span>
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[13px] font-semibold tracking-wide text-faint uppercase">{title}</h2>
      {children}
    </section>
  );
}

function ExportRow({ title, body, busy, onClick }: { title: string; body: string; busy: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={busy} className="flex w-full items-center gap-3 px-4 py-3.5 text-left active:bg-surface-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        <p className="text-[13px] text-muted">{body}</p>
      </div>
      {busy ? <Spinner className="text-muted" /> : <Download size={18} className="text-muted" />}
    </button>
  );
}

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function ThemePicker() {
  const [choice, setChoice] = useState<ThemeChoice>("system");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved choice after mount
    setChoice(getTheme());
  }, []);
  return (
    <div className="grid grid-cols-3 rounded-xl bg-surface p-1 text-sm font-medium" role="radiogroup" aria-label="Appearance">
      {THEMES.map((t) => (
        <button
          key={t.value}
          type="button"
          role="radio"
          aria-checked={choice === t.value}
          onClick={() => {
            setTheme(t.value);
            setChoice(t.value);
          }}
          className={cx(
            "h-9 rounded-lg transition-colors",
            choice === t.value ? "bg-surface-2 text-fg" : "text-muted",
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
