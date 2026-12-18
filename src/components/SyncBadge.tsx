"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { CloudOff, RefreshCw } from "lucide-react";
import { useData, useSyncState } from "./Providers";

/** Quiet indicator: only shows up when something is not yet in the cloud. */
export function SyncBadge() {
  const { db } = useData();
  const sync = useSyncState();
  const pending = useLiveQuery(() => db.outbox.count(), [db]) ?? 0;

  if (sync.status === "offline") {
    return (
      <Link href="/settings" className="flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[12px] text-muted" aria-label="Offline — changes saved on this device">
        <CloudOff size={13} />
        Offline
      </Link>
    );
  }
  if (pending > 0 && (sync.status === "error" || sync.status === "syncing")) {
    return (
      <Link href="/settings" className="flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[12px] text-muted" aria-label="Syncing changes">
        <RefreshCw size={13} className={sync.status === "syncing" ? "animate-spin" : undefined} />
        {sync.status === "error" ? "Not synced" : "Syncing"}
      </Link>
    );
  }
  return null;
}
