"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/Providers";
import { Button, Spinner, TextField, cx } from "@/components/ui";
import { Logo } from "@/components/Logo";
import { supabase } from "@/lib/supabase";

type Mode = "signIn" | "signUp" | "reset";

export default function LoginPage() {
  const { auth, sessionActive } = useApp();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (auth.status === "signedIn" && sessionActive) router.replace("/");
  }, [auth.status, sessionActive, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!navigator.onLine) {
      setError("You're offline. Connect to the internet to sign in.");
      return;
    }
    setBusy(true);
    const sb = supabase();
    try {
      if (mode === "signIn") {
        const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else if (mode === "signUp") {
        if (password.length < 8) throw new Error("Use at least 8 characters for your password.");
        const { data, error } = await sb.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: `${window.location.origin}/login` },
        });
        if (error) throw error;
        if (!data.session) {
          setNotice("Check your inbox to confirm your email, then sign in here.");
          setMode("signIn");
        }
      } else {
        const { error } = await sb.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw error;
        setNotice("If an account exists for that email, a reset link is on its way.");
        setMode("signIn");
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="pt-safe pb-safe mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <div className="mb-10 flex flex-col items-center gap-3">
        <Logo className="size-14" />
        <h1 className="text-2xl font-semibold tracking-tight">Lift</h1>
        <p className="text-sm text-muted">Simple, fast workout logging.</p>
      </div>

      {mode !== "reset" && (
        <div className="mb-6 grid grid-cols-2 rounded-xl bg-surface-2 p-1 text-sm font-medium" role="tablist">
          {(["signIn", "signUp"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={cx(
                "h-9 rounded-lg transition-colors",
                mode === m ? "bg-surface text-fg shadow-sm" : "text-muted",
              )}
            >
              {m === "signIn" ? "Sign in" : "Create account"}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="space-y-4">
        {mode === "reset" && (
          <p className="text-sm text-muted">Enter your email and we&apos;ll send you a link to set a new password.</p>
        )}
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {mode !== "reset" && (
          <TextField
            label="Password"
            type="password"
            autoComplete={mode === "signUp" ? "new-password" : "current-password"}
            required
            minLength={mode === "signUp" ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}

        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm text-success">
            {notice}
          </p>
        )}

        <Button type="submit" className="w-full" size="lg" disabled={busy}>
          {busy && <Spinner />}
          {mode === "signIn" ? "Sign in" : mode === "signUp" ? "Create account" : "Send reset link"}
        </Button>
      </form>

      <div className="mt-5 text-center text-sm">
        {mode === "signIn" && (
          <button type="button" className="text-muted underline-offset-4 hover:underline" onClick={() => setMode("reset")}>
            Forgot password?
          </button>
        )}
        {mode === "reset" && (
          <button type="button" className="text-muted underline-offset-4 hover:underline" onClick={() => setMode("signIn")}>
            Back to sign in
          </button>
        )}
      </div>
    </main>
  );
}

function friendlyAuthError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/invalid login credentials/i.test(message)) return "Email or password is incorrect.";
  if (/email not confirmed/i.test(message)) return "Please confirm your email first — check your inbox.";
  if (/already registered/i.test(message)) return "An account with this email already exists. Sign in instead.";
  if (/failed to fetch|network/i.test(message)) return "Couldn't reach the server. Check your connection.";
  return message;
}
