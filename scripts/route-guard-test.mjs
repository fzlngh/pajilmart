// Verifies role-based page routing in a real headless Chrome.
// Usage: set -a && source .env.local && set +a && node /tmp/opencode/route-guard-test.mjs
import { createClient } from "@supabase/supabase-js";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BASE = process.env.APP_BASE_URL || "http://localhost:3000";
const PORT = 9333;
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const PASSWORD = "TestPass123!";
const suffix = Date.now().toString(36);

if (!SUPABASE_URL || !ANON || !SERVICE) {
  console.error("Missing Supabase env vars. Source .env.local first.");
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false } });
const anon = createClient(SUPABASE_URL, ANON, { auth: { persistSession: false } });
const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0];
const STORAGE_KEY = `sb-${projectRef}-auth-token`;

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sessionForEmail(email) {
  const { data: link, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });
  if (error) throw new Error(`generateLink ${email}: ${error.message}`);
  const tokenHash = link.properties?.hashed_token;
  const { data, error: verifyError } = await anon.auth.verifyOtp({
    type: "magiclink",
    token_hash: tokenHash,
  });
  if (verifyError || !data.session) {
    throw new Error(`verifyOtp ${email}: ${verifyError?.message ?? "no session"}`);
  }
  return data.session;
}

async function adminEmail() {
  const { data } = await admin
    .from("profiles")
    .select("id")
    .eq("role", "admin")
    .eq("is_active", true)
    .limit(1);
  const { data: user } = await admin.auth.admin.getUserById(data[0].id);
  return user.user.email;
}

const createdIds = [];

async function createTempUser(email, username, role) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: `RG ${role}`, username },
  });
  if (error) throw new Error(`createUser ${role}: ${error.message}`);
  createdIds.push(data.user.id);
  if (role !== "user") {
    const { error: roleError } = await admin
      .from("profiles")
      .update({ role })
      .eq("id", data.user.id);
    if (roleError) throw new Error(`set role ${role}: ${roleError.message}`);
  }
  return data.user.id;
}

let chrome;
let userDataDir;

