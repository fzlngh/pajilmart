import { NextRequest, NextResponse } from "next/server";
import {
  registerCustomer,
  RegistrationError,
} from "@/lib/server/register";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Pembatas sederhana per IP (best-effort: memori per instance server).
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const attempts = new Map<string, { count: number; resetAt: number }>();

function isRateLimited(ip: string) {
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || entry.resetAt < now) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_ATTEMPTS;
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

// Pendaftaran mandiri pelanggan. Role selalu ditentukan trigger database.
export async function POST(request: NextRequest) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (isRateLimited(ip)) {
    return jsonError("Terlalu banyak percobaan pendaftaran. Coba lagi nanti.", 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Format permintaan tidak valid.", 400);
  }
  if (!body || typeof body !== "object") {
    return jsonError("Data pendaftaran tidak valid.", 400);
  }

  const input = body as Record<string, unknown>;
  const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  const displayName =
    typeof input.display_name === "string" ? input.display_name.trim() : "";
  const username =
    typeof input.username === "string" ? input.username.trim().toLowerCase() : "";
  const password = typeof input.password === "string" ? input.password : "";

  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    displayName.length < 1 ||
    displayName.length > 100 ||
    !/^[a-z0-9_]{3,32}$/.test(username)
  ) {
    return jsonError("Periksa email, nama, dan username (huruf kecil, angka, _).", 400);
  }
  if (password.length < 8 || password.length > 72) {
    return jsonError("Password harus 8 sampai 72 karakter.", 400);
  }

  try {
    const result = await registerCustomer({
      email,
      password,
      fullName: displayName,
      username,
    });
    return NextResponse.json(
      {
        ok: true,
        id: result.id,
        verificationRequired: result.verificationRequired,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof RegistrationError) {
      return jsonError(error.message, error.status);
    }
    console.error("[register]", error);
    return jsonError("Pendaftaran gagal. Silakan coba lagi.", 500);
  }
}
