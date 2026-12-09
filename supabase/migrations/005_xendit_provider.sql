-- Xendit migration: mengganti provider pembayaran Midtrans dengan Xendit.
-- Aman dijalankan ulang. Jalankan setelah migration 001-004.
begin;

update public.payments set provider = 'xendit' where provider = 'midtrans';
update public.payment_events set provider = 'xendit' where provider = 'midtrans';

alter table public.payments drop constraint if exists payments_provider_check;
alter table public.payments add constraint payments_provider_check
  check (provider in ('xendit','cash','other','midtrans'));
alter table public.payment_events drop constraint if exists payment_events_provider_check;
alter table public.payment_events add constraint payment_events_provider_check
  check (provider in ('xendit','midtrans','other'));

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

  v_number := 'INV-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(replace(gen_random_uuid()::text,'-','') FROM 1 FOR 8));

  INSERT INTO public.orders (
    order_number, customer_id, channel, fulfillment_type, shipping_address_snapshot,
    subtotal, discount_total, tax_total, shipping_cost, service_fee, grand_total,
    idempotency_key, reservation_expires_at, notes
  )
  VALUES (
    v_number, v_uid, 'online', p_fulfillment, v_address,
    (v_totals ->> 'subtotal')::bigint, (v_totals ->> 'discount_total')::bigint,
    (v_totals ->> 'tax_total')::bigint, (v_totals ->> 'shipping_cost')::bigint,
    (v_totals ->> 'service_fee')::bigint, (v_totals ->> 'grand_total')::bigint,
    p_idempotency_key, now() + interval '30 minutes', p_notes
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

  PERFORM public.reserve_stock(p_items, v_order_id, now() + interval '30 minutes');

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

CREATE OR REPLACE FUNCTION public.handle_payment_notification(
  p_order_number text,
  p_transaction_status text,
  p_status_code text,
  p_gross_amount bigint,
  p_fraud_status text,
  p_provider_transaction_id text,
  p_raw_event jsonb
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_order public.orders;
  v_event_key text;
  v_payment_id uuid;
  v_inserted uuid;
  v_status text;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE order_number = p_order_number FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown order_id %', p_order_number USING ERRCODE = 'P0002'; END IF;

  v_event_key := COALESCE(p_provider_transaction_id, p_order_number) || ':' || p_transaction_status || ':' || COALESCE(p_status_code, '');

  INSERT INTO public.payment_events (event_key, provider, order_id, payload, processed)
  VALUES (v_event_key, 'xendit', v_order.id, p_raw_event, false)
  ON CONFLICT (event_key) DO NOTHING
  RETURNING id INTO v_inserted;

  IF v_inserted IS NULL THEN RETURN NULL; END IF;

  v_status := upper(p_transaction_status);
  IF v_status IN ('SETTLEMENT','CAPTURE') AND (p_fraud_status IS NULL OR p_fraud_status <> 'challenge') THEN
    v_payment_id := public.mark_order_paid(
      v_order.id, 'xendit', p_transaction_status,
      p_order_number, p_provider_transaction_id, p_gross_amount, p_raw_event);
  ELSIF v_status IN ('DENY','CANCEL','EXPIRED','FAILURE','FAILED') THEN
    PERFORM public.mark_payment_failed(v_order.id, v_status, p_raw_event);
  ELSIF v_status = 'REFUND' THEN
    UPDATE public.orders SET payment_status = 'REFUNDED', updated_at = now() WHERE id = v_order.id;
  END IF;

  UPDATE public.payment_events SET processed = true WHERE id = v_inserted;
  RETURN v_payment_id;
END;
$fn$;
REVOKE ALL ON FUNCTION public.handle_payment_notification(text,text,text,bigint,text,text,jsonb)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pos_checkout(
  p_items jsonb,
  p_payment_method text,
  p_paid_amount bigint,
  p_session_id uuid,
  p_customer_id uuid,
  p_idempotency_key text,
  p_discount bigint DEFAULT 0
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_uid uuid;
  v_existing uuid;
  v_totals jsonb;
  v_order_id uuid;
  v_item jsonb;
  v_number text;
  v_session public.cashier_sessions;
  v_total bigint;
  v_settings public.store_settings;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL OR NOT public.is_staff() THEN
    RAISE EXCEPTION 'Cashier or admin access required' USING ERRCODE = '42501';
  END IF;
  IF p_idempotency_key IS NULL OR char_length(p_idempotency_key) < 8 THEN
    RAISE EXCEPTION 'Invalid idempotency key' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_existing FROM public.orders WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN RETURN v_existing; END IF;

  IF p_session_id IS NOT NULL THEN
    SELECT * INTO v_session FROM public.cashier_sessions WHERE id = p_session_id FOR UPDATE;
    IF NOT FOUND OR v_session.status <> 'OPEN' THEN
      RAISE EXCEPTION 'Cashier session is not open' USING ERRCODE = '22023';
    END IF;
    IF v_session.cashier_id <> v_uid AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Session belongs to another cashier' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_totals := public.calculate_order_totals(p_items, 'pickup', NULL, NULL);
  SELECT * INTO v_settings FROM public.store_settings WHERE id = 1;
  v_total := GREATEST(0, (v_totals ->> 'grand_total')::bigint - COALESCE(p_discount,0));

  IF p_payment_method = 'cash' AND p_paid_amount < v_total THEN
    RAISE EXCEPTION 'Cash received is less than the total' USING ERRCODE = '22023';
  END IF;

  v_number := 'POS-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(replace(gen_random_uuid()::text,'-','') FROM 1 FOR 8));

  INSERT INTO public.orders (
    order_number, customer_id, cashier_id, cashier_session_id, channel,
    fulfillment_type, subtotal, discount_total, tax_total, shipping_cost, service_fee,
    grand_total, order_status, payment_status, idempotency_key
  )
  VALUES (
    v_number, p_customer_id, v_uid, p_session_id, 'pos', 'pickup',
    (v_totals ->> 'subtotal')::bigint,
    (v_totals ->> 'discount_total')::bigint + COALESCE(p_discount,0),
    (v_totals ->> 'tax_total')::bigint, 0, v_settings.service_fee, v_total,
    CASE WHEN p_payment_method = 'cash' THEN 'CONFIRMED' ELSE 'PENDING_PAYMENT' END,
    CASE WHEN p_payment_method = 'cash' THEN 'PAID' ELSE 'PENDING' END,
    p_idempotency_key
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

  INSERT INTO public.payments (
    order_id, provider, payment_method, provider_order_id, gross_amount,
    transaction_status, paid_at
  )
  VALUES (
    v_order_id,
    CASE WHEN p_payment_method = 'cash' THEN 'cash' ELSE 'xendit' END,
    p_payment_method, CASE WHEN p_payment_method = 'cash' THEN NULL ELSE v_number END,
    v_total,
    CASE WHEN p_payment_method = 'cash' THEN 'SETTLEMENT' ELSE 'PENDING' END,
    CASE WHEN p_payment_method = 'cash' THEN now() ELSE NULL END
  );

  IF p_payment_method = 'cash' THEN
    PERFORM public.commit_stock(v_order_id);
    PERFORM public.issue_receipt(v_order_id);
  ELSE
    UPDATE public.orders SET reservation_expires_at = now() + interval '30 minutes' WHERE id = v_order_id;
    PERFORM public.reserve_stock(p_items, v_order_id, now() + interval '30 minutes');
  END IF;

  RETURN v_order_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.pos_checkout(jsonb,text,bigint,uuid,uuid,text,bigint) TO authenticated;

grant execute on function public.create_order(jsonb,text,uuid,text,text,text) to service_role;
grant execute on function public.handle_payment_notification(text,text,text,bigint,text,text,jsonb) to service_role;
grant execute on function public.pos_checkout(jsonb,text,bigint,uuid,uuid,text,bigint) to service_role;

commit;