async function launchChrome() {
  userDataDir = await mkdtemp(path.join(os.tmpdir(), "route-guard-"));
  chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`);
      if (res.ok) return;
    } catch {
      /* keep waiting */
    }
    await sleep(200);
  }
  throw new Error("Chrome did not expose the debugging port");
}

async function openTarget() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, {
    method: "PUT",
  });
  return res.json();
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 0;
  const pending = new Map();
  const listeners = new Set();

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
      return;
    }
    for (const listener of listeners) listener(msg);
  };

  const ready = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("CDP socket error"));
  });

  function send(method, params = {}) {
    const id = ++nextId;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 20000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
    });
  }

  function waitEvent(method) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        listeners.delete(listener);
        reject(new Error(`CDP event timeout: ${method}`));
      }, 20000);
      const listener = (msg) => {
        if (msg.method === method) {
          clearTimeout(timer);
          listeners.delete(listener);
          resolve(msg);
        }
      };
      listeners.add(listener);
    });
  }

  return { ws, ready, send, waitEvent };
}

async function main() {
  const [adminMail] = await Promise.all([adminEmail()]);
  const adminSession = await sessionForEmail(adminMail);

  const kasirEmail = `rg-kasir-${suffix}@pajilatest.com`;
  const customerEmail = `rg-user-${suffix}@pajilatest.com`;
  await createTempUser(kasirEmail, `rgkasir${suffix}`.slice(0, 32), "kasir");
  await createTempUser(customerEmail, `rguser${suffix}`.slice(0, 32), "user");
  const kasirSession = await sessionForEmail(kasirEmail);
  const customerSession = await sessionForEmail(customerEmail);

  await launchChrome();
  const target = await openTarget();
  const { ws, ready, send, waitEvent } = cdp(target.webSocketDebuggerUrl);
  await ready;
  await send("Page.enable");
  await send("Runtime.enable");

  async function navigate(url) {
    const loaded = waitEvent("Page.loadEventFired");
    await send("Page.navigate", { url });
    await loaded;
  }

  async function currentPath() {
    const res = await send("Runtime.evaluate", {
      expression: "location.pathname + location.search",
      returnByValue: true,
    });
    return res.result?.result?.value ?? "";
  }

  async function setSession(session) {
    if (!(await currentPath()).startsWith("/")) {
      await navigate(`${BASE}/login`);
    }
    const value = JSON.stringify(session);
    await send("Runtime.evaluate", {
      expression: `localStorage.setItem(${JSON.stringify(STORAGE_KEY)}, ${JSON.stringify(
        value
      )})`,
    });
  }

  async function expectPath(label, page, expected, session) {
    try {
      if (session) await setSession(session);
      else {
        await send("Runtime.evaluate", { expression: "localStorage.clear()" });
      }
      await navigate(`${BASE}${page}`);
      let actual = "";
      for (let i = 0; i < 32; i += 1) {
        actual = await currentPath();
        if (actual === expected) break;
        await sleep(250);
      }
      const ok = actual === expected;
      record(`${label}: ${page} → ${expected}`, ok, ok ? "" : `got ${actual}`);
    } catch (error) {
      record(`${label}: ${page} → ${expected}`, false, error.message);
    }
  }

  // ---- admin ----
  await expectPath("Admin", "/", "/admin/dashboard", adminSession);
  await expectPath("Admin", "/products", "/admin/dashboard", adminSession);
  await expectPath("Admin", "/products/1", "/admin/dashboard", adminSession);
  await expectPath("Admin", "/cart", "/admin/dashboard", adminSession);
  await expectPath("Admin", "/checkout", "/admin/dashboard", adminSession);
  await expectPath("Admin", "/orders", "/admin/dashboard", adminSession);
  await expectPath("Admin", "/account/profile", "/admin/dashboard", adminSession);
  await expectPath("Admin", "/admin/orders", "/admin/orders", adminSession);
  await expectPath("Admin", "/kasir/terminal", "/kasir/terminal", adminSession);
  await expectPath("Admin", "/login?next=/cart", "/admin/dashboard", adminSession);

  // ---- kasir ----
  await expectPath("Kasir", "/", "/kasir/terminal", kasirSession);
  await expectPath("Kasir", "/products", "/kasir/terminal", kasirSession);
  await expectPath("Kasir", "/cart", "/kasir/terminal", kasirSession);
  await expectPath("Kasir", "/checkout", "/kasir/terminal", kasirSession);
  await expectPath("Kasir", "/orders", "/kasir/terminal", kasirSession);
  await expectPath("Kasir", "/account/profile", "/kasir/terminal", kasirSession);
  await expectPath("Kasir", "/admin/dashboard", "/kasir/terminal", kasirSession);
  await expectPath("Kasir", "/kasir/transaksi", "/kasir/transaksi", kasirSession);
  await expectPath("Kasir", "/pos/terminal", "/pos/terminal", kasirSession);
  await expectPath("Kasir", "/login?next=/products", "/kasir/terminal", kasirSession);

  // ---- customer ----
  await expectPath("Customer", "/admin/dashboard", "/products", customerSession);
  await expectPath("Customer", "/kasir/terminal", "/products", customerSession);
  await expectPath("Customer", "/products", "/products", customerSession);
  await expectPath("Customer", "/orders", "/orders", customerSession);
  await expectPath("Customer", "/login?next=/admin/dashboard", "/products", customerSession);

  // ---- guest ----
  await expectPath("Guest", "/admin/dashboard", "/login", null);
  await expectPath("Guest", "/kasir/terminal", "/login", null);

  ws.close();
}

main()
  .catch((error) => {
    console.error("FATAL", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const failed = results.filter((r) => !r.ok);
    console.log(
      `\n===== ${results.length - failed.length}/${results.length} route checks passed =====`
    );
    if (failed.length) {
      console.log("Failures:");
      for (const f of failed) console.log(`- ${f.name}`);
      process.exitCode = 1;
    }
    if (chrome) chrome.kill("SIGKILL");
    if (userDataDir) await rm(userDataDir, { recursive: true, force: true });
    for (const id of createdIds) {
      await admin.auth.admin.deleteUser(id).catch(() => {});
    }
  });
