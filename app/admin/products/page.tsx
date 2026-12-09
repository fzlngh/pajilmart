"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { Archive, Pencil, Plus, Search } from "lucide-react";
import { apiPost, apiGet } from "@/lib/api";
import { formatRupiah } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import { parseProducts, type AdminProduct } from "@/components/admin/data";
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
  apiDelete,
  apiPatch,
  errorMessage,
} from "@/components/admin/ui";

interface ProductDraft {
  nama: string;
  harga: string;
  stok: string;
  kategori: string;
  sku: string;
  barcode: string;
  description: string;
  weight_gram: string;
  is_active: boolean;
}

const EMPTY_DRAFT: ProductDraft = {
  nama: "",
  harga: "",
  stok: "0",
  kategori: "Umum",
  sku: "",
  barcode: "",
  description: "",
  weight_gram: "0",
  is_active: true,
};

function toDraft(product: AdminProduct): ProductDraft {
  return {
    nama: product.nama,
    harga: String(product.harga),
    stok: String(product.stok),
    kategori: product.kategori,
    sku: product.sku,
    barcode: product.barcode,
    description: product.description,
    weight_gram: String(product.weight_gram),
    is_active: product.is_active,
  };
}

function toPayload(draft: ProductDraft) {
  return {
    nama: draft.nama.trim(),
    harga: Math.max(0, Math.trunc(Number(draft.harga) || 0)),
    stok: Math.trunc(Number(draft.stok) || 0),
    kategori: draft.kategori.trim() || "Umum",
    sku: draft.sku.trim() || null,
    barcode: draft.barcode.trim() || null,
    description: draft.description.trim() || null,
    weight_gram: Math.max(0, Math.trunc(Number(draft.weight_gram) || 0)),
    is_active: draft.is_active,
  };
}

