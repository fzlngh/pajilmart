import RoleRedirect from "@/components/RoleRedirect";

/** Rute lama → katalog sesuai peran. */
export default function ProdukRedirect() {
  return (
    <RoleRedirect
      targets={{
        admin: "/admin/products",
        kasir: "/pos/terminal",
        user: "/products",
      }}
    />
  );
}
