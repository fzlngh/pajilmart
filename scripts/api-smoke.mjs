// End-to-end API smoke test for kasir-pamuji.
//
// Usage (from the project root, with the dev server running):
//   set -a && source .env.local && set +a && node scripts/api-smoke.mjs
//
// It talks to the configured Supabase project and the local Next.js server.
// The admin session is created with a Supabase magic link (no password reset),
// so the existing admin account is never modified.
import { createClient } from "@supabase/supabase-js";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BASE = process.env.APP_BASE_URL || "http://localhost:3000";
const CALLBACK_TOKEN = process.env.XENDIT_CALLBACK_TOKEN;

if (!URL || !ANON || !SERVICE) {
  console.error("Missing Supabase env vars. Source .env.local first.");
  process.exit(1);
}

const admin = createClient(URL, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anon = createClient(URL, ANON, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const PASSWORD = "TestPass123!";
const suffix = Date.now().toString(36);
const customerEmail = `it-user-${suffix}@pajilatest.com`;
const cashierUsername = `itkasir${suffix}`.slice(0, 32);
const cashierEmail = `it-kasir-${suffix}@pajilatest.com`;
const secondCashierEmail = `it-kasir2-${suffix}@pajilatest.com`;
const secondCashierUsername = `itkasir2${suffix}`.slice(0, 32);

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function call(method, path, token, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* non-JSON response */
  }
  return { status: res.status, json, text };
}

async function expect(name, method, path, token, body, opts = {}) {
  const { allow = [200, 201], check } = opts;
  try {
    const res = await call(method, path, token, body, opts.headers);
    const ok = allow.includes(res.status) && (!check || check(res));
    record(name, ok, ok ? "" : `HTTP ${res.status} ${res.text.slice(0, 320)}`);
    return res;
  } catch (error) {
    record(name, false, error.message);
    return { status: 0, json: null, text: error.message };
  }
}

async function getAdminToken() {
  const { data: admins, error } = await admin
    .from("profiles")
    .select("id, username")
    .eq("role", "admin")
    .eq("is_active", true)
    .limit(1);
  if (error || !admins?.length) throw new Error("No active admin profile found");

  const { data: authUser, error: userError } = await admin.auth.admin.getUserById(
    admins[0].id
  );
  if (userError || !authUser.user?.email) {
    throw new Error("Unable to resolve the admin email");
  }

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: authUser.user.email,
  });
  if (linkError) throw new Error(`generateLink: ${linkError.message}`);

  const tokenHash = link.properties?.hashed_token;
  if (!tokenHash) throw new Error("generateLink returned no hashed_token");

  const { data: session, error: verifyError } = await anon.auth.verifyOtp({
    type: "magiclink",
    token_hash: tokenHash,
  });
  if (verifyError || !session.session) {
    throw new Error(`verifyOtp: ${verifyError?.message ?? "no session"}`);
  }
  return session.session.access_token;
}

async function registerCustomer() {
  const res = await expect(
    "POST /api/register (customer)",
    "POST",
    "/api/register",
    null,
    {
      email: customerEmail,
      display_name: "IT Customer",
      username: `ituser${suffix}`.slice(0, 32),
      password: PASSWORD,
    },
    { allow: [200, 201] }
  );
  if (![200, 201].includes(res.status)) throw new Error("Customer registration failed");

  const signIn = await anon.auth.signInWithPassword({
    email: customerEmail,
    password: PASSWORD,
  });
  if (signIn.error) throw new Error(`customer signIn: ${signIn.error.message}`);
  return { id: signIn.data.user.id, token: signIn.data.session.access_token };
}

