"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Plus, Ticket } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate, formatRupiah } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import { extractList, num, pick, str } from "@/components/admin/data";
import {
  apiPatch,
  CheckboxField,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  Toast,
  errorMessage,
} from "@/components/admin/ui";

type CouponType = "percent" | "fixed" | "free_shipping";

interface CouponDraft {
  code: string;
  type: CouponType;
  value: string;
  min_subtotal: string;
  usage_limit: string;
  is_active: boolean;
}

const EMPTY_DRAFT: CouponDraft = {
  code: "",
  type: "fixed",
  value: "",
  min_subtotal: "0",
  usage_limit: "",
  is_active: true,
};

function typeLabel(type: string): string {
  if (type === "percent") return "Persen";
  if (type === "free_shipping") return "Gratis ongkir";
  return "Nominal";
}

function valueLabel(type: string, value: number): string {
  if (type === "percent") return `${value}%`;
  if (type === "free_shipping") return "-";
  return formatRupiah(value);
}

export default function AdminCouponsPage() {
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<CouponDraft>(EMPTY_DRAFT);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const couponsQuery = useQuery({
    queryKey: ["admin", "coupons"],
    queryFn: () => apiGet<unknown>("/api/admin/coupons"),
  });

  const coupons = extractList(couponsQuery.data, "coupons", "items", "rows");

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ["admin", "coupons"] });
  }

  const createMutation = useMutation({
    mutationFn: (payload: {
      code: string;
      type: CouponType;
      value: number;
      min_subtotal: number;
      usage_limit: number | null;
      is_active: boolean;
    }) => apiPost<unknown>("/api/admin/coupons", payload),
    onSuccess: () => {
      refresh();
      setFormOpen(false);
      setDraft(EMPTY_DRAFT);
      setNotice({ message: "Kupon berhasil dibuat.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, is_active }: { id: string; is_active: boolean }) =>
      apiPatch<unknown>(`/api/admin/coupons/${id}`, { is_active }),
    onSuccess: () => {
      refresh();
      setNotice({ message: "Status kupon diperbarui.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = draft.code.trim().toUpperCase();
    const value = draft.type === "free_shipping" ? 0 : Number(draft.value);
    const minSubtotal = Number(draft.min_subtotal || 0);
    const usageLimit = draft.usage_limit.trim() ? Number(draft.usage_limit) : null;

    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
      setNotice({ message: "Kode kupon 3-40 karakter (huruf besar, angka, _ atau -).", tone: "error" });
      return;
    }
    if (!Number.isFinite(value) || value < 0) {
      setNotice({ message: "Nilai kupon tidak valid.", tone: "error" });
      return;
    }
    if (draft.type === "percent" && value > 100) {
      setNotice({ message: "Kupon persen maksimal 100.", tone: "error" });
      return;
    }
    if (!Number.isFinite(minSubtotal) || minSubtotal < 0) {
      setNotice({ message: "Minimal belanja tidak valid.", tone: "error" });
      return;
    }
    if (usageLimit !== null && (!Number.isInteger(usageLimit) || usageLimit < 1)) {
      setNotice({ message: "Batas pemakaian harus bilangan bulat positif.", tone: "error" });
      return;
    }

    createMutation.mutate({
      code,
      type: draft.type,
      value: Math.trunc(value),
      min_subtotal: Math.trunc(minSubtotal),
      usage_limit: usageLimit,
      is_active: draft.is_active,
    });
  }

  return (
    <AdminShell>
      <PageHeader
        title="Kupon"
        description="Buat dan kelola kode diskon untuk checkout pelanggan."
        actions={
          <button className="ds-btn ds-btn-primary" onClick={() => setFormOpen(true)}>
            <Plus className="h-4 w-4" /> Buat kupon
          </button>
        }
      />

      {notice ? <Toast message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} /> : null}

      {couponsQuery.isPending ? <TableSkeleton rows={6} cols={7} /> : null}
      {couponsQuery.isError ? (
        <ErrorState message={errorMessage(couponsQuery.error)} onRetry={() => void couponsQuery.refetch()} />
      ) : null}

      {couponsQuery.isSuccess ? (
        <div className="ds-card overflow-x-auto">
          {coupons.length === 0 ? (
            <EmptyState message="Belum ada kupon. Buat kupon pertama untuk mulai memberi diskon." />
          ) : (
            <table className="ds-table">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Tipe</th>
                  <th>Nilai</th>
                  <th>Min. belanja</th>
                  <th>Pemakaian</th>
                  <th>Status</th>
                  <th>Dibuat</th>
                  <th className="text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {coupons.map((row) => {
                  const id = str(pick(row, "id"));
                  const type = str(pick(row, "type")) || "fixed";
                  const value = num(pick(row, "value"));
                  const isActive = Boolean(pick(row, "is_active"));
                  const used = num(pick(row, "used_count"));
                  const limit = num(pick(row, "usage_limit"));
                  return (
                    <tr key={id || str(pick(row, "code"))}>
                      <td className="font-mono text-xs font-semibold">{str(pick(row, "code"))}</td>
                      <td>{typeLabel(type)}</td>
                      <td>{valueLabel(type, value)}</td>
                      <td>{formatRupiah(num(pick(row, "min_subtotal")))}</td>
                      <td>
                        {used}
                        {limit > 0 ? ` / ${limit}` : " / ∞"}
                      </td>
                      <td><StatusBadge value={isActive ? "ACTIVE" : "INACTIVE"} /></td>
                      <td className="whitespace-nowrap text-xs">{formatDate(str(pick(row, "created_at")))}</td>
                      <td className="text-right">
                        <button
                          className="ds-btn ds-btn-ghost text-xs"
                          disabled={!id || toggleMutation.isPending}
                          onClick={() => toggleMutation.mutate({ id, is_active: !isActive })}
                        >
                          <Ticket className="h-3.5 w-3.5" />
                          {isActive ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title="Buat kupon">
        <form className="space-y-4" onSubmit={handleCreate}>
          <Field label="Kode kupon">
            <input
              className="ds-input uppercase"
              value={draft.code}
              maxLength={40}
              placeholder="HEMAT10"
              onChange={(event) => setDraft((prev) => ({ ...prev, code: event.target.value }))}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tipe">
              <select
                className="ds-select"
                value={draft.type}
                onChange={(event) =>
                  setDraft((prev) => ({ ...prev, type: event.target.value as CouponType }))
                }
              >
                <option value="fixed">Nominal (Rp)</option>
                <option value="percent">Persen (%)</option>
                <option value="free_shipping">Gratis ongkir</option>
              </select>
            </Field>
            <Field label={draft.type === "percent" ? "Nilai (%)" : "Nilai (Rp)"}>
              <input
                className="ds-input"
                type="number"
                min={0}
                max={draft.type === "percent" ? 100 : undefined}
                disabled={draft.type === "free_shipping"}
                value={draft.type === "free_shipping" ? "0" : draft.value}
                onChange={(event) => setDraft((prev) => ({ ...prev, value: event.target.value }))}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Minimal belanja (Rp)">
              <input
                className="ds-input"
                type="number"
                min={0}
                value={draft.min_subtotal}
                onChange={(event) => setDraft((prev) => ({ ...prev, min_subtotal: event.target.value }))}
              />
            </Field>
            <Field label="Batas pemakaian" hint="Kosongkan untuk tanpa batas.">
              <input
                className="ds-input"
                type="number"
                min={1}
                value={draft.usage_limit}
                onChange={(event) => setDraft((prev) => ({ ...prev, usage_limit: event.target.value }))}
              />
            </Field>
          </div>

          <CheckboxField
            label="Aktifkan kupon"
            description="Kupon nonaktif tidak bisa dipakai di checkout."
            checked={draft.is_active}
            onChange={(checked) => setDraft((prev) => ({ ...prev, is_active: checked }))}
          />

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="ds-btn ds-btn-ghost" onClick={() => setFormOpen(false)}>
              Batal
            </button>
            <button type="submit" className="ds-btn ds-btn-primary" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Menyimpan..." : "Simpan kupon"}
            </button>
          </div>
        </form>
      </Modal>
    </AdminShell>
  );
}
