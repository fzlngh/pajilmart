"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Pencil, Trash2 } from "lucide-react";
import { apiFetch, apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { AddressRow } from "@/lib/types";
import { AddressSearchInput, type AddressSearchSelection } from "@/components/store/AddressSearchInput";
import { StoreHeader } from "@/components/store/StoreHeader";
import { EmptyState, ErrorBox, Notice, PageHeading, SkeletonRows } from "@/components/store/ui";
import { asAddressList, errorMessage } from "@/components/store/utils";

interface AddressForm {
  label: string;
  recipient_name: string;
  phone: string;
  address_line: string;
  city: string;
  postal_code: string;
  location_place_id: string | null;
  latitude: number | null;
  longitude: number | null;
  is_default: boolean;
}

const EMPTY_FORM: AddressForm = {
  label: "Rumah",
  recipient_name: "",
  phone: "",
  address_line: "",
  city: "",
  postal_code: "",
  location_place_id: null,
  latitude: null,
  longitude: null,
  is_default: false,
};

// Mirrors addressSchema on the server; the server remains the source of truth.
function validate(form: AddressForm): string | null {
  if (!form.label.trim()) return "Label alamat wajib diisi.";
  if (!form.recipient_name.trim()) return "Nama penerima wajib diisi.";
  if (form.phone.trim().length < 6) return "Nomor telepon minimal 6 karakter.";
  if (form.address_line.trim().length < 5) return "Alamat lengkap minimal 5 karakter.";
  if (!form.location_place_id || form.latitude === null || form.longitude === null) {
    return "Pilih alamat dari hasil pencarian OpenStreetMap.";
  }
  if (form.city.trim().length < 2) return "Kota wajib diisi.";
  return null;
}

export default function AddressesPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<AddressForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  const listQuery = useQuery({
    queryKey: ["addresses"],
    queryFn: () => apiGet<unknown>("/api/account/addresses"),
    enabled: Boolean(user),
  });
  const addresses = asAddressList(listQuery.data);

  function closeForm() {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setFormOpen(false);
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        label: form.label.trim(),
        recipient_name: form.recipient_name.trim(),
        phone: form.phone.trim(),
        address_line: form.address_line.trim(),
        city: form.city.trim(),
        postal_code: form.postal_code.trim(),
        location_place_id: form.location_place_id,
        latitude: form.latitude,
        longitude: form.longitude,
        is_default: form.is_default,
      };
      return editingId
        ? apiFetch<AddressRow>(`/api/account/addresses/${encodeURIComponent(editingId)}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          })
        : apiPost<AddressRow>("/api/account/addresses", payload);
    },
    onSuccess: async () => {
      setFeedback({ tone: "success", text: editingId ? "Alamat diperbarui." : "Alamat ditambahkan." });
      closeForm();
      await queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (error: unknown) =>
      setFeedback({ tone: "error", text: errorMessage(error, "Gagal menyimpan alamat.") }),
  });

  const defaultMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<AddressRow>(`/api/account/addresses/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ is_default: true }),
      }),
    onSuccess: async () => {
      setFeedback({ tone: "success", text: "Alamat utama diperbarui." });
      await queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (error: unknown) =>
      setFeedback({ tone: "error", text: errorMessage(error, "Gagal mengubah alamat utama.") }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch<unknown>(`/api/account/addresses/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: async () => {
      setConfirmDeleteId(null);
      setFeedback({ tone: "success", text: "Alamat dihapus." });
      await queryClient.invalidateQueries({ queryKey: ["addresses"] });
    },
    onError: (error: unknown) => {
      setConfirmDeleteId(null);
      setFeedback({ tone: "error", text: errorMessage(error, "Gagal menghapus alamat.") });
    },
  });

  function startEdit(address: AddressRow) {
    setEditingId(address.id);
    setForm({
      label: address.label,
      recipient_name: address.recipient_name,
      phone: address.phone,
      address_line: address.address_line,
      city: address.city,
      postal_code: address.postal_code ?? "",
      location_place_id: address.location_place_id ?? null,
      latitude: address.latitude ?? null,
      longitude: address.longitude ?? null,
      is_default: address.is_default,
    });
    setFormOpen(true);
    setFeedback(null);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const problem = validate(form);
    if (problem) {
      setFeedback({ tone: "error", text: problem });
      return;
    }
    setFeedback(null);
    saveMutation.mutate();
  }

  function setField<K extends keyof AddressForm>(key: K, value: AddressForm[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function selectPlace(place: AddressSearchSelection) {
    setForm((current) => ({
      ...current,
      address_line: place.address,
      city: place.city || current.city,
      postal_code: place.postal_code || current.postal_code,
      location_place_id: place.place_id,
      latitude: place.latitude,
      longitude: place.longitude,
    }));
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <StoreHeader />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <PageHeading
          title="Alamat pengiriman"
          description="Simpan beberapa alamat untuk checkout delivery."
          action={
            !formOpen ? (
              <button
                type="button"
                className="ds-btn ds-btn-primary ds-btn-sm"
                onClick={() => {
                  setForm(EMPTY_FORM);
                  setEditingId(null);
                  setFormOpen(true);
                  setFeedback(null);
                }}
              >
                Tambah alamat
              </button>
            ) : undefined
          }
        />

        <nav className="mb-6 flex flex-wrap gap-2" aria-label="Menu akun">
          <Link href="/account/profile" className="ds-btn ds-btn-secondary ds-btn-sm">Profil</Link>
          <Link href="/account/wishlist" className="ds-btn ds-btn-secondary ds-btn-sm">Wishlist</Link>
        </nav>

        {feedback ? <div className="mb-4"><Notice tone={feedback.tone}>{feedback.text}</Notice></div> : null}

        {formOpen ? (
          <form onSubmit={handleSubmit} className="ds-card mb-6 space-y-4" noValidate>
            <h2 className="text-base font-semibold text-slate-900">
              {editingId ? "Ubah alamat" : "Alamat baru"}
            </h2>
            <div className="ds-grid ds-grid-2">
              <div>
                <label className="ds-label" htmlFor="label">Label</label>
                <input id="label" className="ds-input" value={form.label} maxLength={50} onChange={(e) => setField("label", e.target.value)} />
              </div>
              <div>
                <label className="ds-label" htmlFor="recipient">Nama penerima</label>
                <input id="recipient" className="ds-input" value={form.recipient_name} maxLength={100} onChange={(e) => setField("recipient_name", e.target.value)} />
              </div>
              <div>
                <label className="ds-label" htmlFor="addr-phone">Telepon penerima</label>
                <input id="addr-phone" className="ds-input" inputMode="tel" value={form.phone} maxLength={30} onChange={(e) => setField("phone", e.target.value)} />
              </div>
              <div>
                <label className="ds-label" htmlFor="city">Kota</label>
                <input id="city" className="ds-input" value={form.city} maxLength={100} onChange={(e) => setField("city", e.target.value)} />
              </div>
            </div>
            <AddressSearchInput
              id="address_line"
              label="Cari alamat"
              value={form.address_line}
              onChange={(address) =>
                setForm((current) => ({
                  ...current,
                  address_line: address,
                  location_place_id: null,
                  latitude: null,
                  longitude: null,
                }))
              }
              onSelect={selectPlace}
              required
            />
            <div className="max-w-xs">
              <label className="ds-label" htmlFor="postal">Kode pos</label>
              <input id="postal" className="ds-input" inputMode="numeric" value={form.postal_code} maxLength={20} onChange={(e) => setField("postal_code", e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.is_default} onChange={(e) => setField("is_default", e.target.checked)} />
              Jadikan alamat utama
            </label>
            <div className="flex gap-2">
              <button type="submit" className="ds-btn ds-btn-primary" disabled={saveMutation.isPending}>
                {saveMutation.isPending ? "Menyimpan..." : "Simpan alamat"}
              </button>
              <button type="button" className="ds-btn ds-btn-secondary" onClick={closeForm} disabled={saveMutation.isPending}>
                Batal
              </button>
            </div>
          </form>
        ) : null}

        {loading || listQuery.isPending ? (
          <SkeletonRows count={3} />
        ) : listQuery.isError ? (
          <ErrorBox message="Alamat tidak dapat dimuat." onRetry={() => void listQuery.refetch()} />
        ) : addresses.length === 0 ? (
          <EmptyState
            title="Belum ada alamat tersimpan"
            description="Tambahkan alamat agar bisa memilih pengiriman saat checkout."
          />
        ) : (
          <ul className="space-y-3">
            {addresses.map((address) => {
              const confirming = confirmDeleteId === address.id;
              return (
                <li key={address.id} className="ds-card">
                  <div className="flex items-start gap-3">
                    <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-sm font-semibold text-slate-900">{address.label}</h2>
                        {address.is_default ? <span className="ds-badge ds-badge-blue">Utama</span> : null}
                      </div>
                      <p className="mt-1 text-sm text-slate-700">
                        {address.recipient_name} · {address.phone}
                      </p>
                      <p className="ds-muted text-sm">
                        {address.address_line}, {address.city}
                        {address.postal_code ? ` ${address.postal_code}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {!address.is_default ? (
                      <button
                        type="button"
                        className="ds-btn ds-btn-secondary ds-btn-sm"
                        disabled={defaultMutation.isPending}
                        onClick={() => defaultMutation.mutate(address.id)}
                      >
                        Jadikan utama
                      </button>
                    ) : null}
                    <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => startEdit(address)}>
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Ubah
                    </button>
                    {confirming ? (
                      <>
                        <span className="text-sm text-slate-600">Hapus alamat ini?</span>
                        <button
                          type="button"
                          className="ds-btn ds-btn-sm bg-red-600 text-white hover:bg-red-700"
                          disabled={deleteMutation.isPending}
                          onClick={() => deleteMutation.mutate(address.id)}
                        >
                          {deleteMutation.isPending ? "Menghapus..." : "Ya, hapus"}
                        </button>
                        <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => setConfirmDeleteId(null)}>
                          Batal
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="ds-btn ds-btn-secondary ds-btn-sm text-red-600"
                        onClick={() => setConfirmDeleteId(address.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Hapus
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
