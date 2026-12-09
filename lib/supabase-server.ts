import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`[server] ${name} wajib diisi.`);
  if (name === "SUPABASE_SERVICE_ROLE_KEY" && !value.startsWith("eyJ")) {
    throw new Error(
      "[server] SUPABASE_SERVICE_ROLE_KEY masih placeholder. Isi dengan service_role key asli dari Supabase Settings → API."
    );
  }
  return value;
}

// Next.js patches global fetch with its own data cache. Requests issued by
// supabase-js must never be cached, otherwise a route can keep returning a
// stale row (e.g. an order that was just marked PAID by a webhook).
export const noStoreFetch: typeof fetch = (input, init) =>
  fetch(input, { ...init, cache: "no-store" });

let adminClient: SupabaseClient | null = null;
let anonClient: SupabaseClient | null = null;

// Service role bypasses RLS. Only use inside trusted route handlers/services.
export function getAdminClient(): SupabaseClient {
  if (!adminClient) {
    adminClient = createClient(
      requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
      requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: noStoreFetch },
      }
    );
  }
  return adminClient;
}

// Anon client with the caller's access token so PostgreSQL RLS still applies.
export function getUserClient(accessToken: string): SupabaseClient {
  return createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    {
      global: {
        headers: { Authorization: `Bearer ${accessToken}` },
        fetch: noStoreFetch,
      },
      auth: { persistSession: false, autoRefreshToken: false },
    }
  );
}

export function getAnonClient(): SupabaseClient {
  if (!anonClient) {
    anonClient = createClient(
      requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
      requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
      {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { fetch: noStoreFetch },
      }
    );
  }
  return anonClient;
}
