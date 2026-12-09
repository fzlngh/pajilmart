import RoleRedirect from "@/components/RoleRedirect";

/** Rute lama → riwayat sesuai peran. */
export default function RiwayatRedirect() {
  return (
    <RoleRedirect
      targets={{
        admin: "/admin/orders",
        kasir: "/pos/transactions",
        user: "/orders",
      }}
    />
  );
}
