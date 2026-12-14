-- Store Google Places coordinates, calculate route-based delivery charges, and
-- let customers confirm receipt after staff marks a delivery as shipped.
BEGIN;

ALTER TABLE public.customer_addresses
  ADD COLUMN IF NOT EXISTS google_place_id text,
  ADD COLUMN IF NOT EXISTS latitude double precision,
  ADD COLUMN IF NOT EXISTS longitude double precision;

ALTER TABLE public.customer_addresses
  DROP CONSTRAINT IF EXISTS customer_addresses_coordinates_pair_check;
ALTER TABLE public.customer_addresses
  ADD CONSTRAINT customer_addresses_coordinates_pair_check
  CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (
      latitude IS NOT NULL
      AND longitude IS NOT NULL
      AND latitude BETWEEN -90 AND 90
      AND longitude BETWEEN -180 AND 180
    )
  );

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS shipping_origin_place_id text,
  ADD COLUMN IF NOT EXISTS shipping_origin_latitude double precision,
  ADD COLUMN IF NOT EXISTS shipping_origin_longitude double precision;

ALTER TABLE public.store_settings
  DROP CONSTRAINT IF EXISTS store_settings_shipping_origin_pair_check;
ALTER TABLE public.store_settings
  ADD CONSTRAINT store_settings_shipping_origin_pair_check
  CHECK (
    (shipping_origin_latitude IS NULL AND shipping_origin_longitude IS NULL)
    OR (
      shipping_origin_latitude IS NOT NULL
      AND shipping_origin_longitude IS NOT NULL
      AND shipping_origin_latitude BETWEEN -90 AND 90
      AND shipping_origin_longitude BETWEEN -180 AND 180
    )
  );

