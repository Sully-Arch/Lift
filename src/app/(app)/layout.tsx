"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useApp, useDataReady } from "@/components/Providers";
import { BottomNav } from "@/components/BottomNav";
import { Spinner } from "@/components/ui";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { auth } = useApp();
  const ready = useDataReady();
  const router = useRouter();

  useEffect(() => {
    if (auth.status === "signedOut") router.replace("/login");
  }, [auth.status, router]);

  if (auth.status !== "signedIn" || !ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-faint">
        {auth.status !== "signedOut" && <Spinner className="size-5" />}
      </div>
    );
  }

  return (
    <div className="min-h-dvh">
      <div className="pb-[calc(env(safe-area-inset-bottom)+5rem)]">{children}</div>
      <BottomNav />
    </div>
  );
}