export default function AdminProductsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminProduct | null>(null);
  const [draft, setDraft] = useState<ProductDraft>(EMPTY_DRAFT);
  const [archiving, setArchiving] = useState<AdminProduct | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const productsQuery = useQuery({
    queryKey: ["admin", "products"],
    queryFn: () => apiGet<unknown>("/api/products?limit=100&active=false"),
  });

  const products = parseProducts(productsQuery.data);
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return products;
    return products.filter((product) =>
      [product.nama, product.sku, product.kategori, product.barcode]
        .join(" ")
        .toLowerCase()
        .includes(term)
    );
  }, [products, search]);

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "inventory"] });
    void queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
  }

  const createMutation = useMutation({
    mutationFn: (payload: ReturnType<typeof toPayload>) => apiPost<unknown>("/api/products", payload),
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
      setDraft(EMPTY_DRAFT);
      setNotice({ message: "Produk berhasil ditambahkan.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: number | string; payload: ReturnType<typeof toPayload> }) =>
      apiPatch<unknown>(`/api/products/${id}`, payload),
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
      setEditing(null);
      setNotice({ message: "Produk berhasil diperbarui.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: number | string) => apiDelete<unknown>(`/api/products/${id}`),
    onSuccess: () => {
      invalidate();
      setArchiving(null);
      setNotice({ message: "Produk berhasil diarsipkan.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  function openCreate() {
    setEditing(null);
    setDraft(EMPTY_DRAFT);
    setFormOpen(true);
  }

  function openEdit(product: AdminProduct) {
    setEditing(product);
    setDraft(toDraft(product));
    setFormOpen(true);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.nama.trim() || !(Number(draft.harga) > 0)) {
      setNotice({ message: "Nama dan harga wajib diisi dengan benar.", tone: "error" });
      return;
    }
    const payload = toPayload(draft);
    if (editing) updateMutation.mutate({ id: editing.id, payload });
    else createMutation.mutate(payload);
  }

  const saving = createMutation.isPending || updateMutation.isPending;

  return (
    <AdminShell>
      <PageHeader
        title="Produk"
        description="Kelola katalog produk, harga, stok, dan statusnya."
        actions={
          <button className="ds-btn ds-btn-primary" onClick={openCreate}>
            <Plus className="h-4 w-4" /> Tambah produk
          </button>
        }
      />

      <div className="ds-card mb-5">
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            className="ds-input pl-9"
            placeholder="Cari nama, SKU, atau kategori..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <p className="ds-muted mt-2">
          {filtered.length} dari {products.length} produk · termasuk produk nonaktif
        </p>
      </div>

      {productsQuery.isPending ? <TableSkeleton rows={8} cols={8} /> : null}
      {productsQuery.isError ? (
        <ErrorState message={errorMessage(productsQuery.error)} onRetry={() => void productsQuery.refetch()} />
      ) : null}

      {productsQuery.isSuccess ? (
        <div className="ds-card overflow-x-auto">
          {filtered.length === 0 ? (
            <EmptyState message="Tidak ada produk yang cocok dengan pencarian." />
          ) : (
            <table className="ds-table">
              <thead>
                <tr>
                  <th>Foto</th>
                  <th>Nama</th>
                  <th>SKU</th>
                  <th>Kategori</th>
                  <th>Harga</th>
                  <th>Stok</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((product) => (
                  <tr key={product.id}>
                    <td>
                      {product.foto_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={product.foto_url}
                          alt={product.nama}
                          className="h-10 w-10 rounded-lg object-cover"
                        />
                      ) : (
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-xs font-bold text-slate-400">
                          {product.nama.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </td>
                    <td className="font-medium">{product.nama}</td>
                    <td className="ds-muted">{product.sku || "-"}</td>
                    <td>{product.kategori}</td>
                    <td className="whitespace-nowrap">{formatRupiah(product.harga)}</td>
                    <td>
                      <span className={product.stok <= product.min_stock ? "font-semibold text-amber-600" : ""}>
                        {product.stok}
                      </span>
                    </td>
                    <td><StatusBadge value={product.is_active ? "AKTIF" : "NONAKTIF"} /></td>
                    <td>
                      <div className="flex gap-2">
                        <button className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => openEdit(product)}>
                          <Pencil className="h-3.5 w-3.5" /> Edit
                        </button>
                        <button className="ds-btn ds-btn-danger ds-btn-sm" onClick={() => setArchiving(product)}>
                          <Archive className="h-3.5 w-3.5" /> Arsipkan
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : null}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit produk: ${editing.nama}` : "Tambah produk baru"}
        footer={
          <>
            <button className="ds-btn ds-btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              Batal
            </button>
            <button
              type="submit"
              form="product-form"
              className="ds-btn ds-btn-primary"
              disabled={saving}
            >
              {saving ? "Menyimpan..." : "Simpan"}
            </button>
          </>
        }
      >
        <form id="product-form" onSubmit={handleSubmit} className="ds-grid ds-grid-2">
          <Field label="Nama produk">
            <input className="ds-input" value={draft.nama} onChange={(e) => setDraft({ ...draft, nama: e.target.value })} required />
          </Field>
          <Field label="Kategori">
            <input className="ds-input" value={draft.kategori} onChange={(e) => setDraft({ ...draft, kategori: e.target.value })} />
          </Field>
          <Field label="Harga (Rp)">
            <input type="number" min={0} step={1} className="ds-input" value={draft.harga} onChange={(e) => setDraft({ ...draft, harga: e.target.value })} required />
          </Field>
          <Field label="Stok">
            <input type="number" step={1} className="ds-input" value={draft.stok} onChange={(e) => setDraft({ ...draft, stok: e.target.value })} />
          </Field>
          <Field label="SKU">
            <input className="ds-input" value={draft.sku} onChange={(e) => setDraft({ ...draft, sku: e.target.value })} />
          </Field>
          <Field label="Barcode">
            <input className="ds-input" value={draft.barcode} onChange={(e) => setDraft({ ...draft, barcode: e.target.value })} />
          </Field>
          <Field label="Berat (gram)">
            <input type="number" min={0} step={1} className="ds-input" value={draft.weight_gram} onChange={(e) => setDraft({ ...draft, weight_gram: e.target.value })} />
          </Field>
          <div className="flex items-end">
            <CheckboxField
              label="Produk aktif"
              description="Produk nonaktif tetap tersimpan tetapi tidak dijual."
              checked={draft.is_active}
              onChange={(checked) => setDraft({ ...draft, is_active: checked })}
            />
          </div>
          <div className="sm:col-span-2">
            <Field label="Deskripsi">
              <textarea
                className="ds-textarea"
                rows={3}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </Field>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(archiving)}
        title="Arsipkan produk"
        message={`Arsipkan "${archiving?.nama ?? ""}"? Produk tidak akan tampil di katalog aktif.`}
        confirmLabel="Arsipkan"
        busy={archiveMutation.isPending}
        onCancel={() => setArchiving(null)}
        onConfirm={() => archiving && archiveMutation.mutate(archiving.id)}
      />

      {notice ? <Toast message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} /> : null}
    </AdminShell>
  );
}