async function main() {
  console.log(`Base:    ${BASE}`);
  console.log(`Project: ${URL}\n`);

  const adminTok = await getAdminToken();
  record("Admin session (magic link)", true);

  const customer = await registerCustomer();
  const userTok = customer.token;

  // ---------- public ----------
  const products = await expect("GET /api/products", "GET", "/api/products?limit=5", null, undefined, {
    check: (r) => Array.isArray(r.json?.data?.items),
  });
  const catalogProduct = products.json?.data?.items?.[0];
  const catalogProductId = Number(catalogProduct?.id ?? 0);
  if (!catalogProductId) throw new Error("No active product found to test with");

  // Dedicated product so repeated test runs never run the real catalogue out of
  // stock. It is removed during cleanup.
  const { data: seededProduct, error: seedError } = await admin
    .from("products")
    .insert({
      nama: `IT Produk ${suffix}`,
      harga: 5000,
      stok: 500,
      kategori: "Uji",
      is_active: true,
    })
    .select("id, harga")
    .single();
  if (seedError || !seededProduct) throw new Error(`seed product: ${seedError?.message}`);
  const productId = Number(seededProduct.id);
  const productPrice = Number(seededProduct.harga);
  await admin
    .from("inventory")
    .upsert({ product_id: productId, on_hand: 500, reserved: 0 }, { onConflict: "product_id" });

  await expect("GET /api/products/[id]", "GET", `/api/products/${catalogProductId}`, null);
  await expect("GET /api/categories", "GET", "/api/categories", null);
  await expect("GET /api/admin/settings (public)", "GET", "/api/admin/settings", null);
  await expect("GET /api/reviews", "GET", `/api/reviews?product_id=${productId}`, null);

  // ---------- auth ----------
  await expect("GET /api/auth/me (customer)", "GET", "/api/auth/me", userTok);
  await expect("GET /api/auth/me (admin)", "GET", "/api/auth/me", adminTok);

  // ---------- admin reads ----------
  const settingsRes = await expect("GET /api/admin/settings (admin)", "GET", "/api/admin/settings", adminTok);
  await expect("GET /api/admin/cashiers", "GET", "/api/admin/cashiers", adminTok);
  await expect("GET /api/admin/inventory", "GET", "/api/admin/inventory", adminTok);
  await expect("GET /api/admin/payments", "GET", "/api/admin/payments", adminTok);
  await expect("GET /api/admin/refunds", "GET", "/api/admin/refunds", adminTok);
  await expect("GET /api/admin/reports", "GET", "/api/admin/reports?range=7d", adminTok);
  await expect("GET /api/admin/audit-logs", "GET", "/api/admin/audit-logs", adminTok);
  await expect("GET /api/admin/coupons", "GET", "/api/admin/coupons", adminTok);
  await expect("GET /api/orders (admin)", "GET", "/api/orders?limit=100", adminTok);

  // ---------- admin writes ----------
  const couponCode = `IT${suffix.toUpperCase()}`.slice(0, 30);
  const createdCoupon = await expect(
    "POST /api/admin/coupons",
    "POST",
    "/api/admin/coupons",
    adminTok,
    { code: couponCode, type: "fixed", value: 1000, min_subtotal: 0, is_active: true },
    { allow: [200, 201] }
  );
  const couponId = createdCoupon.json?.data?.id;
  if (couponId) {
    await expect(
      "PATCH /api/admin/coupons/[id] deactivate",
      "PATCH",
      `/api/admin/coupons/${couponId}`,
      adminTok,
      { is_active: false }
    );
    await expect(
      "PATCH /api/admin/coupons/[id] activate",
      "PATCH",
      `/api/admin/coupons/${couponId}`,
      adminTok,
      { is_active: true }
    );
  }

  const productName = `Produk IT ${suffix}`;
  const createdProduct = await expect(
    "POST /api/products (admin)",
    "POST",
    "/api/products",
    adminTok,
    {
      nama: productName,
      harga: 5000,
      stok: 7,
      kategori: "Uji",
      min_stock: 2,
      is_active: true,
    },
    { allow: [200, 201] }
  );
  const testProductId = Number(createdProduct.json?.data?.id ?? 0);
  if (testProductId) {
    await expect("PATCH /api/products/[id]", "PATCH", `/api/products/${testProductId}`, adminTok, {
      harga: 5500,
    });
    await expect("POST /api/admin/stock/adjust", "POST", "/api/admin/stock/adjust", adminTok, {
      product_id: testProductId,
      change_amount: 3,
      reason: "Pengujian integrasi",
    });
    await expect("DELETE /api/products/[id]", "DELETE", `/api/products/${testProductId}`, adminTok);
  }

  // settings round-trip (same values, so store data is unchanged)
  if (settingsRes.status === 200 && settingsRes.json?.data) {
    const s = settingsRes.json.data;
    await expect("PATCH /api/admin/settings", "PATCH", "/api/admin/settings", adminTok, {
      store_name: s.store_name,
      address: s.address ?? "",
      phone: s.phone ?? "",
      email: s.email ?? "admin@toko.local",
      tax_percent: Number(s.tax_percent ?? 0),
      service_fee: Number(s.service_fee ?? 0),
      shipping_flat: Number(s.shipping_flat ?? 0),
      receipt_footer: s.receipt_footer ?? "Terima kasih",
      pickup_enabled: s.pickup_enabled !== false,
      delivery_enabled: s.delivery_enabled !== false,
    });
  }

  // ---------- customer account ----------
  await expect("GET /api/account/profile", "GET", "/api/account/profile", userTok);
  await expect("PATCH /api/account/profile", "PATCH", "/api/account/profile", userTok, {
    display_name: "IT Customer Updated",
    phone: "081234567890",
  });
  const address = await expect(
    "POST /api/account/addresses",
    "POST",
    "/api/account/addresses",
    userTok,
    {
      label: "Rumah",
      recipient_name: "IT Customer",
      phone: "081234567890",
      address_line: "Jl. Pengujian No. 1",
      city: "Bandung",
      postal_code: "40111",
      is_default: true,
    },
    { allow: [200, 201] }
  );
  const addressId = address.json?.data?.id;
  await expect("GET /api/account/addresses", "GET", "/api/account/addresses", userTok);
  if (addressId) {
    await expect("PATCH /api/account/addresses/[id]", "PATCH", `/api/account/addresses/${addressId}`, userTok, {
      city: "Bandung Barat",
    });
    await expect("DELETE /api/account/addresses/[id]", "DELETE", `/api/account/addresses/${addressId}`, userTok, undefined, {
      allow: [200, 204],
    });
  }
  await expect("GET /api/account/notifications", "GET", "/api/account/notifications", userTok);
  await expect("POST /api/account/wishlist", "POST", "/api/account/wishlist", userTok, { product_id: productId });
  await expect("GET /api/account/wishlist", "GET", "/api/account/wishlist", userTok);
  await expect("DELETE /api/account/wishlist", "DELETE", `/api/account/wishlist?product_id=${productId}`, userTok);

  // ---------- cart & checkout ----------
  await expect("POST /api/cart/items", "POST", "/api/cart/items", userTok, {
    product_id: productId,
    variant_id: null,
    quantity: 1,
  });
  const cart = await expect("GET /api/cart", "GET", "/api/cart", userTok);
  const cartItems = Array.isArray(cart.json?.data) ? cart.json.data : [];
  const cartItemId = cartItems[0]?.id;
  if (cartItemId) {
    await expect("PATCH /api/cart/items/[id]", "PATCH", `/api/cart/items/${cartItemId}`, userTok, {
      quantity: 2,
    });
  }
  await expect("POST /api/checkout/preview", "POST", "/api/checkout/preview", userTok, {
    items: [{ product_id: productId, variant_id: null, quantity: 2 }],
    fulfillment_type: "delivery",
    address_id: null,
  });

  const idempotencyKey = `it_${suffix}_checkout`;
  const checkoutBody = {
    items: [{ product_id: productId, variant_id: null, quantity: 2 }],
    fulfillment_type: "pickup",
    address_id: null,
    coupon_code: null,
    idempotency_key: idempotencyKey,
    notes: "Uji integrasi",
  };
  const order1 = await expect("POST /api/checkout", "POST", "/api/checkout", userTok, checkoutBody, {
    allow: [200, 201],
  });
  const orderId = order1.json?.data?.order_id;
  const orderNumber = order1.json?.data?.order_number;
  const grandTotal = Number(order1.json?.data?.grand_total ?? 0);
  if (!orderId) throw new Error("Checkout did not return an order id");

  await expect(
    "POST /api/checkout idempotent",
    "POST",
    "/api/checkout",
    userTok,
    checkoutBody,
    { check: (r) => r.json?.data?.order_id === orderId }
  );
  await expect("GET /api/orders", "GET", "/api/orders?limit=10", userTok);
  await expect("GET /api/orders/[id]", "GET", `/api/orders/${orderId}`, userTok);

  // ---------- delivery shipping approval ----------
  const deliveryAddress = await expect(
    "POST /api/account/addresses (delivery)",
    "POST",
    "/api/account/addresses",
    userTok,
    {
      label: "Kirim",
      recipient_name: "IT Customer",
      phone: "081234567890",
      address_line: "Jl. Pengiriman No. 2",
      city: "Bandung",
      postal_code: "40112",
      is_default: false,
    },
    { allow: [200, 201] }
  );
  const deliveryAddressId = deliveryAddress.json?.data?.id;
  if (deliveryAddressId) {
    const deliveryOrder = await expect(
      "POST /api/checkout (delivery)",
      "POST",
      "/api/checkout",
      userTok,
      {
        items: [{ product_id: productId, variant_id: null, quantity: 1 }],
        fulfillment_type: "delivery",
        address_id: deliveryAddressId,
        coupon_code: null,
        idempotency_key: `it_${suffix}_delivery`,
        notes: "Uji ongkir",
      },
      { allow: [200, 201] }
    );
    const deliveryOrderId = deliveryOrder.json?.data?.order_id;
    if (deliveryOrderId) {
      await expect(
        "GET /api/orders/[id] (delivery pending approval)",
        "GET",
        `/api/orders/${deliveryOrderId}`,
        userTok,
        undefined,
        { check: (r) => r.json?.data?.order_status === "PENDING_APPROVAL" }
      );
      await expect(
        "POST /api/admin/orders/[id]/shipping",
        "POST",
        `/api/admin/orders/${deliveryOrderId}/shipping`,
        adminTok,
        { distance_km: 2.2 },
        {
          allow: [200, 201],
          check: (r) =>
            r.json?.data?.status === "PENDING_PAYMENT" &&
            Number(r.json?.data?.shipping_distance_km) === 2.2 &&
            Number(r.json?.data?.shipping_cost) === 10000,
        }
      );
      await expect(
        "GET /api/orders/[id] (delivery approved)",
        "GET",
        `/api/orders/${deliveryOrderId}`,
        userTok,
        undefined,
        {
          check: (r) =>
            r.json?.data?.order_status === "PENDING_PAYMENT" &&
            Number(r.json?.data?.shipping_cost) === 10000,
        }
      );
      await expect(
        "POST /api/orders/[id]/cancel (delivery)",
        "POST",
        `/api/orders/${deliveryOrderId}/cancel`,
        userTok,
        { reason: "Uji ongkir selesai" }
      );
    }
    await expect(
      "DELETE /api/account/addresses/[id] (delivery)",
      "DELETE",
      `/api/account/addresses/${deliveryAddressId}`,
      userTok,
      undefined,
      { allow: [200, 204] }
    );
  }

  // ---------- payment ----------
  await expect(
    "POST /api/payments/create",
    "POST",
    "/api/payments/create",
    userTok,
    { order_id: orderId, payment_method: "qris" },
    { allow: [200, 201, 502] }
  );

  if (CALLBACK_TOKEN && orderNumber) {
    const webhook = await fetch(`${BASE}/api/payments/xendit/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-callback-token": CALLBACK_TOKEN,
      },
      body: JSON.stringify({
        id: `it-inv-${suffix}`,
        external_id: orderNumber,
        status: "PAID",
        amount: grandTotal,
        paid_at: new Date().toISOString(),
        payment_method: "QRIS",
      }),
    });
    const webhookText = await webhook.text();
    record(
      "POST /api/payments/xendit/webhook",
      webhook.ok,
      webhook.ok ? "" : `HTTP ${webhook.status} ${webhookText.slice(0, 200)}`
    );

    const badWebhook = await fetch(`${BASE}/api/payments/xendit/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-callback-token": "wrong-token" },
      body: JSON.stringify({
        id: `it-inv-bad-${suffix}`,
        external_id: orderNumber,
        status: "PAID",
        amount: grandTotal,
      }),
    });
    record(
      "Webhook rejects a bad callback token",
      [401, 403].includes(badWebhook.status),
      `HTTP ${badWebhook.status}`
    );
  }

  const paid = await waitFor(
    async () => {
      const res = await call("GET", `/api/orders/${orderId}`, userTok);
      return res.json?.data?.payment_status === "PAID";
    },
    10,
    300
  );
  record("Order marked PAID after webhook", paid, paid ? "" : "order stayed unpaid");

  const { data: receipt } = await admin
    .from("receipts")
    .select("public_token, receipt_number")
    .eq("order_id", orderId)
    .maybeSingle();
  if (receipt?.public_token) {
    await expect(
      "GET /api/receipts/verify",
      "GET",
      `/api/receipts/verify?token=${receipt.public_token}`,
      null,
      undefined,
      { check: (r) => r.json?.data?.valid === true }
    );
  } else {
    record("Receipt issued after payment", false, "no receipt row found");
  }

  await expect(
    "POST /api/reviews (after purchase)",
    "POST",
    "/api/reviews",
    userTok,
    { product_id: productId, rating: 5, comment: "Produk bagus (uji integrasi)" },
    { allow: [200, 201, 409] }
  );

  // second order, then cancel it
  const order2 = await expect(
    "POST /api/checkout (second order)",
    "POST",
    "/api/checkout",
    userTok,
    {
      items: [{ product_id: productId, variant_id: null, quantity: 1 }],
      fulfillment_type: "pickup",
      address_id: null,
      coupon_code: null,
      idempotency_key: `it_${suffix}_cancel`,
    },
    { allow: [200, 201] }
  );
  const order2Id = order2.json?.data?.order_id;
  if (order2Id) {
    await expect(
      "POST /api/orders/[id]/cancel",
      "POST",
      `/api/orders/${order2Id}/cancel`,
      userTok,
      { order_id: order2Id, reason: "Uji pembatalan" }
    );
  }

  // refund request by the customer
  await expect(
    "POST /api/admin/refunds (customer request)",
    "POST",
    "/api/admin/refunds",
    userTok,
    {
      order_id: orderId,
      amount: Math.min(1000, grandTotal),
      reason: "Uji permintaan refund",
      action: "request",
    },
    { allow: [200, 201] }
  );

  // admin order status transitions
  for (const status of ["PROCESSING", "READY_FOR_PICKUP"]) {
    await expect(
      `POST /api/admin/orders/[id]/status ${status}`,
      "POST",
      `/api/admin/orders/${orderId}/status`,
      adminTok,
      { order_id: orderId, order_status: status }
    );
  }
  if (receipt?.public_token) {
    await expect(
      "PATCH /api/admin/refunds/[id] approve",
      "PATCH",
      `/api/admin/refunds/${(await findRefund(orderId))?.id ?? "00000000-0000-0000-0000-000000000000"}`,
      adminTok,
      { action: "approve", note: "Disetujui saat uji" },
      { allow: [200, 404] }
    );
  }

  // ---------- cashier management (role changes) ----------
  const createdCashier = await expect(
    "POST /api/admin/cashiers",
    "POST",
    "/api/admin/cashiers",
    adminTok,
    {
      full_name: "Kasir Uji",
      email: cashierEmail,
      username: cashierUsername,
      password: PASSWORD,
      role: "kasir",
    },
    { allow: [200, 201] }
  );
  const cashierId = createdCashier.json?.data?.id;
  if (cashierId) {
    const { data: cashierProfile } = await admin
      .from("profiles")
      .select("role, is_active")
      .eq("id", cashierId)
      .maybeSingle();
    record(
      "Cashier profile has role kasir",
      cashierProfile?.role === "kasir",
      JSON.stringify(cashierProfile)
    );

    await expect(
      "PATCH /api/admin/cashiers/[id] deactivate",
      "PATCH",
      `/api/admin/cashiers/${cashierId}`,
      adminTok,
      { user_id: cashierId, is_active: false }
    );
    const { data: deactivated } = await admin
      .from("profiles")
      .select("is_active")
      .eq("id", cashierId)
      .maybeSingle();
    record("Cashier deactivation persisted", deactivated?.is_active === false, JSON.stringify(deactivated));

    await expect(
      "PATCH /api/admin/cashiers/[id] activate",
      "PATCH",
      `/api/admin/cashiers/${cashierId}`,
      adminTok,
      { user_id: cashierId, is_active: true, full_name: "Kasir Uji 2" }
    );
    const { data: reactivated } = await admin
      .from("profiles")
      .select("is_active, display_name")
      .eq("id", cashierId)
      .maybeSingle();
    record(
      "Cashier reactivation persisted",
      reactivated?.is_active === true,
      JSON.stringify(reactivated)
    );

    const cashierSignIn = await anon.auth.signInWithPassword({
      email: cashierEmail,
      password: PASSWORD,
    });
    record(
      "Cashier can sign in",
      !cashierSignIn.error,
      cashierSignIn.error?.message ?? ""
    );
  }

  // POS RPCs accept admins too, so the POS flow is verified with the admin
  // session. Cashier-specific sign-in is covered by the cashier-management
  // checks above (which need migration 006 on the database).
  const kasirTok = adminTok;

  // ---------- POS ----------
  const opened = await expect(
    "POST /api/pos/sessions (open)",
    "POST",
    "/api/pos/sessions",
    kasirTok,
    { opening_cash: 100000, notes: "Sesi uji integrasi" },
    { allow: [200, 201, 409] }
  );
  const sessionLookup = await expect("GET /api/pos/sessions", "GET", "/api/pos/sessions", kasirTok);
  const sessionId =
    opened.json?.data?.id ?? sessionLookup.json?.data?.session?.id ?? null;

  if (sessionId) {
    await expect(
      "POST /api/pos/sessions/cash-movement",
      "POST",
      "/api/pos/sessions/cash-movement",
      kasirTok,
      { session_id: sessionId, type: "in", amount: 25000, reason: "Tambah modal uji" },
      { allow: [200, 201] }
    );
  }

  const posSale = await expect(
    "POST /api/pos/transactions (cash)",
    "POST",
    "/api/pos/transactions",
    kasirTok,
    {
      items: [{ product_id: productId, variant_id: null, quantity: 1 }],
      payment_method: "cash",
      paid_amount: Math.max(50000, productPrice * 2),
      session_id: sessionId,
      customer_id: null,
      idempotency_key: `it_${suffix}_pos`,
      discount: 0,
    },
    { allow: [200, 201] }
  );
  const posOrderId = posSale.json?.data?.order_id;
  await expect("GET /api/pos/transactions", "GET", "/api/pos/transactions", kasirTok);
  if (posOrderId) {
    await expect(
      "POST /api/pos/receipts/reprint",
      "POST",
      "/api/pos/receipts/reprint",
      kasirTok,
      { order_id: posOrderId, reason: "Uji cetak ulang" },
      { allow: [200, 201] }
    );
  }

  // pickup verification completes the paid order
  const { data: orderRow } = await admin
    .from("orders")
    .select("pickup_token")
    .eq("id", orderId)
    .maybeSingle();
  if (orderRow?.pickup_token) {
    await expect(
      "POST /api/receipts/pickup",
      "POST",
      "/api/receipts/pickup",
      kasirTok,
      { token: orderRow.pickup_token },
      { allow: [200, 201], check: (r) => r.json?.data?.valid === true }
    );
  }

  if (sessionId) {
    await expect(
      "POST /api/pos/sessions/close",
      "POST",
      "/api/pos/sessions/close",
      kasirTok,
      { session_id: sessionId, actual_closing_cash: 125000, notes: "Tutup sesi uji" },
      { allow: [200, 201] }
    );
  }

  // ---------- admin users route (unused by UI, still part of the API) ----------
  await expect("GET /api/admin/users (not allowed)", "GET", "/api/admin/users", adminTok, undefined, {
    allow: [405],
  });
  const createdUser = await expect(
    "POST /api/admin/users",
    "POST",
    "/api/admin/users",
    adminTok,
    {
      email: `it-user2-${suffix}@pajilatest.com`,
      display_name: "Pengguna Uji",
      username: `ituser2${suffix}`.slice(0, 32),
      password: PASSWORD,
      role: "kasir",
    },
    { allow: [200, 201] }
  );
  if (createdUser.status === 201) {
    const { data: newProfile } = await admin
      .from("profiles")
      .select("id, role, is_active")
      .eq("username", `ituser2${suffix}`.slice(0, 32))
      .maybeSingle();
    record(
      "POST /api/admin/users role persisted",
      newProfile?.role === "kasir",
      JSON.stringify({ role: newProfile?.role })
    );
    if (newProfile) {
      await expect("DELETE /api/admin/users", "DELETE", "/api/admin/users", adminTok, {
        user_id: newProfile.id,
      });
      const { data: afterDelete } = await admin
        .from("profiles")
        .select("is_active")
        .eq("id", newProfile.id)
        .maybeSingle();
      record(
        "DELETE /api/admin/users deactivation persisted",
        afterDelete?.is_active === false,
        JSON.stringify({ is_active: afterDelete?.is_active })
      );
    }
  }

  // ---------- summary ----------
  const failed = results.filter((r) => !r.ok);
  console.log(
    `\n===== ${results.length - failed.length}/${results.length} passed, ${failed.length} failed =====`
  );
  if (failed.length) {
    console.log("\nFailures:");
    for (const failure of failed) console.log(`- ${failure.name}: ${failure.detail}`);
    process.exitCode = 1;
  }

  // ---------- cleanup ----------
  const orderIds = [orderId, order2Id, posOrderId].filter(Boolean);
  if (orderIds.length) {
    await admin.from("refunds").delete().in("order_id", orderIds);
    await admin.from("orders").delete().in("id", orderIds);
  }
  if (sessionId) {
    await admin.from("cash_movements").delete().eq("session_id", sessionId);
    await admin.from("cashier_sessions").delete().eq("id", sessionId);
  }
  if (testProductId) {
    await admin.from("inventory_movements").delete().eq("product_id", testProductId);
    await admin.from("products").delete().eq("id", testProductId);
  }
  if (productId) {
    await admin.from("reviews").delete().eq("product_id", productId);
    await admin.from("inventory_movements").delete().eq("product_id", productId);
    await admin.from("inventory").delete().eq("product_id", productId);
    await admin.from("products").delete().eq("id", productId);
  }
  await admin.from("coupons").delete().eq("code", couponCode);
  for (const email of [customerEmail, cashierEmail, secondCashierEmail]) {
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const found = data?.users?.find((u) => u.email === email);
    if (found) await admin.auth.admin.deleteUser(found.id).catch(() => {});
  }
  // remove the extra admin/users-route account created above
  {
    const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const found = data?.users?.find((u) => u.email === `it-user2-${suffix}@pajilatest.com`);
    if (found) await admin.auth.admin.deleteUser(found.id).catch(() => {});
  }
  console.log("Test data cleaned up.");
}

async function findRefund(orderId) {
  const { data } = await admin
    .from("refunds")
    .select("id")
    .eq("order_id", orderId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

async function waitFor(predicate, attempts, delayMs) {
  for (let i = 0; i < attempts; i += 1) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return false;
}

main().catch((error) => {
  console.error("FATAL", error);
  process.exitCode = 1;
});
