-- -----------------------------------------------------------------------------
-- 010_delivery_shipping_approval.sql
--
-- Alur pengiriman dengan persetujuan ongkos kirim:
--   1. Pesanan delivery baru masuk sebagai PENDING_APPROVAL (belum bisa dibayar).
--   2. Kasir dengan sesi aktif atau admin menetapkan ongkos kirim final melalui
--      approve_order_shipping().
--      Total, baris pembayaran, dan reservasi stok ikut diperbarui.
--   3. Pesanan berubah menjadi PENDING_PAYMENT dan pelanggan dapat membayar.
--   4. Reservasi delivery diberi waktu 2 jam sebelum disetujui, lalu 30 menit
--      setelah disetujui untuk menyelesaikan pembayaran.
-- -----------------------------------------------------------------------------

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Tambahkan status PENDING_APPROVAL
-- -----------------------------------------------------------------------------
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_order_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_order_status_check CHECK (order_status IN (
  'PENDING_APPROVAL','PENDING_PAYMENT','CONFIRMED','PROCESSING','READY_FOR_PICKUP','SHIPPED',
  'DELIVERED','COMPLETED','CANCELLED','FAILED','RETURN_REQUESTED','RETURNED'));

-- -----------------------------------------------------------------------------
-- 2. create_order: delivery menunggu persetujuan ongkir, reservasi lebih lama
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_order(
  p_items jsonb,
  p_fulfillment text,
  p_address_id uuid,
  p_coupon_code text,
  p_idempotency_key text,
  p_notes text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_uid uuid;
  v_existing uuid;
  v_totals jsonb;
  v_order_id uuid;
  v_item jsonb;
  v_address jsonb := NULL;
  v_number text;
  v_reservation interval;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND p.is_active AND p.role = 'user') THEN
    RAISE EXCEPTION 'Only customers may create online orders' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) < 8 THEN
    RAISE EXCEPTION 'Invalid idempotency key' USING ERRCODE = '22023';
  END IF;

  SELECT id INTO v_existing FROM public.orders
   WHERE idempotency_key = p_idempotency_key AND customer_id = v_uid;
  IF FOUND THEN RETURN v_existing; END IF;

  v_totals := public.calculate_order_totals(p_items, p_fulfillment, p_address_id, p_coupon_code);

  IF p_fulfillment = 'delivery' THEN
    SELECT jsonb_build_object(
      'recipient_name', a.recipient_name, 'phone', a.phone,
      'address_line', a.address_line, 'city', a.city, 'postal_code', a.postal_code
    ) INTO v_address
    FROM public.customer_addresses a WHERE a.id = p_address_id AND a.customer_id = v_uid;
    IF NOT FOUND THEN RAISE EXCEPTION 'Shipping address is required' USING ERRCODE = '22023'; END IF;
  END IF;

  v_reservation := CASE WHEN p_fulfillment = 'delivery'
                        THEN interval '2 hours' ELSE interval '30 minutes' END;

  v_number := 'INV-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(replace(gen_random_uuid()::text,'-','') FROM 1 FOR 8));

  INSERT INTO public.orders (
    order_number, customer_id, channel, fulfillment_type, shipping_address_snapshot,
    subtotal, discount_total, tax_total, shipping_cost, service_fee, grand_total,
    order_status, idempotency_key, reservation_expires_at, notes
  )
  VALUES (
    v_number, v_uid, 'online', p_fulfillment, v_address,
    (v_totals ->> 'subtotal')::bigint, (v_totals ->> 'discount_total')::bigint,
    (v_totals ->> 'tax_total')::bigint, (v_totals ->> 'shipping_cost')::bigint,
    (v_totals ->> 'service_fee')::bigint, (v_totals ->> 'grand_total')::bigint,
    CASE WHEN p_fulfillment = 'delivery' THEN 'PENDING_APPROVAL' ELSE 'PENDING_PAYMENT' END,
    p_idempotency_key, now() + v_reservation, p_notes
  )
  RETURNING id INTO v_order_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_totals -> 'items') LOOP
    INSERT INTO public.order_items (
      order_id, product_id, variant_id, product_name, sku, variant_name,
      quantity, unit_price, line_total
    )
    VALUES (
      v_order_id, (v_item ->> 'product_id')::bigint,
      CASE WHEN v_item ->> 'variant_id' IS NULL THEN NULL ELSE (v_item ->> 'variant_id')::uuid END,
      v_item ->> 'product_name', v_item ->> 'sku', v_item ->> 'variant_name',
      (v_item ->> 'quantity')::integer, (v_item ->> 'unit_price')::bigint,
      (v_item ->> 'line_total')::bigint
    );
  END LOOP;

  PERFORM public.reserve_stock(p_items, v_order_id, now() + v_reservation);

  INSERT INTO public.payments (order_id, provider, payment_method, provider_order_id, gross_amount)
  VALUES (v_order_id, 'xendit', 'pending', v_number, (v_totals ->> 'grand_total')::bigint);

  IF jsonb_typeof(v_totals -> 'coupon_id') = 'string' THEN
    INSERT INTO public.coupon_redemptions (coupon_id, order_id, customer_id, discount_amount)
    VALUES ((v_totals ->> 'coupon_id')::uuid, v_order_id, v_uid, (v_totals ->> 'discount_total')::bigint);
    UPDATE public.coupons SET used_count = used_count + 1 WHERE id = (v_totals ->> 'coupon_id')::uuid;
  END IF;

  DELETE FROM public.cart_items ci USING public.carts c
   WHERE c.customer_id = v_uid AND ci.cart_id = c.id;

  RETURN v_order_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.create_order(jsonb,text,uuid,text,text,text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Persetujuan ongkir oleh staff/admin
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_order_shipping(
  p_order_id uuid,
  p_shipping_cost bigint
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_order public.orders;
  v_total bigint;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  IF p_shipping_cost IS NULL OR p_shipping_cost < 0 OR p_shipping_cost > 100000000 THEN
    RAISE EXCEPTION 'Invalid shipping cost' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;
  IF v_order.fulfillment_type <> 'delivery' THEN
    RAISE EXCEPTION 'Pesanan ini bukan pesanan pengiriman' USING ERRCODE = '22023';
  END IF;
  IF v_order.order_status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'Pesanan tidak sedang menunggu persetujuan pengiriman' USING ERRCODE = '22023';
  END IF;
  IF v_order.payment_status <> 'PENDING' THEN
    RAISE EXCEPTION 'Pesanan sudah dibayar atau tidak dapat ditagihkan' USING ERRCODE = '22023';
  END IF;

  v_total := v_order.subtotal - v_order.discount_total + v_order.tax_total
             + p_shipping_cost + v_order.service_fee;
  IF v_total < 0 THEN
    RAISE EXCEPTION 'Invalid order total' USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
     SET shipping_cost = p_shipping_cost,
         grand_total = v_total,
         order_status = 'PENDING_PAYMENT',
         reservation_expires_at = now() + interval '30 minutes',
         updated_at = now()
   WHERE id = p_order_id;

  UPDATE public.payments
     SET gross_amount = v_total, updated_at = now()
   WHERE order_id = p_order_id;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (
    auth.uid(),
    'order.shipping_approved',
    'orders',
    p_order_id::text,
    jsonb_build_object('shipping_cost', v_order.shipping_cost,
                       'grand_total', v_order.grand_total,
                       'order_status', v_order.order_status),
    jsonb_build_object('shipping_cost', p_shipping_cost,
                       'grand_total', v_total,
                       'order_status', 'PENDING_PAYMENT')
  );

  IF v_order.customer_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (v_order.customer_id, 'Ongkos kirim disetujui',
            'Pesanan ' || v_order.order_number || ' siap dibayar dengan ongkir Rp ' || p_shipping_cost::text || '.',
            'info', v_order.id::text);
  END IF;

  RETURN jsonb_build_object('order_id', p_order_id, 'shipping_cost', p_shipping_cost,
                            'grand_total', v_total, 'status', 'PENDING_PAYMENT');
END;
$fn$;
REVOKE ALL ON FUNCTION public.approve_order_shipping(uuid,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_order_shipping(uuid,bigint) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. update_order_status: izinkan pembatalan pesanan yang menunggu approval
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
       OR (v_from = 'PENDING_APPROVAL' AND p_status IN ('CANCELLED','FAILED'))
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
-- 5. Reservasi pesanan yang menunggu approval juga berakhir otomatis
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_reservations()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE r record; v_count integer := 0;
BEGIN
  FOR r IN
    SELECT id FROM public.orders
     WHERE order_status IN ('PENDING_PAYMENT','PENDING_APPROVAL')
       AND payment_status = 'PENDING'
       AND reservation_expires_at IS NOT NULL AND reservation_expires_at < now()
  LOOP
    PERFORM public.mark_payment_failed(r.id, 'EXPIRED', NULL);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$fn$;
REVOKE ALL ON FUNCTION public.expire_reservations() FROM PUBLIC, anon, authenticated;

COMMIT;
