"use client";

import { useEffect, type ReactNode } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Inbox,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";

/** apiFetch is the only helper that supports non-POST verbs. */
export function apiPatch<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, { method: "PATCH", body: JSON.stringify(body) });
}

export function apiDelete<T>(path: string): Promise<T> {
  return apiFetch<T>(path, { method: "DELETE" });
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="ds-section">
      <div>
        <h1 className="ds-title text-2xl">{title}</h1>
        {description ? <p className="ds-muted mt-1">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="ds-card" aria-busy="true" aria-label="Memuat data">
      <div className="ds-skeleton mb-4 h-6 w-40" />
      <div className="space-y-3">
        {Array.from({ length: rows }).map((_, rowIndex) => (
          <div key={rowIndex} className="flex gap-4">
            {Array.from({ length: cols }).map((_, colIndex) => (
              <div
                key={colIndex}
                className="ds-skeleton h-6 flex-1"
                style={{ maxWidth: colIndex === 0 ? 180 : undefined }}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="ds-card" role="alert">
      <div className="ds-empty">
        <AlertCircle className="mx-auto mb-3 h-8 w-8 text-red-500" />
        <p className="font-semibold text-slate-700">Gagal memuat data</p>
        <p className="ds-muted mt-1 break-words">{message}</p>
        {onRetry ? (
          <button className="ds-btn ds-btn-secondary ds-btn-sm mt-4" onClick={onRetry}>
            Coba lagi
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function EmptyState({ message = "Belum ada data yang ditampilkan." }: { message?: string }) {
  return (
    <div className="ds-empty">
      <Inbox className="mx-auto mb-3 h-8 w-8 text-slate-300" />
      <p>{message}</p>
    </div>
  );
}

export function StatusBadge({ value }: { value?: string | number | boolean | null }) {
  const label = value === undefined || value === null || value === "" ? "-" : String(value);
  const upper = label.toUpperCase();
  let tone = "";
  if (/^(PAID|SUCCEEDED|COMPLETED|DELIVERED|READY_FOR_PICKUP|OPEN|ACTIVE|APPROVED|CONFIRMED|SHIPPED|SETTLEMENT|CAPTURE)$/.test(upper)) {
    tone = " ds-badge-green";
  } else if (/(PENDING|REQUESTED|PROCESSING|PROCESS|LOW|WARNING|RESERVE|REQUEST)/.test(upper)) {
    tone = " ds-badge-amber";
  } else if (/(CANCELLED|CANCELED|FAILED|EXPIRED|REFUNDED|CLOSED|INACTIVE|RETURNED|DENY|CHALLENGE)/.test(upper)) {
    tone = " ds-badge-red";
  } else if (/(ONLINE|DELIVERY|ADMIN|CASH|XENDIT|MIDTRANS)/.test(upper)) {
    tone = " ds-badge-blue";
  }
  return <span className={`ds-badge${tone}`}>{label}</span>;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  maxWidth = "max-w-2xl",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`ds-card flex max-h-[90vh] w-full flex-col overflow-y-auto ${maxWidth}`}
      >
        <div className="ds-section sticky top-0 z-10 -mx-5 -mt-5 mb-5 border-b border-slate-100 bg-white px-5 py-4">
          <h2 className="ds-title text-lg">{title}</h2>
          <button
            type="button"
            className="ds-btn ds-btn-secondary ds-btn-sm"
            onClick={onClose}
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1">{children}</div>
        {footer ? <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title = "Konfirmasi",
  message,
  confirmLabel = "Ya, lanjutkan",
  busy = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title?: string;
  message: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      maxWidth="max-w-md"
      footer={
        <>
          <button className="ds-btn ds-btn-secondary" onClick={onCancel} disabled={busy}>
            Batal
          </button>
          <button className="ds-btn ds-btn-danger" onClick={onConfirm} disabled={busy}>
            {busy ? "Memproses..." : confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm text-slate-700">{message}</p>
    </Modal>
  );
}

export function Toast({
  message,
  tone = "success",
  onClose,
}: {
  message: string;
  tone?: "success" | "error";
  onClose: () => void;
}) {
  useEffect(() => {
    const timer = window.setTimeout(onClose, 4500);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  return (
    <div
      role="status"
      className={`fixed bottom-6 right-6 z-[60] flex max-w-sm items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${
        tone === "error"
          ? "border-red-200 bg-red-50 text-red-800"
          : "border-green-200 bg-green-50 text-green-800"
      }`}
    >
      {tone === "success" ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      )}
      <span className="flex-1">{message}</span>
      <button onClick={onClose} aria-label="Tutup notifikasi">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div>
      <label className="ds-label">{label}</label>
      {children}
      {hint ? <p className="ds-muted mt-1">{hint}</p> : null}
    </div>
  );
}

export function CheckboxField({
  label,
  checked,
  onChange,
  description,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  description?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 accent-blue-600"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>
        <span className="font-semibold text-slate-800">{label}</span>
        {description ? <span className="ds-muted mt-0.5 block">{description}</span> : null}
      </span>
    </label>
  );
}

export function Pagination({
  page,
  totalPages,
  onPage,
}: {
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-end gap-3">
      <button
        className="ds-btn ds-btn-secondary ds-btn-sm"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft className="h-4 w-4" /> Sebelumnya
      </button>
      <span className="ds-muted">
        Halaman {page} dari {totalPages}
      </span>
      <button
        className="ds-btn ds-btn-secondary ds-btn-sm"
        disabled={page >= totalPages}
        onClick={() => onPage(page + 1)}
      >
        Berikutnya <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Terjadi kesalahan yang tidak diketahui.";
}
