"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { StoreHeader } from "@/components/store/StoreHeader";
import { ErrorBox, Notice, PageHeading, SkeletonRows } from "@/components/store/ui";
import { errorMessage } from "@/components/store/utils";

interface MeResponse {
  id: string;
  email?: string | null;
  display_name: string;
  username: string | null;
  role: string;
  phone: string | null;
  avatar_url: string | null;
  is_active: boolean;
}

const ACCOUNT_LINKS = [
  { href: "/account/addresses", label: "Alamat pengiriman" },
  { href: "/account/wishlist", label: "Wishlist" },
  { href: "/orders", label: "Riwayat pesanan" },
];

export default function ProfilePage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const meQuery = useQuery({
    queryKey: ["me"],
    queryFn: () => apiGet<MeResponse>("/api/auth/me"),
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (meQuery.data) {
      setDisplayName(meQuery.data.display_name ?? "");
      setPhone(meQuery.data.phone ?? "");
    }
  }, [meQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch<MeResponse>("/api/account/profile", {
        method: "PATCH",
        body: JSON.stringify({
          display_name: displayName.trim(),
          phone: phone.trim() === "" ? null : phone.trim(),
        }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: "success", text: "Profil berhasil disimpan." });
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    },
    onError: (error: unknown) =>
      setFeedback({ tone: "error", text: errorMessage(error, "Gagal menyimpan profil.") }),
  });

  const nameInvalid = displayName.trim().length === 0;
  const dirty =
    meQuery.data !== undefined &&
    (displayName.trim() !== (meQuery.data.display_name ?? "") ||
      phone.trim() !== (meQuery.data.phone ?? ""));

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setFeedback(null);
    if (nameInvalid) {
      setFeedback({ tone: "error", text: "Nama lengkap wajib diisi." });
      return;
    }
    saveMutation.mutate();
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeading title="Profil saya" description="Kelola data dasar akun Anda." />

        <nav className="mb-6 flex flex-wrap gap-2" aria-label="Menu akun">
          {ACCOUNT_LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="ds-btn ds-btn-secondary ds-btn-sm">
              {link.label}
            </Link>
          ))}
        </nav>

        {loading || meQuery.isPending ? (
          <SkeletonRows count={3} />
        ) : meQuery.isError ? (
          <ErrorBox message="Profil tidak dapat dimuat." onRetry={() => void meQuery.refetch()} />
        ) : (
          <form onSubmit={handleSubmit} className="ds-card space-y-4" noValidate>
            {feedback ? <Notice tone={feedback.tone}>{feedback.text}</Notice> : null}

            <div>
              <label className="ds-label" htmlFor="email">Email</label>
              <input id="email" className="ds-input" value={meQuery.data?.email ?? ""} readOnly disabled />
              <p className="ds-muted mt-1 text-xs">Email dipakai untuk login dan tidak dapat diubah di sini.</p>
            </div>

            <div>
              <label className="ds-label" htmlFor="display_name">Nama lengkap</label>
              <input
                id="display_name"
                className="ds-input"
                value={displayName}
                maxLength={100}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                aria-invalid={nameInvalid}
              />
            </div>

            <div>
              <label className="ds-label" htmlFor="phone">Nomor telepon</label>
              <input
                id="phone"
                className="ds-input"
                inputMode="tel"
                value={phone}
                maxLength={30}
                placeholder="08xxxxxxxxxx"
                onChange={(e) => setPhone(e.target.value)}
              />
              <p className="ds-muted mt-1 text-xs">Dipakai untuk komunikasi pesanan. Opsional.</p>
            </div>

            <button
              type="submit"
              className="ds-btn ds-btn-primary"
              disabled={saveMutation.isPending || !dirty || nameInvalid}
            >
              {saveMutation.isPending ? "Menyimpan..." : "Simpan perubahan"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
