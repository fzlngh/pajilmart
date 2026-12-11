import RoleRedirect from "@/components/RoleRedirect";

export default function CashierEntryPage() {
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
