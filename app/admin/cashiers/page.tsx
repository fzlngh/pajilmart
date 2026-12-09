"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Pencil, Plus, UserX } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import AdminShell from "@/components/admin/AdminShell";
import { extractList, num, pick, str, type JsonRecord } from "@/components/admin/data";
import {
  CheckboxField,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  Toast,
  apiPatch,
  errorMessage,
} from "@/components/admin/ui";

interface CashierDraft {
  full_name: string;
  email: string;
  username: string;
  password: string;
  role: "kasir" | "admin";
}

const EMPTY_DRAFT: CashierDraft = {
  full_name: "",
  email: "",
  username: "",
  password: "",
  role: "kasir",
};

function cashierId(row: JsonRecord): string {
  return str(pick(row, "id", "user_id", "userId"));
}

export default function AdminCashiersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<CashierDraft>(EMPTY_DRAFT);
  const [editing, setEditing] = useState<JsonRecord | null>(null);
  const [editRole, setEditRole] = useState<"kasir" | "admin">("kasir");
  const [deactivating, setDeactivating] = useState<JsonRecord | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const cashiersQuery = useQuery({
    queryKey: ["admin", "cashiers"],
    queryFn: () => apiGet<unknown>("/api/admin/cashiers"),
  });

  const cashiers = extractList(cashiersQuery.data, "cashiers", "users", "items", "rows");
  const term = search.trim().toLowerCase();
  const filtered = term
    ? cashiers.filter((row) =>
        [str(pick(row, "full_name", "display_name", "name", "nama")), str(pick(row, "username")), str(pick(row, "email"))]
          .join(" ")
          .toLowerCase()
          .includes(term)
      )
    : cashiers;

  const updateMutation = useMutation({
    mutationFn: (payload: { id: string; role: "kasir" | "admin"; is_active: boolean }) =>
      apiPatch<unknown>(`/api/admin/cashiers/${payload.id}`, {
        user_id: payload.id,
        role: payload.role,
        is_active: payload.is_active,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "cashiers"] });
      setEditing(null);
      setDeactivating(null);
      setNotice({ message: "Data kasir berhasil diperbarui.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  const createMutation = useMutation({
    mutationFn: (payload: CashierDraft) => apiPost<unknown>("/api/admin/cashiers", payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "cashiers"] });
      setFormOpen(false);
      setDraft(EMPTY_DRAFT);
      setNotice({ message: "Kasir baru berhasil dibuat.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  function openCreate() {
    setDraft(EMPTY_DRAFT);
    setFormOpen(true);
  }

  function openEdit(row: JsonRecord) {
    setEditing(row);
    setEditRole(str(pick(row, "role"), "kasir") === "admin" ? "admin" : "kasir");
  }

  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !draft.full_name.trim() ||
      !draft.email.trim() ||
      !draft.username.trim() ||
      draft.password.length < 8
    ) {
      setNotice({ message: "Lengkapi semua field; password minimal 8 karakter.", tone: "error" });
      return;
    }
    createMutation.mutate(draft);
  }

  function activeOf(row: JsonRecord): boolean {
    const value = pick(row, "is_active", "active");
    return value === undefined ? true : value === true || value === "true" || value === 1 || value === "1";
  }

  return (
    <AdminShell>
      <PageHeader
        title="Kasir"
        description="Kelola akun kasir dan hak aksesnya."
        actions={
          <button className="ds-btn ds-btn-primary" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Tambah kasir
          </button>
        }
      />

      <div className="ds-card mb-5">
        <input
          className="ds-input max-w-sm"
          placeholder="Cari nama, username, atau email..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <p className="ds-muted mt-2">{filtered.length} akun ditampilkan</p>
      </div>

      {cashiersQuery.isPending ? <TableSkeleton rows={7} cols={6} /> : null}
      {cashiersQuery.isError ? (
        <ErrorState message={errorMessage(cashiersQuery.error)} onRetry={() => void cashiersQuery.refetch()} />
      ) : null}

      {cashiersQuery.isSuccess ? (
        <div className="ds-card overflow-x-auto">
          {filtered.length === 0 ? (
            <EmptyState message="Tidak ada akun kasir yang ditampilkan." />
          ) : (
            <table className="ds-table">
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Username</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row, index) => {
                  const active = activeOf(row);
                  return (
                    <tr key={cashierId(row) || String(index)}>
                      <td className="font-medium">{str(pick(row, "full_name", "display_name", "name", "nama"), "-")}</td>
                      <td>{str(pick(row, "username"), "-")}</td>
                      <td>{str(pick(row, "email"), "-")}</td>
                      <td><StatusBadge value={str(pick(row, "role"), "-")} /></td>
                      <td><StatusBadge value={active ? "AKTIF" : "NONAKTIF"} /></td>
                      <td>
                        <div className="flex flex-wrap gap-2">
                          <button className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => openEdit(row)}>
                            <Pencil className="h-3.5 w-3.5" /> Edit
                          </button>
                          {active ? (
                            <button className="ds-btn ds-btn-danger ds-btn-sm" onClick={() => setDeactivating(row)}>
                              <UserX className="h-3.5 w-3.5" /> Nonaktifkan
                            </button>
                          ) : (
                            <button
                              className="ds-btn ds-btn-secondary ds-btn-sm"
                              disabled={updateMutation.isPending}
                              onClick={() =>
                                updateMutation.mutate({
                                  id: cashierId(row),
                                  role: str(pick(row, "role"), "kasir") === "admin" ? "admin" : "kasir",
                                  is_active: true,
                                })
                              }
                            >
                              Aktifkan
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title="Tambah kasir baru"
        footer={
          <>
            <button className="ds-btn ds-btn-secondary" onClick={() => setFormOpen(false)} disabled={createMutation.isPending}>
              Batal
            </button>
            <button type="submit" form="cashier-form" className="ds-btn ds-btn-primary" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Menyimpan..." : "Buat akun"}
            </button>
          </>
        }
      >
        <form id="cashier-form" onSubmit={handleCreate} className="ds-grid ds-grid-2">
          <Field label="Nama lengkap">
            <input className="ds-input" value={draft.full_name} onChange={(e) => setDraft({ ...draft, full_name: e.target.value })} required />
          </Field>
          <Field label="Username">
            <input className="ds-input" value={draft.username} onChange={(e) => setDraft({ ...draft, username: e.target.value })} required />
          </Field>
          <Field label="Email">
            <input type="email" className="ds-input" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} required />
          </Field>
          <Field label="Role">
            <select className="ds-select" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as CashierDraft["role"] })}>
              <option value="kasir">Kasir</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Password" hint="Minimal 8 karakter.">
              <input
                type="password"
                className="ds-input"
                value={draft.password}
                onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                minLength={8}
                required
              />
            </Field>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Edit hak akses kasir"
        maxWidth="max-w-md"
        footer={
          <>
            <button className="ds-btn ds-btn-secondary" onClick={() => setEditing(null)} disabled={updateMutation.isPending}>
              Batal
            </button>
            <button
              className="ds-btn ds-btn-primary"
              disabled={updateMutation.isPending}
              onClick={() =>
                editing &&
                updateMutation.mutate({ id: cashierId(editing), role: editRole, is_active: activeOf(editing) })
              }
            >
              {updateMutation.isPending ? "Menyimpan..." : "Simpan"}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700">
            {editing ? str(pick(editing, "full_name", "display_name", "name"), "-") : ""} ·{" "}
            <span className="ds-muted">{editing ? str(pick(editing, "username")) : ""}</span>
          </p>
          <Field label="Role">
            <select className="ds-select" value={editRole} onChange={(e) => setEditRole(e.target.value as "kasir" | "admin")}>
              <option value="kasir">Kasir</option>
              <option value="admin">Admin</option>
            </select>
          </Field>
          <CheckboxField
            label="Akun aktif"
            checked={editing ? activeOf(editing) : true}
            onChange={(checked) => {
              if (!editing) return;
              updateMutation.mutate({ id: cashierId(editing), role: editRole, is_active: checked });
            }}
            description="Nonaktifkan akun untuk mencegah login."
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deactivating)}
        title="Nonaktifkan kasir"
        message={`Nonaktifkan akun "${deactivating ? str(pick(deactivating, "full_name", "display_name", "name")) : ""}"? Akun ini tidak akan bisa login kembali.`}
        confirmLabel="Nonaktifkan"
        busy={updateMutation.isPending}
        onCancel={() => setDeactivating(null)}
        onConfirm={() =>
          deactivating &&
          updateMutation.mutate({
            id: cashierId(deactivating),
            role: str(pick(deactivating, "role"), "kasir") === "admin" ? "admin" : "kasir",
            is_active: false,
          })
        }
      />

      {notice ? <Toast message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} /> : null}
    </AdminShell>
  );
}
