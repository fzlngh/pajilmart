import type { NextRequest } from "next/server";
import { getAdminClient } from "@/lib/supabase-server";
import { HttpError, ok, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";


// Data struk yang aman ditampilkan publik. Jangan pernah menyertakan alamat,
// email, telepon, atau nama pelanggan di sini.
type PublicReceipt = {
  valid: boolean;
  receipt_number: string;
  issued_at: string;
  store_name: string;
  total: number;
  payment_status: string;
  order_status: string | null;
  channel: string;
};

export async function GET(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    const token = req.nextUrl.searchParams.get("token") ?? "";
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      throw new HttpError("Token struk tidak valid", 400);
    }

    const admin = getAdminClient();
    const { data: receipt, error } = await admin
      .from("receipts")
      .select(
        "id, order_id, receipt_number, issued_at, store_name, total, payment_status, channel"
      )
      .eq("public_token", token)
      .maybeSingle();
    if (error) throw new HttpError(error.message, 500);
    if (!receipt) return ok({ valid: false } as Partial<PublicReceipt>);

    const [orderResult, eventResult] = await Promise.all([
      admin.from("orders").select("order_status").eq("id", receipt.order_id).maybeSingle(),
      admin.from("receipt_events").insert({
        receipt_id: receipt.id,
        event_type: "verify",
        actor_id: null,
      }),
    ]);
    if (eventResult.error) throw new HttpError("Gagal mencatat verifikasi struk", 500);
    const order = orderResult.data;

    const publicData: PublicReceipt = {
      valid: receipt.payment_status === "PAID",
      receipt_number: receipt.receipt_number,
      issued_at: receipt.issued_at,
      store_name: receipt.store_name,
      total: receipt.total,
      payment_status: receipt.payment_status,
      order_status: order?.order_status ?? null,
      channel: receipt.channel,
    };
    return ok(publicData);
  })(request);
}
