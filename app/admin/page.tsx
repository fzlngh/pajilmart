import RoleRedirect from "@/components/RoleRedirect";

export default function AdminEntryPage() {
  return (
    <RoleRedirect
      targets={{
        admin: "/admin/dashboard",
        kasir: "/kasir/terminal",
        user: "/products",
      }}
    />
  );
}
