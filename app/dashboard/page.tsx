import RoleRedirect from "@/components/RoleRedirect";

export default function DashboardPage() {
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
