import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { BaseRow, TableName } from "./types";
import type { RemoteStore } from "./sync-engine";

/**
 * Only the project URL and the public (publishable / anon) key are used in the
 * browser. Both are designed to be public: every table is protected by Row
 * Level Security. The service-role/secret key is never used by this app.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(url && key);
export const SUPABASE_STORAGE_KEY = "lift-auth";

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!url || !key) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
    );
  }
  if (!client) {
    client = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: SUPABASE_STORAGE_KEY,
      },
    });
  }
  return client;
}

export function supabaseRemote(sb: SupabaseClient): RemoteStore {
  return {
    async upsert(table, rows) {
      try {
        const { error } = await sb.from(table).upsert(rows, { onConflict: "id" });
        return error ? { message: error.message, code: error.code } : null;
      } catch (e) {
        return { message: e instanceof Error ? e.message : String(e) };
      }
    },
    async fetchChanged(table: TableName, since, offset, limit) {
      try {
        let q = sb
          .from(table)
          .select("*")
          .order("server_updated_at", { ascending: true })
          .order("id", { ascending: true })
          .range(offset, offset + limit - 1);
        if (since) q = q.gt("server_updated_at", since);
        const { data, error } = await q;
        return {
          data: (data as BaseRow[] | null) ?? null,
          error: error ? { message: error.message, code: error.code } : null,
        };
      } catch (e) {
        return { data: null, error: { message: e instanceof Error ? e.message : String(e) } };
      }
    },
  };
}