-- Called only by the trusted checkout API after it calculates a Google Routes
-- distance. The server role is the only role allowed to execute this function.
CREATE OR REPLACE FUNCTION public.apply_order_shipping_quote(
  p_order_id uuid,
  p_customer_id uuid,
  p_distance_km numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE
  v_order public.orders;
  v_items integer;
  v_distance numeric(6,2);
  v_shipping bigint;
  v_total bigint;
BEGIN
  IF p_distance_km IS NULL OR p_distance_km <= 0 OR p_distance_km > 1000 THEN
    RAISE EXCEPTION 'Invalid route distance' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_order
    FROM public.orders
   WHERE id = p_order_id AND customer_id = p_customer_id
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;
  IF v_order.fulfillment_type <> 'delivery' THEN
    RAISE EXCEPTION 'Order is not a delivery order' USING ERRCODE = '22023';
  END IF;
  IF v_order.order_status = 'PENDING_PAYMENT' AND v_order.shipping_distance_km IS NOT NULL THEN
    RETURN jsonb_build_object(
      'order_id', v_order.id,
      'shipping_distance_km', v_order.shipping_distance_km,
      'shipping_cost', v_order.shipping_cost,
      'grand_total', v_order.grand_total,
      'status', v_order.order_status
    );
  END IF;
  IF v_order.order_status <> 'PENDING_APPROVAL' OR v_order.payment_status <> 'PENDING' THEN
    RAISE EXCEPTION 'Order is not awaiting a shipping quote' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(SUM(quantity), 0)::integer
    INTO v_items
    FROM public.order_items
   WHERE order_id = p_order_id;
  IF v_items < 1 THEN RAISE EXCEPTION 'Order has no items' USING ERRCODE = '22023'; END IF;

  v_distance := round(p_distance_km, 2);
  v_shipping := public.calculate_shipping_cost(v_distance, v_items);

  IF EXISTS (
    SELECT 1
      FROM public.coupon_redemptions cr
      JOIN public.coupons c ON c.id = cr.coupon_id
     WHERE cr.order_id = p_order_id AND c.type = 'free_shipping'
  ) THEN
    v_shipping := 0;
  END IF;

  v_total := v_order.subtotal - v_order.discount_total + v_order.tax_total
             + v_shipping + v_order.service_fee;

  UPDATE public.orders
     SET shipping_distance_km = v_distance,
         shipping_cost = v_shipping,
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
    p_customer_id,
    'order.shipping_quote_applied',
    'orders',
    p_order_id::text,
    jsonb_build_object('order_status', v_order.order_status),
    jsonb_build_object(
      'shipping_distance_km', v_distance,
      'shipping_cost', v_shipping,
      'grand_total', v_total,
      'order_status', 'PENDING_PAYMENT'
    )
  );

  RETURN jsonb_build_object(
    'order_id', p_order_id,
    'shipping_distance_km', v_distance,
    'shipping_cost', v_shipping,
    'grand_total', v_total,
    'status', 'PENDING_PAYMENT'
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.apply_order_shipping_quote(uuid,uuid,numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_order_shipping_quote(uuid,uuid,numeric)
  TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_order_delivery(p_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE
  v_order public.orders;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order
    FROM public.orders
   WHERE id = p_order_id AND customer_id = auth.uid()
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;
  IF v_order.fulfillment_type <> 'delivery'
     OR v_order.order_status <> 'SHIPPED'
     OR v_order.payment_status <> 'PAID' THEN
    RAISE EXCEPTION 'Only a paid, shipped delivery can be confirmed' USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
     SET order_status = 'COMPLETED', updated_at = now()
   WHERE id = p_order_id;

  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data)
  VALUES (
    auth.uid(),
    'order.delivery_confirmed',
    'orders',
    p_order_id::text,
    jsonb_build_object('order_status', 'SHIPPED'),
    jsonb_build_object('order_status', 'COMPLETED')
  );

  INSERT INTO public.notifications (user_id, title, body, type, reference_id)
  VALUES (
    auth.uid(),
    'Pesanan diterima',
    'Penerimaan pesanan ' || v_order.order_number || ' telah dikonfirmasi.',
    'success',
    v_order.id::text
  );

  RETURN jsonb_build_object('order_id', p_order_id, 'status', 'COMPLETED');
END;
$fn$;
REVOKE ALL ON FUNCTION public.confirm_order_delivery(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_order_delivery(uuid) TO authenticated;

-- Keep delivery completion behind the customer's confirmation RPC, even when
-- staff calls update_order_status directly instead of using the admin API.
CREATE OR REPLACE FUNCTION public.update_order_status(p_order_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $fn$
DECLARE
  v_order public.orders;
BEGIN
  IF NOT public.is_staff() THEN
    RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_order.fulfillment_type = 'delivery' THEN
    IF p_status IN ('DELIVERED', 'COMPLETED') THEN
      RAISE EXCEPTION 'Customer must confirm delivery' USING ERRCODE = '42501';
    END IF;
    IF v_order.order_status = 'PROCESSING'
       AND p_status NOT IN ('SHIPPED', 'CANCELLED') THEN
      RAISE EXCEPTION 'Delivery must be marked shipped by staff' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF NOT (
       v_order.order_status = p_status
       OR (v_order.order_status = 'PENDING_APPROVAL' AND p_status IN ('CANCELLED','FAILED'))
       OR (v_order.order_status = 'CONFIRMED' AND p_status IN ('PROCESSING','CANCELLED','FAILED'))
       OR (v_order.order_status = 'PROCESSING' AND p_status IN ('READY_FOR_PICKUP','SHIPPED','CANCELLED'))
       OR (v_order.order_status = 'READY_FOR_PICKUP' AND p_status IN ('COMPLETED','CANCELLED'))
       OR (v_order.order_status = 'SHIPPED' AND p_status IN ('DELIVERED','RETURN_REQUESTED'))
       OR (v_order.order_status = 'DELIVERED' AND p_status IN ('COMPLETED','RETURN_REQUESTED'))
       OR (v_order.order_status = 'RETURN_REQUESTED' AND p_status IN ('RETURNED','COMPLETED'))
       OR (v_order.order_status = 'PENDING_PAYMENT' AND p_status IN ('CANCELLED','FAILED'))
  ) THEN
    RAISE EXCEPTION 'Invalid status transition: % -> %', v_order.order_status, p_status
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.orders
     SET order_status = p_status,
         pickup_token = CASE WHEN p_status IN ('COMPLETED','CANCELLED') THEN NULL ELSE pickup_token END,
         updated_at = now()
   WHERE id = p_order_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid,text) TO authenticated;

COMMIT;
