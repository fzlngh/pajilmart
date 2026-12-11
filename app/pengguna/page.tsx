import RoleRedirect from "@/components/RoleRedirect";

/** Rute lama → manajemen kasir. */
export default function PenggunaRedirect() {
  return (
    <RoleRedirect
      targets={{
        admin: "/admin/cashiers",
        kasir: "/kasir/terminal",
        user: "/products",
      }}
    />
  );
}
