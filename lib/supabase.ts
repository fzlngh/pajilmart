import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let browserClient: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (!browserClient) {
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error(
        "[supabase] NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY wajib diisi."
      );
    }
    browserClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return browserClient;
}

// Lazy proxy keeps builds working when environment variables are not present
// at compile time while preserving the existing `supabase.from(...)` API.
export const supabase: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const client = getClient();
    const value = Reflect.get(client, prop);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export function getSupabaseBrowserClient(): SupabaseClient {
  return getClient();
}

export type UserLevel = "admin" | "kasir" | "user";
const USER_LEVELS = new Set<string>(["admin", "kasir", "user"]);
export function isUserLevel(value: string): value is UserLevel {
  return USER_LEVELS.has(value);
}

export interface AppUser {
  id: string;
  nama: string;
  username: string;
  level: UserLevel;
}
