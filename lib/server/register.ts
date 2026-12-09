import { createClient } from "@supabase/supabase-js";
import { noStoreFetch } from "@/lib/supabase-server";

export interface RegisterCustomerInput {
  email: string;
  password: string;
  fullName: string;
  username?: string | null;
  phone?: string | null;
}

export interface RegisterCustomerResult {
  id: string;
  email: string;
  verificationRequired: boolean;
  usedServiceRole: boolean;
}

export class RegistrationError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function usableServiceKey(key: string | undefined): boolean {
  // Supabase service role keys are JWTs. The default .env.example value is
  // a placeholder and must never be sent to the Auth Admin API.
  return Boolean(key && key.startsWith("eyJ") && key.length > 100);
}

function isInvalidKeyError(message: string): boolean {
  return /invalid api key|invalid jwt|jwt is expired/i.test(message);
}

function isDuplicateError(message: string, status?: number): boolean {
  return status === 422 || /already|registered|exists|terdaftar/i.test(message);
}

/**
 * Self-service customer registration.
 *
 * Uses the service role when available (auto-confirmed account, matching the
 * legacy flow). Falls back to anon Auth signUp so registration keeps working
 * on a fresh local setup before the service role key is filled in.
 * Role is always decided by the database trigger, never by the client.
 */
export async function registerCustomer(
  input: RegisterCustomerInput
): Promise<RegisterCustomerResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new RegistrationError("Supabase belum dikonfigurasi", 500);
  }

  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  const metadata = {
    display_name: fullName,
    full_name: fullName,
    phone: input.phone ?? null,
    username: input.username?.trim().toLowerCase() ?? null,
  };

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (usableServiceKey(serviceKey)) {
    const admin = createClient(url, serviceKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { fetch: noStoreFetch },
    });

    if (metadata.username) {
      const { data: duplicate, error: duplicateError } = await admin
        .from("profiles")
        .select("id")
        .eq("username", metadata.username)
        .maybeSingle();

      if (duplicateError && !isInvalidKeyError(duplicateError.message)) {
        throw new RegistrationError("Gagal memeriksa username", 500);
      }
      if (!duplicateError && duplicate) {
        throw new RegistrationError("Username sudah digunakan", 409);
      }
    }

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      user_metadata: metadata,
    });

    if (!error && data.user) {
      return {
        id: data.user.id,
        email: data.user.email ?? email,
        verificationRequired: false,
        usedServiceRole: true,
      };
    }

    if (error && !isInvalidKeyError(error.message)) {
      throw new RegistrationError(
        isDuplicateError(error.message, error.status)
          ? "Email sudah terdaftar"
          : error.message,
        isDuplicateError(error.message, error.status) ? 409 : 400
      );
    }
    // Invalid/expired service key → continue with the anon signUp fallback.
  }

  const anon = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: noStoreFetch },
  });
  const { data, error } = await anon.auth.signUp({
    email,
    password: input.password,
    options: { data: metadata },
  });

  if (error) {
    const code = error.code ?? "";
    if (isDuplicateError(error.message, error.status) || code === "email_address_invalid") {
      throw new RegistrationError(
        code === "email_address_invalid"
          ? "Email ditolak oleh Supabase. Gunakan alamat email lain."
          : "Email sudah terdaftar",
        409
      );
    }
    if (/rate limit/i.test(error.message)) {
      throw new RegistrationError(
        "Terlalu banyak percobaan pendaftaran. Coba lagi beberapa saat.",
        429
      );
    }
    throw new RegistrationError(error.message, 400);
  }
  if (!data.user) {
    throw new RegistrationError("Pendaftaran gagal. Silakan coba lagi.", 400);
  }

  return {
    id: data.user.id,
    email: data.user.email ?? email,
    verificationRequired: !data.session,
    usedServiceRole: false,
  };
}
