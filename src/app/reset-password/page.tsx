"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/Providers";
import { Button, Spinner, TextField } from "@/components/ui";
import { supabase } from "@/lib/supabase";

/** Landing page for the password reset email link. */
export default function ResetPasswordPage() {
  const { auth } = useApp();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    setBusy(true);
    const { error } = await supabase().auth.updateUser({ password });
    setBusy(false);
    if (error) setError(error.message);
    else router.replace("/");
  }

  return (
    <main className="pt-safe pb-safe mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <h1 className="mb-2 text-2xl font-semibold tracking-tight">Set a new password</h1>
      {auth.status === "signedIn" ? (
        <form onSubmit={submit} className="mt-4 space-y-4">
          <TextField
            label="New password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          )}
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy && <Spinner />}
            Save password
          </Button>
        </form>
      ) : auth.status === "loading" ? (
        <p className="text-sm text-muted">Checking your reset link…</p>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">This reset link is invalid or has expired. Request a new one.</p>
          <Button variant="secondary" className="w-full" onClick={() => router.replace("/login")}>
            Back to sign in
          </Button>
        </div>
      )}
    </main>
  );
}
