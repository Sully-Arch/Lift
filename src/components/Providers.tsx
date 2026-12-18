"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Session } from "@supabase/supabase-js";
import { localDb, type LocalDb } from "@/lib/local-db";
import { syncThemeColor } from "@/lib/theme";
import { createRepo, type Repo } from "@/lib/repo";
import { SUPABASE_STORAGE_KEY, isSupabaseConfigured, supabase, supabaseRemote } from "@/lib/supabase";
import { syncManager, type SyncState } from "@/lib/sync-manager";

interface User {
  id: string;
  email: string | null;
}

type AuthState =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; user: User };

interface AppContextValue {
  auth: AuthState;
  /**
   * False when the app is signed in but the server session has lapsed (e.g.
   * the refresh token was revoked). You stay in the app with all your data;
   * syncing waits until you sign in again.
   */
  sessionActive: boolean;
  signOut: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);
const DataContext = createContext<{ db: LocalDb; repo: Repo; user: User } | null>(null);

/** Last signed-in user, so the app opens instantly (and offline) without waiting on the network. */
const USER_KEY = "lift-user";

function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: User | null) {
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

export function Providers({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({ status: "loading" });
  const [sessionActive, setSessionActive] = useState(true);
  const [ready, setReady] = useState<{ db: LocalDb; repo: Repo; user: User } | null>(null);

  useEffect(() => syncThemeColor(), []);

  // --- auth state -----------------------------------------------------------
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const sb = supabase();
    const cached = readCachedUser();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync from localStorage on mount
    if (cached) setAuth({ status: "signedIn", user: cached });

    // "Keep me logged in" is always on: the only way out is the Log out button.
    // A missing or expired server session never kicks you out of the app.
    const apply = (session: Session | null) => {
      if (session?.user) {
        const user = { id: session.user.id, email: session.user.email ?? null };
        writeCachedUser(user);
        setSessionActive(true);
        setAuth((prev) =>
          prev.status === "signedIn" && prev.user.id === user.id && prev.user.email === user.email
            ? prev
            : { status: "signedIn", user },
        );
      } else if (readCachedUser()) {
        setSessionActive(false);
      } else {
        setAuth({ status: "signedOut" });
      }
    };

    sb.auth
      .getSession()
      .then(({ data, error }) => {
        if (error) {
          // Network/server trouble while restoring: keep working with the cached user.
          if (!readCachedUser()) setAuth({ status: "signedOut" });
          return;
        }
        apply(data.session);
      })
      .catch(() => {
        if (!readCachedUser()) setAuth({ status: "signedOut" });
      });

    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return; // handled by getSession above
      apply(session);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // --- local database + sync for the signed-in user --------------------------
  const userId = auth.status === "signedIn" ? auth.user.id : null;
  const email = auth.status === "signedIn" ? auth.user.email : null;
  useEffect(() => {
    if (!userId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when signed out
      setReady(null);
      return;
    }
    let cancelled = false;
    const db = localDb();
    (async () => {
      const owner = await db.getMeta<string>("userId");
      if (owner && owner !== userId) await db.clearAll(); // another account used this device
      if (owner !== userId) await db.setMeta("userId", userId);
      if (cancelled) return;
      const repo = createRepo(db, userId, () => syncManager.request());
      // Never upload without a signed-in session: changes wait safely on the device.
      syncManager.start(db, supabaseRemote(supabase()), async () => {
        const { data, error } = await supabase().auth.getSession();
        if (data.session) return true;
        return error ? "can't reach the server" : "sign in again to resume syncing";
      });
      setReady({ db, repo, user: { id: userId, email } });
    })();
    return () => {
      cancelled = true;
      syncManager.stop();
    };
  }, [userId, email]);

  const signOut = useCallback(async () => {
    syncManager.stop();
    try {
      await supabase().auth.signOut({ scope: "local" });
    } catch {
      /* offline: handled below */
    }
    // Make sure the session is gone even if the server couldn't be reached.
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(SUPABASE_STORAGE_KEY)) localStorage.removeItem(key);
    }
    await localDb().clearAll();
    writeCachedUser(null);
    setAuth({ status: "signedOut" });
  }, []);

  const value = useMemo(() => ({ auth, sessionActive, signOut }), [auth, sessionActive, signOut]);

  if (!isSupabaseConfigured) return <SetupNotice />;

  return (
    <AppContext.Provider value={value}>
      <DataContext.Provider value={ready}>
        <ServiceWorker />
        {children}
      </DataContext.Provider>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside <Providers>");
  return ctx;
}

/** Local database, repository and user — only available once signed in. */
export function useData() {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error("useData must be used inside the signed-in app");
  return ctx;
}

export function useDataReady() {
  return useContext(DataContext) !== null;
}

const serverSyncState: SyncState = { status: "idle", lastSyncedAt: null, error: null };
export function useSyncState(): SyncState {
  return useSyncExternalStore(syncManager.subscribe, syncManager.getSnapshot, () => serverSyncState);
}

function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((e) => {
      console.warn("Service worker registration failed", e);
    });
  }, []);
  return null;
}

function SetupNotice() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6">
      <h1 className="text-xl font-semibold">Lift isn&apos;t connected yet</h1>
      <p className="text-sm text-muted">
        Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> in{" "}
        <code>.env.local</code> (or in your Vercel project settings) and restart. See README.md.
      </p>
    </main>
  );
}
