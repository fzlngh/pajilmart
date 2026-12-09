import type { NextRequest } from "next/server";
import { HttpError, ok, parseBody, withRoute } from "@/lib/server/http";
import { registerSchema } from "@/lib/validations";
import { registerCustomer, RegistrationError } from "@/lib/server/register";

export const dynamic = "force-dynamic";

// Pendaftaran mandiri pelanggan. Tidak memerlukan sesi; role ditentukan oleh
// trigger profil di database, bukan oleh request client.
export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const body = await parseBody(req, registerSchema);
    try {
      const result = await registerCustomer({
        email: body.email,
        password: body.password,
        fullName: body.full_name,
        phone: body.phone ?? null,
      });
      return ok(
        {
          id: result.id,
          email: result.email,
          verificationRequired: result.verificationRequired,
          message: result.verificationRequired
            ? "Cek email untuk verifikasi akun"
            : "Akun berhasil dibuat",
        },
        {},
        201
      );
    } catch (error) {
      if (error instanceof RegistrationError) {
        throw new HttpError(error.message, error.status);
      }
      throw error;
    }
  })(request);
}
