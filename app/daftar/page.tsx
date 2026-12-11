"use client";

import { useState, useEffect, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, UserPlus } from "lucide-react";
import AuthShell from "@/components/AuthShell";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth-context";
import { postLoginHref } from "@/lib/permissions";

export default function DaftarPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  useEffect(() => {
    if (!loading && user) {
      router.replace(postLoginHref(user.level));
    }
  }, [loading, user, router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setInfo("");

    if (password !== confirm) {
      setError("Konfirmasi password tidak sama.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: name,
          username: username.trim().toLowerCase(),
          email: email.trim().toLowerCase(),
          password,
        }),
      });
      const result: { error?: string; verificationRequired?: boolean } = await response.json();
      if (!response.ok || result.error) {
        setError(result.error ?? "Pendaftaran gagal diproses.");
        return;
      }

      if (result.verificationRequired) {
        setInfo("Akun dibuat. Silakan verifikasi email Anda sebelum masuk.");
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      router.replace(signInError ? "/login" : "/products");
    } catch {
      setError("Gagal terhubung ke server. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Buat akun customer"
      description="Daftar untuk berbelanja, melacak pesanan, dan menyimpan alamat."
      footer={
        <>
          Sudah punya akun?{" "}
          <Link href="/login" className="font-semibold text-blue-700 hover:underline">
            Masuk
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        <label className="block">
          <span className="ds-label">Nama lengkap</span>
          <input
            required
            maxLength={100}
            autoComplete="name"
            className="ds-input"
            placeholder="Nama Anda"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <label className="block">
          <span className="ds-label">Username</span>
          <input
            required
            minLength={3}
            maxLength={32}
            pattern="[a-zA-Z0-9_]+"
            autoCapitalize="none"
            autoComplete="username"
            className="ds-input"
            placeholder="huruf, angka, atau _"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />
        </label>

        <label className="block">
          <span className="ds-label">Email</span>
          <input
            required
            type="email"
            maxLength={254}
            autoComplete="email"
            className="ds-input"
            placeholder="nama@email.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="ds-label">Password</span>
            <div className="relative">
              <input
                required
                type={showPassword ? "text" : "password"}
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                className="ds-input pr-11"
                placeholder="Min. 8 karakter"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPassword((value) => !value)}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-400 hover:text-slate-600"
                aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>

          <label className="block">
            <span className="ds-label">Ulangi password</span>
            <input
              required
              type={showPassword ? "text" : "password"}
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              className="ds-input"
              placeholder="Ulangi password"
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
            />
          </label>
        </div>

        {error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {error}
          </p>
        ) : null}
        {info ? (
          <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800" role="status">
            {info}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="ds-btn ds-btn-primary w-full justify-center py-2.5 text-sm font-semibold"
        >
          {submitting ? (
            "Mendaftar…"
          ) : (
            <>
              <UserPlus className="h-4 w-4" aria-hidden="true" /> Daftar
            </>
          )}
        </button>
      </form>
    </AuthShell>
  );
}
