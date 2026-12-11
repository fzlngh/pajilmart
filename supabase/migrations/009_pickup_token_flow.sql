-- -----------------------------------------------------------------------------
-- 009_pickup_token_flow.sql
--
-- Melengkapi alur "ambil di toko" (pickup):
--   1. mark_order_paid() membuat pickup_token untuk pesanan online bertipe
--      pickup, sehingga kode ambil bisa ditampilkan ke pelanggan.
--   2. update_order_status() menghapus pickup_token saat pesanan selesai atau
--      dibatalkan lewat admin.
--   3. verify_pickup_token() hanya boleh menyelesaikan pesanan yang sudah
--      berstatus READY_FOR_PICKUP (sudah disiapkan staff), bukan saat masih
--      CONFIRMED/PROCESSING.
--   4. Backfill token untuk pesanan pickup lama yang sudah dibayar tetapi
--      belum memiliki token.
-- -----------------------------------------------------------------------------

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Buat pickup_token saat pembayaran berhasil
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_order_paid(
  p_order_id uuid,
  p_provider text,
  p_method text,
  p_provider_order_id text,
  p_provider_transaction_id text,
  p_gross_amount bigint,
  p_raw_event jsonb DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_order public.orders;
  v_payment_id uuid;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;

  SELECT id INTO v_payment_id FROM public.payments
   WHERE order_id = p_order_id AND provider = p_provider LIMIT 1;

  IF v_order.payment_status = 'PAID' THEN
    RETURN v_payment_id;
  END IF;
  IF v_order.payment_status IN ('CANCELLED','EXPIRED','FAILED','REFUNDED') THEN
    RAISE EXCEPTION 'Order can no longer be paid' USING ERRCODE = '22023';
  END IF;
  IF p_gross_amount IS NOT NULL AND p_gross_amount <> v_order.grand_total THEN
    RAISE EXCEPTION 'Payment amount does not match order total' USING ERRCODE = '22023';
  END IF;

  UPDATE public.payments
     SET transaction_status = 'SETTLEMENT',
         fraud_status = 'accept',
         payment_method = COALESCE(p_method, payment_method),
         provider_order_id = COALESCE(p_provider_order_id, provider_order_id),
         provider_transaction_id = COALESCE(p_provider_transaction_id, provider_transaction_id),
         paid_at = now(), raw_payload = COALESCE(p_raw_event, raw_payload), updated_at = now()
   WHERE id = v_payment_id;

  UPDATE public.orders
     SET payment_status = 'PAID', order_status = 'CONFIRMED',
         reservation_expires_at = NULL,
         pickup_token = CASE
           WHEN fulfillment_type = 'pickup'
                AND channel <> 'pos'
                AND customer_id IS NOT NULL
                AND pickup_token IS NULL
           THEN 'PK-' || upper(substring(md5(gen_random_uuid()::text) FROM 1 FOR 8))
           ELSE pickup_token
         END,
         updated_at = now()
   WHERE id = p_order_id;

  PERFORM public.commit_stock(p_order_id);
  PERFORM public.issue_receipt(p_order_id);

  IF v_order.customer_id IS NOT NULL THEN
    INSERT INTO public.loyalty_points (customer_id, points, reason, reference_id)
    VALUES (v_order.customer_id, GREATEST(1, floor(v_order.grand_total / 1000)::integer),
            'Poin dari pesanan', v_order.order_number);
    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (v_order.customer_id, 'Pembayaran berhasil',
            'Pesanan ' || v_order.order_number || ' telah dibayar dan diproses.', 'success', v_order.id::text);
  END IF;

  RETURN v_payment_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.mark_order_paid(uuid,text,text,text,text,bigint,jsonb) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Selesaikan/batalkan lewat admin juga menghapus kode ambil agar tidak
--    tertinggal pada pesanan yang sudah selesai.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_order_status(p_order_id uuid, p_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_from text;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  SELECT order_status INTO v_from FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;

  IF NOT (
       v_from = p_status
       OR (v_from = 'CONFIRMED' AND p_status IN ('PROCESSING','CANCELLED','FAILED'))
       OR (v_from = 'PROCESSING' AND p_status IN ('READY_FOR_PICKUP','SHIPPED','CANCELLED'))
       OR (v_from = 'READY_FOR_PICKUP' AND p_status IN ('COMPLETED','CANCELLED'))
       OR (v_from = 'SHIPPED' AND p_status IN ('DELIVERED','RETURN_REQUESTED'))
       OR (v_from = 'DELIVERED' AND p_status IN ('COMPLETED','RETURN_REQUESTED'))
       OR (v_from = 'RETURN_REQUESTED' AND p_status IN ('RETURNED','COMPLETED'))
       OR (v_from = 'PENDING_PAYMENT' AND p_status IN ('CANCELLED','FAILED'))
  ) THEN
    RAISE EXCEPTION 'Invalid status transition: % -> %', v_from, p_status USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
     SET order_status = p_status,
         pickup_token = CASE WHEN p_status IN ('COMPLETED','CANCELLED') THEN NULL ELSE pickup_token END,
         updated_at = now()
   WHERE id = p_order_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid,text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Verifikasi kode ambil: hanya pesanan pickup yang sudah siap diambil
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_pickup_token(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_order public.orders;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE pickup_token = p_token FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Kode pengambilan tidak valid atau sudah digunakan');
  END IF;
  IF v_order.fulfillment_type <> 'pickup' THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Pesanan ini bukan pesanan ambil di toko');
  END IF;
  IF v_order.payment_status <> 'PAID' THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Pembayaran belum terverifikasi');
  END IF;
  IF v_order.order_status <> 'READY_FOR_PICKUP' THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Pesanan belum ditandai siap diambil');
  END IF;

  UPDATE public.orders
     SET order_status = 'COMPLETED', pickup_token = NULL, updated_at = now()
   WHERE id = v_order.id;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (
    auth.uid(),
    'order.pickup',
    'orders',
    v_order.id::text,
    jsonb_build_object('order_status', v_order.order_status, 'payment_status', v_order.payment_status),
    jsonb_build_object('order_status', 'COMPLETED')
  );

  RETURN jsonb_build_object('valid', true, 'order_number', v_order.order_number,
                            'total', v_order.grand_total, 'status', 'COMPLETED');
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.verify_pickup_token(text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Backfill token untuk pesanan pickup lama yang sudah dibayar
-- -----------------------------------------------------------------------------
UPDATE public.orders
   SET pickup_token = 'PK-' || upper(substring(md5(gen_random_uuid()::text) FROM 1 FOR 8)),
       updated_at = now()
 WHERE fulfillment_type = 'pickup'
   AND channel <> 'pos'
   AND customer_id IS NOT NULL
   AND payment_status = 'PAID'
   AND pickup_token IS NULL
   AND order_status IN ('CONFIRMED', 'PROCESSING', 'READY_FOR_PICKUP');

COMMIT;
