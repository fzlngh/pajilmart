"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { ArrowDownUp, PackageCheck } from "lucide-react";
import { apiGet, apiPost } from "@/lib/api";
import { formatDate } from "@/lib/calculations";
import AdminShell from "@/components/admin/AdminShell";
import {
  asRecord,
  extractList,
  num,
  parseProducts,
  pick,
  str,
  type JsonRecord,
} from "@/components/admin/data";
import {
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

interface InventoryItem {
  productId: number;
  name: string;
  onHand: number;
  reserved: number;
  available: number;
  minStock: number;
  updatedAt: string | null;
}

export default function AdminInventoryPage() {
  const queryClient = useQueryClient();
  const [lowOnly, setLowOnly] = useState(false);
  const [adjusting, setAdjusting] = useState<InventoryItem | null>(null);
  const [productId, setProductId] = useState("");
  const [changeAmount, setChangeAmount] = useState("");
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<{ message: string; tone: "success" | "error" } | null>(null);

  const productsQuery = useQuery({
    queryKey: ["admin", "products"],
    queryFn: () => apiGet<unknown>("/api/products?limit=100&active=false"),
  });
  const products = parseProducts(productsQuery.data);
  const nameById = useMemo(() => {
    const map = new Map<number, string>();
    products.forEach((product) => map.set(Number(product.id), product.nama));
    return map;
  }, [products]);
  const minById = useMemo(() => {
    const map = new Map<number, number>();
    products.forEach((product) => map.set(Number(product.id), product.min_stock));
    return map;
  }, [products]);

  const inventoryQuery = useQuery({
    queryKey: ["admin", "inventory", lowOnly],
    queryFn: () =>
      apiGet<unknown>(`/api/admin/inventory${lowOnly ? "?low_only=true" : ""}`),
  });

  const items: InventoryItem[] = extractList(inventoryQuery.data, "inventory", "items", "rows").map((row: JsonRecord) => {
    const product = asRecord(pick(row, "product", "products"));
    const productId = num(pick(row, "product_id", "productId", "id"), 0);
    const onHand = num(pick(row, "on_hand", "onHand", "stock", "stok"), 0);
    const reserved = num(pick(row, "reserved", "reserved_stock"), 0);
    return {
      productId,
      name: str(pick(row, "nama", "name", "product_name")) ||
        str(pick(product, "nama", "name"), nameById.get(productId) ?? `Produk #${productId}`),
      onHand,
      reserved,
      available: num(pick(row, "available", "available_stock"), onHand - reserved),
      minStock: num(pick(row, "min_stock", "minStock", "minimum_stock"), minById.get(productId) ?? 0),
      updatedAt: str(pick(row, "updated_at", "updatedAt")) || null,
    };
  });

  // The server supports low_only; filter locally too so the toggle works even
  // if the endpoint ignores the query parameter.
  const visibleItems = lowOnly ? items.filter((item) => item.available <= item.minStock) : items;

  const adjustMutation = useMutation({
    mutationFn: (payload: { product_id: number; change_amount: number; reason: string }) =>
      apiPost<unknown>("/api/admin/stock/adjust", payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "products"] });
      void queryClient.invalidateQueries({ queryKey: ["admin", "reports"] });
      setAdjusting(null);
      setNotice({ message: "Penyesuaian stok berhasil disimpan.", tone: "success" });
    },
    onError: (error) => setNotice({ message: errorMessage(error), tone: "error" }),
  });

  function openAdjust(item: InventoryItem) {
    setAdjusting(item);
    setProductId(String(item.productId));
    setChangeAmount("");
    setReason("");
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const amount = Number(changeAmount);
    if (!productId || !Number.isInteger(amount) || amount === 0) {
      setNotice({ message: "Pilih produk dan masukkan jumlah perubahan (bukan nol).", tone: "error" });
      return;
    }
    adjustMutation.mutate({
      product_id: Number(productId),
      change_amount: amount,
      reason: reason.trim() || "Penyesuaian manual oleh admin",
    });
  }

  return (
    <AdminShell>
      <PageHeader
        title="Inventaris"
        description="Pantau stok tersedia, stok dipesan, dan ambang batas minimum."
      />

      <div className="ds-card mb-5">
        <div className="ds-section">
          <CheckboxField
            label="Hanya stok menipis"
            description="Tampilkan produk dengan stok tersedia di bawah ambang minimum."
            checked={lowOnly}
            onChange={setLowOnly}
          />
          <span className="ds-muted">{visibleItems.length} produk tercatat</span>
        </div>
      </div>

      {inventoryQuery.isPending ? <TableSkeleton rows={8} cols={7} /> : null}
      {inventoryQuery.isError ? (
        <ErrorState message={errorMessage(inventoryQuery.error)} onRetry={() => void inventoryQuery.refetch()} />
      ) : null}

      {inventoryQuery.isSuccess ? (
        <div className="ds-card overflow-x-auto">
          {visibleItems.length === 0 ? (
            <EmptyState message="Tidak ada data inventaris yang ditampilkan." />
          ) : (
            <table className="ds-table">
              <thead>
                <tr>
                  <th>Produk</th>
                  <th>On hand</th>
                  <th>Reserved</th>
                  <th>Tersedia</th>
                  <th>Min. stok</th>
                  <th>Status</th>
                  <th>Diperbarui</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {visibleItems.map((item) => {
                  const low = item.available <= item.minStock;
                  return (
                    <tr key={item.productId}>
                      <td className="font-medium">{item.name}</td>
                      <td>{item.onHand}</td>
                      <td>{item.reserved}</td>
                      <td className={low ? "font-semibold text-amber-600" : "font-semibold"}>{item.available}</td>
                      <td>{item.minStock}</td>
                      <td><StatusBadge value={low ? "LOW STOCK" : "AMAN"} /></td>
                      <td className="ds-muted whitespace-nowrap">
                        {item.updatedAt ? formatDate(item.updatedAt) : "-"}
                      </td>
                      <td>
                        <button className="ds-btn ds-btn-secondary ds-btn-sm" onClick={() => openAdjust(item)}>
                          <ArrowDownUp className="h-3.5 w-3.5" /> Sesuaikan stok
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

      <Modal
        open={Boolean(adjusting)}
        onClose={() => setAdjusting(null)}
        title="Sesuaikan stok"
        footer={
          <>
            <button className="ds-btn ds-btn-secondary" onClick={() => setAdjusting(null)} disabled={adjustMutation.isPending}>
              Batal
            </button>
            <button type="submit" form="adjust-form" className="ds-btn ds-btn-primary" disabled={adjustMutation.isPending}>
              {adjustMutation.isPending ? "Menyimpan..." : "Simpan penyesuaian"}
            </button>
          </>
        }
      >
        <form id="adjust-form" onSubmit={handleSubmit} className="space-y-4">
          {adjusting ? (
            <div className="flex items-center gap-2 rounded-lg bg-blue-50 p-3 text-sm text-blue-800">
              <PackageCheck className="h-4 w-4" />
              {adjusting.name} · tersedia {adjusting.available} unit
            </div>
          ) : null}
          <Field label="Produk">
            <select className="ds-select" value={productId} onChange={(e) => setProductId(e.target.value)} required>
              <option value="">Pilih produk</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>{product.nama}</option>
              ))}
              {productId && !products.some((product) => String(product.id) === productId) ? (
                <option value={productId}>Produk #{productId}</option>
              ) : null}
            </select>
          </Field>
          <Field label="Perubahan stok" hint="Gunakan angka positif untuk menambah dan negatif untuk mengurangi.">
            <input
              type="number"
              step={1}
              className="ds-input"
              placeholder="Contoh: +10 atau -3"
              value={changeAmount}
              onChange={(e) => setChangeAmount(e.target.value)}
              required
            />
          </Field>
          <Field label="Alasan">
            <textarea
              className="ds-textarea"
              rows={3}
              placeholder="Contoh: stok opname, barang rusak, koreksi input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </form>
      </Modal>

      {notice ? <Toast message={notice.message} tone={notice.tone} onClose={() => setNotice(null)} /> : null}
    </AdminShell>
  );
}
