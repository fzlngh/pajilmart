import RoleRedirect from "@/components/RoleRedirect";

export default function DashboardPage() {
  return (
    <RoleRedirect
      targets={{
        admin: "/admin/dashboard",
        kasir: "/pos/terminal",
        user: "/products",
      }}
    />
  );
}
