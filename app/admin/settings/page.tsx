"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Save } from "lucide-react";
import { apiGet } from "@/lib/api";
import AdminShell from "@/components/admin/AdminShell";
import { AddressSearchInput, type AddressSearchSelection } from "@/components/store/AddressSearchInput";
import { asRecord, bool, num, pick, str, type JsonRecord } from "@/components/admin/data";
import {
  CheckboxField,
  ConfirmDialog,
  ErrorState,
  Field,
  PageHeader,
  TableSkeleton,
  Toast,
  apiPatch,
  errorMessage,
} from "@/components/admin/ui";

interface SettingsForm {
  store_name: string;
  address: string;
  shipping_origin_place_id: string;
  shipping_origin_latitude: string;
  shipping_origin_longitude: string;
  phone: string;
  email: string;
  tax_percent: string;
  service_fee: string;
  shipping_flat: string;
  receipt_footer: string;
  pickup_enabled: boolean;
  delivery_enabled: boolean;
}

const EMPTY_FORM: SettingsForm = {
  store_name: "",
  address: "",
  shipping_origin_place_id: "",
  shipping_origin_latitude: "",
  shipping_origin_longitude: "",
  phone: "",
  email: "",
  tax_percent: "0",
  service_fee: "0",
  shipping_flat: "0",
  receipt_footer: "",
  pickup_enabled: true,
  delivery_enabled: true,
};

function formFrom(raw: unknown): SettingsForm {
  const rec = asRecord(raw);
  const settings = asRecord(pick(rec, "settings", "data"));
  const source: JsonRecord = Object.keys(rec).length > 0
    ? { ...settings, ...rec }
    : (EMPTY_FORM as unknown as JsonRecord);
  return {
    store_name: str(pick(source, "store_name", "storeName"), ""),
    address: str(pick(source, "address", "alamat"), ""),
    shipping_origin_place_id: str(pick(source, "shipping_origin_place_id"), ""),
    shipping_origin_latitude: pick(source, "shipping_origin_latitude") == null
      ? ""
      : String(num(pick(source, "shipping_origin_latitude"))),
    shipping_origin_longitude: pick(source, "shipping_origin_longitude") == null
      ? ""
      : String(num(pick(source, "shipping_origin_longitude"))),
    phone: str(pick(source, "phone", "telepon"), ""),
    email: str(pick(source, "email"), ""),
    tax_percent: String(num(pick(source, "tax_percent", "taxPercent"), 0)),
    service_fee: String(num(pick(source, "service_fee", "serviceFee"), 0)),
    shipping_flat: String(num(pick(source, "shipping_flat", "shippingFlat"), 0)),
    receipt_footer: str(pick(source, "receipt_footer", "receiptFooter"), ""),
    pickup_enabled: bool(pick(source, "pickup_enabled", "pickupEnabled"), true),
    delivery_enabled: bool(pick(source, "delivery_enabled", "deliveryEnabled"), true),
  };
}

