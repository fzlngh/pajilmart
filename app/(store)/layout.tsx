import type { ReactNode } from "react";
import StoreGuard from "@/components/store/StoreGuard";

/**
 * Layout area toko. Semua halaman customer berada di route group ini dan
 * dilindungi dari akses admin/kasir (dialihkan ke area kerjanya).
 */
export default function StoreLayout({ children }: { children: ReactNode }) {
  return <StoreGuard>{children}</StoreGuard>;
}
