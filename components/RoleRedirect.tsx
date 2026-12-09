"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import type { Role } from "@/lib/types";

/**
 * Redirects a legacy route to the current route for the signed-in role.
 * Keeps old bookmarks working without duplicating any page logic.
 */
export default function RoleRedirect({ targets }: { targets: Record<Role, string> }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    router.replace(targets[user.level] ?? "/");
  }, [loading, user, router, targets]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm space-y-3" aria-busy="true" aria-label="Mengalihkan halaman">
        <div className="ds-skeleton h-6 w-1/2" />
        <div className="ds-skeleton h-4 w-3/4" />
        <p className="ds-muted text-center">Mengalihkan…</p>
      </div>
    </main>
  );
}