export default function AdminSettingsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<SettingsForm>(EMPTY_FORM);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const settingsQuery = useQuery({
    queryKey: ["admin", "settings"],
    queryFn: () => apiGet<unknown>("/api/admin/settings"),
  });

  useEffect(() => {
    if (settingsQuery.data) setForm(formFrom(settingsQuery.data));
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (payload: SettingsForm) =>
      apiPatch<unknown>("/api/admin/settings", {
        store_name: payload.store_name.trim(),
        address: payload.address.trim(),
        shipping_origin_place_id: payload.shipping_origin_place_id || null,
        shipping_origin_latitude: payload.shipping_origin_latitude
          ? Number(payload.shipping_origin_latitude)
          : null,
        shipping_origin_longitude: payload.shipping_origin_longitude
          ? Number(payload.shipping_origin_longitude)
          : null,
        phone: payload.phone.trim(),
        email: payload.email.trim(),
        tax_percent: Math.max(0, num(payload.tax_percent, 0)),
        service_fee: Math.max(0, Math.trunc(num(payload.service_fee, 0))),
        shipping_flat: Math.max(0, Math.trunc(num(payload.shipping_flat, 0))),
        receipt_footer: payload.receipt_footer,
        pickup_enabled: payload.pickup_enabled,
        delivery_enabled: payload.delivery_enabled,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "settings"] });
      setConfirmOpen(false);
      setNotice({ message: "Pengaturan toko berhasil disimpan.", tone: "success" });
    },
    onError: (error) => {
      setConfirmOpen(false);
      setNotice({ message: errorMessage(error), tone: "error" });
    },
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form.store_name.trim()) {
      setNotice({ message: "Nama toko wajib diisi.", tone: "error" });
      return;
    }
    if (
      Boolean(form.shipping_origin_latitude) !== Boolean(form.shipping_origin_longitude) ||
      Boolean(form.shipping_origin_latitude) !== Boolean(form.shipping_origin_place_id)
    ) {
      setNotice({
        message: "Pilih alamat toko dari hasil pencarian OpenStreetMap atau hapus titik lokasi yang belum lengkap.",
        tone: "error",
      });
      return;
    }
    setConfirmOpen(true);
  }

  function selectStoreLocation(place: AddressSearchSelection) {
    setForm((current) => ({
      ...current,
      address: place.address,
      shipping_origin_place_id: place.place_id,
      shipping_origin_latitude: String(place.latitude),
      shipping_origin_longitude: String(place.longitude),
    }));
  }

  return (
    <AdminShell>
      <PageHeader title="Pengaturan" description="Atur identitas toko, pajak, biaya, dan metode pemenuhan." />

      {settingsQuery.isPending ? <TableSkeleton rows={8} cols={2} /> : null}
      {settingsQuery.isError ? (
        <ErrorState message={errorMessage(settingsQuery.error)} onRetry={() => void settingsQuery.refetch()} />
      ) : null}

      {settingsQuery.isSuccess ? (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="ds-card">
            <h2 className="ds-title mb-4 text-lg">Identitas toko</h2>
            <div className="ds-grid ds-grid-2">
              <Field label="Nama toko">
                <input
                  className="ds-input"
                  value={form.store_name}
                  onChange={(e) => setForm({ ...form, store_name: e.target.value })}
                  required
                />
              </Field>
              <Field label="Email">
                <input
                  type="email"
                  className="ds-input"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </Field>
              <Field label="Telepon">
                <input
                  className="ds-input"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </Field>
              <div className="sm:col-span-2">
                <AddressSearchInput
                  id="store-address"
                  label="Alamat dan titik asal pengiriman"
                  value={form.address}
                  onChange={(address) =>
                    setForm((current) => ({
                      ...current,
                      address,
                      shipping_origin_place_id: "",
                      shipping_origin_latitude: "",
                      shipping_origin_longitude: "",
                    }))
                  }
                  onSelect={selectStoreLocation}
                />
                <p className="ds-muted mt-2 text-sm">
                  {form.shipping_origin_latitude && form.shipping_origin_longitude
                    ? `Lokasi asal tersimpan: ${Number(form.shipping_origin_latitude).toFixed(6)}, ${Number(form.shipping_origin_longitude).toFixed(6)}`
                    : "Pilih alamat toko dari OpenStreetMap. Ongkir otomatis belum tersedia sebelum titik asal diatur."}
                </p>
              </div>
            </div>
          </div>

          <div className="ds-card">
            <h2 className="ds-title mb-4 text-lg">Biaya & pajak</h2>
            <div className="ds-grid ds-grid-3">
              <Field label="Pajak (%)">
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="ds-input"
                  value={form.tax_percent}
                  onChange={(e) => setForm({ ...form, tax_percent: e.target.value })}
                />
              </Field>
              <Field label="Biaya layanan (Rp)">
                <input
                  type="number"
                  min={0}
                  step={1}
                  className="ds-input"
                  value={form.service_fee}
                  onChange={(e) => setForm({ ...form, service_fee: e.target.value })}
                />
              </Field>
              <Field label="Ongkir flat (Rp)">
                <input
                  type="number"
                  min={0}
                  step={1}
                  className="ds-input"
                  value={form.shipping_flat}
                  onChange={(e) => setForm({ ...form, shipping_flat: e.target.value })}
                />
              </Field>
            </div>
          </div>

          <div className="ds-card">
            <h2 className="ds-title mb-4 text-lg">Pemenuhan & struk</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <CheckboxField
                label="Ambil di toko (pickup)"
                checked={form.pickup_enabled}
                onChange={(checked) => setForm({ ...form, pickup_enabled: checked })}
              />
              <CheckboxField
                label="Pengiriman (delivery)"
                checked={form.delivery_enabled}
                onChange={(checked) => setForm({ ...form, delivery_enabled: checked })}
              />
            </div>
            <div className="mt-4">
              <Field label="Catatan bawah struk">
                <textarea
                  className="ds-textarea"
                  rows={3}
                  value={form.receipt_footer}
                  onChange={(e) => setForm({ ...form, receipt_footer: e.target.value })}
                />
              </Field>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="submit" className="ds-btn ds-btn-primary" disabled={saveMutation.isPending}>
              <Save className="h-4 w-4" /> {saveMutation.isPending ? "Menyimpan..." : "Simpan pengaturan"}
            </button>
          </div>
        </form>
      ) : null}

      <ConfirmDialog
        open={confirmOpen}
        title="Simpan pengaturan"
        message="Simpan perubahan pengaturan toko? Perubahan akan langsung berlaku pada transaksi dan struk."
        confirmLabel="Ya, simpan"
        busy={saveMutation.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => saveMutation.mutate(form)}
      />

      {notice ? <Toast message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} /> : null}
    </AdminShell>
  );
}
