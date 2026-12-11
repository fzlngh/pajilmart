import RoleRedirect from "@/components/RoleRedirect";

/** Rute lama → terminal POS. */
export default function TransaksiRedirect() {
  return (
    <RoleRedirect
      targets={{
        admin: "/kasir/terminal",
        kasir: "/kasir/terminal",
        user: "/products",
      }}
    />
  );
}
