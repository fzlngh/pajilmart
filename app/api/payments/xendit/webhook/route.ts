import type { NextRequest } from "next/server";
import {

  getAdminClient,
} from "@/lib/supabase-server";
import {
  mapXenditStatus,
  verifyCallbackToken,
  verifyCallbackSignature,
  type XenditCallback,
} from "@/lib/xendit";
import { HttpError, ok, withRoute } from "@/lib/server/http";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  return withRoute(async (req: NextRequest) => {
    if (!verifyCallbackToken(req.headers.get("x-callback-token"))) {
      throw new HttpError("Invalid callback token", 401);
    }

    const rawBody = await req.text();
    if (!verifyCallbackSignature(rawBody, req.headers.get("x-xendit-signature"))) {
      throw new HttpError("Invalid callback signature", 401);
    }

    let payload: XenditCallback;
    try {
      payload = JSON.parse(rawBody) as XenditCallback;
    } catch {
      throw new HttpError("Invalid JSON payload", 400);
    }
    if (!payload || typeof payload !== "object") {
      throw new HttpError("Invalid payload", 400);
    }

    const orderNumber = typeof payload.external_id === "string" ? payload.external_id : "";
    const xenditStatus = String(payload.status ?? "").toUpperCase();
    if (!orderNumber || !xenditStatus) {
      throw new HttpError("Missing external_id or status", 400);
    }

    const rawAmount = payload.amount;
    const amountText =
      typeof rawAmount === "number" || typeof rawAmount === "string"
        ? String(rawAmount).trim()
        : "";
    if (!/^\d+(?:\.\d+)?$/.test(amountText)) {
      throw new HttpError("Invalid amount", 400);
    }
    const amount = Number(amountText);

    // The database RPC maps the internal status and validates the amount
    // against the persisted order, so a forged callback cannot mark an order paid.
    const mapped = mapXenditStatus(xenditStatus);
    const internalStatus = mapped === "REFUNDED" ? "REFUND" : mapped;

    const { data: result, error } = await getAdminClient().rpc(
      "handle_payment_notification",
      {
        p_order_number: orderNumber,
        p_transaction_status: internalStatus,
        p_status_code: internalStatus,
        p_gross_amount: amount,
        p_fraud_status: null,
        p_provider_transaction_id:
          typeof payload.id === "string" ? payload.id : null,
        p_raw_event: payload,
      }
    );
    if (error) {
      const status = error.code === "P0002" ? 404 : 400;
      throw new HttpError(error.message, status);
    }

    return ok({ received: true, processed: result ?? null });
  })(request);
}
