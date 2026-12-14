import RoleRedirect from "@/components/RoleRedirect";

/** Rute lama → pesanan admin. */
export default function PesananMasukRedirect() {
  return (
    <RoleRedirect
      targets={{
        admin: "/admin/orders",
        kasir: "/kasir/pengiriman",
        user: "/orders",
      }}
    />
  );
}
