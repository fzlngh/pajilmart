import RoleRedirect from "@/components/RoleRedirect";

/** Rute lama → terminal POS. */
export default function TransaksiRedirect() {
  return (
    <RoleRedirect
      targets={{
        admin: "/pos/terminal",
        kasir: "/pos/terminal",
        user: "/products",
      }}
    />
  );
}
