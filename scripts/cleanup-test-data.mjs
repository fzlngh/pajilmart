// One-off cleanup for accounts/orders created by the API smoke tests.
import { createClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });

const patterns = ["@pajilatest.com"];

const { data: list, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (error) throw error;

const targets = list.users.filter((u) => patterns.some((p) => u.email?.endsWith(p)));
console.log("test users:", targets.map((u) => u.email));

const ids = targets.map((u) => u.id);
if (ids.length) {
  const { data: orders } = await admin.from("orders").select("id").in("customer_id", ids);
  const orderIds = (orders ?? []).map((o) => o.id);
  if (orderIds.length) {
    await admin.from("refunds").delete().in("order_id", orderIds);
    await admin.from("orders").delete().in("id", orderIds);
  }
  const { data: sessions } = await admin
    .from("cashier_sessions")
    .select("id")
    .in("cashier_id", ids);
  const sessionIds = (sessions ?? []).map((s) => s.id);
  if (sessionIds.length) {
    await admin.from("cash_movements").delete().in("session_id", sessionIds);
    await admin.from("cashier_sessions").delete().in("id", sessionIds);
  }
  for (const id of ids) {
    await admin.auth.admin.deleteUser(id).catch(() => {});
  }
}

// Remove coupons created by the smoke test (codes are prefixed with "IT").
const { data: testCoupons } = await admin.from("coupons").select("id, code").like("code", "IT%");
if (testCoupons?.length) {
  await admin
    .from("coupons")
    .delete()
    .in(
      "id",
      testCoupons.map((c) => c.id)
    );
  console.log("removed test coupons:", testCoupons.map((c) => c.code));
}

// Remove orphaned test profiles whose auth user is already gone.
const { data: authUsers } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
const authIds = new Set((authUsers?.users ?? []).map((u) => u.id));
const { data: orphanProfiles } = await admin
  .from("profiles")
  .select("id, username")
  .like("username", "it%");
for (const profile of orphanProfiles ?? []) {
  if (!authIds.has(profile.id)) {
    await admin.from("profiles").delete().eq("id", profile.id);
    console.log("removed orphan profile:", profile.username);
  }
}

const { data: leftover } = await admin
  .from("profiles")
  .select("id, username, role, is_active")
  .order("created_at");
console.log("profiles left:", leftover);
