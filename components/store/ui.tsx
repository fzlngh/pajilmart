"use client";

import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";

export function ErrorBox({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="ds-card flex flex-col items-center gap-3 text-center" role="alert">
      <AlertCircle className="h-6 w-6 text-red-600" aria-hidden="true" />
      <p className="text-sm text-slate-700">{message}</p>
      {onRetry ? (
        <button type="button" className="ds-btn ds-btn-secondary ds-btn-sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Coba lagi
        </button>
      ) : null}
    </div>
  );
}

export function Notice({
  children,
  tone = "info",
}: {
  children: ReactNode;
  tone?: "info" | "success" | "error";
}) {
  const cls =
    tone === "success"
      ? "border-green-200 bg-green-50 text-green-800"
      : tone === "error"
        ? "border-red-200 bg-red-50 text-red-800"
        : "border-blue-200 bg-blue-50 text-blue-800";
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${cls}`} role="status">
      {tone === "success" ? (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : tone === "error" ? (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : null}
      <span>{children}</span>
    </div>
  );
}

export function SkeletonGrid({ count = 8 }: { count?: number }) {
  return (
    <div className="ds-grid ds-grid-2 md:ds-grid-3 lg:ds-grid-4" aria-label="Memuat data" aria-busy="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="ds-card space-y-3">
          <div className="ds-skeleton aspect-square w-full" />
          <div className="ds-skeleton h-3 w-1/3" />
          <div className="ds-skeleton h-4 w-3/4" />
          <div className="ds-skeleton h-4 w-1/2" />
          <div className="ds-skeleton h-9 w-full" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3" aria-label="Memuat data" aria-busy="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="ds-card space-y-2">
          <div className="ds-skeleton h-4 w-1/3" />
          <div className="ds-skeleton h-3 w-2/3" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ds-card ds-empty">
      <p className="text-base font-semibold text-slate-700">{title}</p>
      {description ? <p className="mt-1 text-sm">{description}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function PageHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ds-section">
      <div>
        <h1 className="ds-title text-2xl text-slate-900 sm:text-3xl">{title}</h1>
        {description ? <p className="ds-muted mt-1">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}
