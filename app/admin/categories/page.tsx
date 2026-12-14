"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowLeft, Plus } from "lucide-react";
import AdminShell from "@/components/admin/AdminShell";
import { asArray, asRecord, bool, pick, str } from "@/components/admin/data";
import { EmptyState, ErrorState, Field, PageHeader, TableSkeleton, apiPatch, errorMessage } from "@/components/admin/ui";
import { apiGet, apiPost } from "@/lib/api";
import type { AdminCategory } from "@/lib/types";

const CATEGORIES_KEY = ["admin", "categories"] as const;

function categorySlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
}

export default function AdminCategoriesPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const categoriesQuery = useQuery({
    queryKey: CATEGORIES_KEY,
    queryFn: () => apiGet<unknown>("/api/categories?active=false"),
  });
  const categories = asArray(pick(asRecord(categoriesQuery.data), "items")).map(
    (category): AdminCategory => ({
      id: str(category.id),
      name: str(category.name),
      slug: str(category.slug),
      description: typeof category.description === "string" ? category.description : null,
      parent_id: typeof category.parent_id === "string" ? category.parent_id : null,
      is_active: bool(category.is_active),
      created_at: str(category.created_at),
    })
  );

  const createMutation = useMutation({
    mutationFn: () => {
      const cleanName = name.trim();
      const slug = categorySlug(cleanName);
      if (!slug) throw new Error("Masukkan nama kategori yang berisi huruf atau angka.");
      return apiPost<unknown>("/api/categories", {
        name: cleanName,
        slug,
        description: description.trim() || null,
        is_active: true,
      });
    },
    onSuccess: () => {
      setName("");
      setDescription("");
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY });
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const activeMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiPatch<unknown>(`/api/categories/${id}`, { is_active: isActive }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY });
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    createMutation.mutate();
  }

  return (
    <AdminShell>
      <PageHeader
        title="Kategori produk"
        description="Tambahkan kategori di panel ini, lalu pilih dari dropdown saat mengelola produk."
        actions={
          <Link href="/admin/products" className="ds-btn ds-btn-secondary ds-btn-sm">
            <ArrowLeft className="h-4 w-4" /> Kembali ke produk
          </Link>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <form className="ds-card space-y-4" onSubmit={submit}>
          <h2 className="ds-title text-lg">Tambah kategori</h2>
          <Field label="Nama kategori">
            <input
              className="ds-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              required
            />
          </Field>
          <p className="ds-muted -mt-2 text-xs">
            Slug dibuat otomatis: {categorySlug(name) || "nama-kategori"}
          </p>
          <Field label="Deskripsi (opsional)">
            <textarea
              className="ds-textarea"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
            />
          </Field>
          {formError ? <p role="alert" className="text-sm text-red-700">{formError}</p> : null}
          <button type="submit" className="ds-btn ds-btn-primary" disabled={createMutation.isPending}>
            <Plus className="h-4 w-4" />
            {createMutation.isPending ? "Menyimpan..." : "Tambah kategori"}
          </button>
        </form>

        <section className="ds-card">
          <h2 className="ds-title mb-4 text-lg">Daftar kategori</h2>
          {categoriesQuery.isPending ? <TableSkeleton rows={5} cols={3} /> : null}
          {categoriesQuery.isError ? (
            <ErrorState
              message={errorMessage(categoriesQuery.error)}
              onRetry={() => void categoriesQuery.refetch()}
            />
          ) : null}
          {categoriesQuery.isSuccess && categories.length === 0 ? (
            <EmptyState message="Belum ada kategori. Tambahkan kategori melalui form." />
          ) : null}
          {categoriesQuery.isSuccess && categories.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="ds-table">
                <thead>
                  <tr><th>Nama</th><th>Slug</th><th>Status</th><th>Aksi</th></tr>
                </thead>
                <tbody>
                  {categories.map((category) => (
                    <tr key={category.id}>
                      <td className="font-medium">{category.name}</td>
                      <td className="ds-muted">{category.slug}</td>
                      <td>{category.is_active ? "Aktif" : "Nonaktif"}</td>
                      <td>
                        {category.is_active ? (
                          <button
                            type="button"
                            className="ds-btn ds-btn-danger ds-btn-sm"
                            onClick={() => activeMutation.mutate({ id: category.id, isActive: false })}
                            disabled={activeMutation.isPending}
                          >
                            <Archive className="h-3.5 w-3.5" /> Arsipkan
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="ds-btn ds-btn-secondary ds-btn-sm"
                            onClick={() => activeMutation.mutate({ id: category.id, isActive: true })}
                            disabled={activeMutation.isPending}
                          >
                            Aktifkan kembali
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </div>
    </AdminShell>
  );
}
