"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { Archive, ImagePlus, Pencil, Plus, Search, X } from "lucide-react";
import { apiPost, apiGet } from "@/lib/api";
import { formatRupiah } from "@/lib/calculations";
import { supabase } from "@/lib/supabase";
import AdminShell from "@/components/admin/AdminShell";
import { parseProducts, type AdminProduct } from "@/components/admin/data";
import { asArray, asRecord, pick, str } from "@/components/admin/data";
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
import type { AdminCategory } from "@/lib/types";

interface ProductDraft {
  nama: string;
  harga: string;
  stok: string;
  kategori: string;
  category_id: string;
  foto_url: string;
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
  category_id: "",
  foto_url: "",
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
    category_id: product.category_id ?? "",
    foto_url: product.foto_url ?? "",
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
    category_id: draft.category_id || null,
    foto_url: draft.foto_url.trim() || null,
    sku: draft.sku.trim() || null,
    barcode: draft.barcode.trim() || null,
    description: draft.description.trim() || null,
    weight_gram: Math.max(0, Math.trunc(Number(draft.weight_gram) || 0)),
    is_active: draft.is_active,
  };
}

const PHOTO_MAX_SIZE = 5 * 1024 * 1024;
const PHOTO_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

async function uploadProductPhoto(file: File): Promise<{ path: string; url: string }> {
  const extension = file.type === "image/jpeg"
    ? "jpg"
    : file.type === "image/png"
      ? "png"
      : file.type === "image/webp"
        ? "webp"
        : "gif";
  const path = `products/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from("produk-foto").upload(path, file, {
    cacheControl: "3600",
    contentType: file.type,
    upsert: false,
  });
  if (error) throw new Error(`Gagal mengunggah foto: ${error.message}`);

  const { data } = supabase.storage.from("produk-foto").getPublicUrl(path);
  return { path, url: data.publicUrl };
}

export default function AdminProductsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminProduct | null>(null);
  const [draft, setDraft] = useState<ProductDraft>(EMPTY_DRAFT);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [archiving, setArchiving] = useState<AdminProduct | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const productsQuery = useQuery({
    queryKey: ["admin", "products"],
    queryFn: () => apiGet<unknown>("/api/products?limit=100&active=false"),
  });
  const categoriesQuery = useQuery({
    queryKey: ["admin", "categories"],
    queryFn: () => apiGet<unknown>("/api/categories?active=false"),
  });

  const products = parseProducts(productsQuery.data);
  const categories = asArray(pick(asRecord(categoriesQuery.data), "items")).map(
    (category): Pick<AdminCategory, "id" | "name" | "is_active"> => ({
      id: str(category.id),
      name: str(category.name),
      is_active: category.is_active === true,
    })
  );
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
    mutationFn: async ({
      payload,
      selectedPhoto,
    }: {
      payload: ReturnType<typeof toPayload>;
      selectedPhoto: File | null;
    }) => {
      let uploadedPath: string | null = null;
      try {
        const photo = selectedPhoto ? await uploadProductPhoto(selectedPhoto) : null;
        uploadedPath = photo?.path ?? null;
        return await apiPost<unknown>("/api/products", {
          ...payload,
          foto_url: photo?.url ?? payload.foto_url,
        });
      } catch (error) {
        if (uploadedPath) {
          const { error: cleanupError } = await supabase.storage
            .from("produk-foto")
            .remove([uploadedPath]);
          if (cleanupError) {
            throw new Error(
              `${errorMessage(error)} Foto gagal dibersihkan dari penyimpanan: ${cleanupError.message}`
            );
          }
        }
        throw error;
      }
    },
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
      setDraft(EMPTY_DRAFT);
      setPhotoFile(null);
      setPhotoPreview(null);
      setPhotoError(null);
      setNotice({ message: "Produk berhasil ditambahkan.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
      selectedPhoto,
    }: {
      id: number | string;
      payload: ReturnType<typeof toPayload>;
      selectedPhoto: File | null;
    }) => {
      let uploadedPath: string | null = null;
      try {
        const photo = selectedPhoto ? await uploadProductPhoto(selectedPhoto) : null;
        uploadedPath = photo?.path ?? null;
        return await apiPatch<unknown>(`/api/products/${id}`, {
          ...payload,
          foto_url: photo?.url ?? payload.foto_url,
        });
      } catch (error) {
        if (uploadedPath) {
          const { error: cleanupError } = await supabase.storage
            .from("produk-foto")
            .remove([uploadedPath]);
          if (cleanupError) {
            throw new Error(
              `${errorMessage(error)} Foto gagal dibersihkan dari penyimpanan: ${cleanupError.message}`
            );
          }
        }
        throw error;
      }
    },
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
      setEditing(null);
      setPhotoFile(null);
      setPhotoPreview(null);
      setPhotoError(null);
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

  useEffect(() => {
    return () => {
      if (photoPreview?.startsWith("blob:")) URL.revokeObjectURL(photoPreview);
    };
  }, [photoPreview]);

  function resetPhoto() {
    setPhotoFile(null);
    setPhotoPreview(null);
    setPhotoError(null);
  }

  function openCreate() {
    setEditing(null);
    setDraft(EMPTY_DRAFT);
    resetPhoto();
    setFormOpen(true);
  }

  function openEdit(product: AdminProduct) {
    setEditing(product);
    const productDraft = toDraft(product);
    const matchingCategory = categories.find(
      (category) => category.name.toLowerCase() === product.kategori.toLowerCase()
    );
    if (!productDraft.category_id && matchingCategory) {
      productDraft.category_id = matchingCategory.id;
    }
    setDraft(productDraft);
    resetPhoto();
    setFormOpen(true);
  }

  function handlePhotoChange(file: File | undefined) {
    if (!file) return;
    if (!PHOTO_TYPES.has(file.type)) {
      setPhotoError("Format foto harus JPEG, PNG, WebP, atau GIF.");
      return;
    }
    if (file.size > PHOTO_MAX_SIZE) {
      setPhotoError("Ukuran foto maksimal 5 MB.");
      return;
    }
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setPhotoError(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (photoError) return;
    if (!draft.nama.trim() || !(Number(draft.harga) > 0) || !draft.category_id) {
      setNotice({ message: "Nama, kategori, dan harga wajib diisi dengan benar.", tone: "error" });
      return;
    }
    const payload = toPayload(draft);
    if (editing) updateMutation.mutate({ id: editing.id, payload, selectedPhoto: photoFile });
    else createMutation.mutate({ payload, selectedPhoto: photoFile });
  }

  const saving = createMutation.isPending || updateMutation.isPending;

  return (
    <AdminShell>
      <PageHeader
        title="Produk"
        description="Kelola katalog produk, harga, stok, dan statusnya."
        actions={
          <>
            <Link href="/admin/categories" className="ds-btn ds-btn-secondary">
              Kelola kategori
            </Link>
            <button className="ds-btn ds-btn-primary" onClick={openCreate}>
              <Plus className="h-4 w-4" /> Tambah produk
            </button>
          </>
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
              disabled={saving || !categoriesQuery.isSuccess || categories.length === 0}
            >
              {saving ? (photoFile ? "Mengunggah dan menyimpan..." : "Menyimpan...") : "Simpan"}
            </button>
          </>
        }
      >
        <form id="product-form" onSubmit={handleSubmit} className="ds-grid ds-grid-2">
          <div className="sm:col-span-2">
            <Field label="Foto produk">
              <div className="flex flex-wrap items-center gap-4">
                {photoPreview || draft.foto_url ? (
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photoPreview ?? draft.foto_url}
                      alt="Pratinjau foto produk"
                      className="h-24 w-24 rounded-xl border border-slate-200 object-cover"
                    />
                    <button
                      type="button"
                      className="absolute -right-2 -top-2 rounded-full bg-white p-1 text-slate-600 shadow"
                      aria-label="Hapus foto produk"
                      onClick={() => {
                        resetPhoto();
                        setDraft((current) => ({ ...current, foto_url: "" }));
                      }}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex h-24 w-24 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                    <ImagePlus className="h-7 w-7" />
                  </div>
                )}
                <div>
                  <input
                    id="product-photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="sr-only"
                    onChange={(event) => {
                      handlePhotoChange(event.target.files?.[0]);
                      event.currentTarget.value = "";
                    }}
                  />
                  <label htmlFor="product-photo" className="ds-btn ds-btn-secondary ds-btn-sm cursor-pointer">
                    <ImagePlus className="h-4 w-4" />
                    {photoPreview || draft.foto_url ? "Ganti foto" : "Pilih foto"}
                  </label>
                  <p className="ds-muted mt-2 text-xs">JPEG, PNG, WebP, atau GIF · maksimal 5 MB.</p>
                  {photoError ? <p role="alert" className="mt-1 text-sm text-red-600">{photoError}</p> : null}
                </div>
              </div>
            </Field>
          </div>
          <Field label="Nama produk">
            <input className="ds-input" value={draft.nama} onChange={(e) => setDraft({ ...draft, nama: e.target.value })} required />
          </Field>
          <Field label="Kategori">
            <select
              className="ds-select"
              value={draft.category_id}
              onChange={(event) => {
                const category = categories.find((item) => item.id === event.target.value);
                setDraft({
                  ...draft,
                  category_id: event.target.value,
                  kategori: category?.name ?? draft.kategori,
                });
              }}
              disabled={categoriesQuery.isLoading || categoriesQuery.isError}
              required
            >
              <option value="">Pilih kategori</option>
              {categories.filter((category) => category.is_active).map((category) => (
                <option key={category.id} value={category.id}>{category.name}</option>
              ))}
              {categories.filter((category) => !category.is_active && category.id === draft.category_id).map((category) => (
                <option key={category.id} value={category.id} disabled>{category.name} (nonaktif)</option>
              ))}
            </select>
            {categoriesQuery.isError ? (
              <p role="alert" className="mt-1 text-sm text-red-700">
                Gagal memuat kategori. {errorMessage(categoriesQuery.error)}
              </p>
            ) : categories.length === 0 && !categoriesQuery.isLoading ? (
              <p className="ds-muted mt-1 text-xs">
                Belum ada kategori aktif. <Link className="font-semibold underline" href="/admin/categories">Tambah kategori</Link>
              </p>
            ) : null}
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
