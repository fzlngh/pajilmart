-- -----------------------------------------------------------------------------
-- 011_distance_based_shipping.sql
--
-- Ongkos kirim dihitung dari jarak dan jumlah barang:
--   - 1 km pertama: Rp5.000
--   - setiap 1 km berikutnya (dibulatkan ke atas): +Rp5.000
--   - setiap 5 barang berikutnya setelah 5 barang pertama: +Rp10.000
--
-- Contoh: 2,2 km dengan 6 barang
--   ceil(2,2) = 3 km  -> 5.000 + 2 x 5.000 = 15.000
--   6 barang          -> 1 kelompok tambahan x 10.000 = 10.000
--   total ongkir      = 25.000
--
-- Checkout tidak lagi memakai tarif flat. Kasir dengan sesi aktif atau admin
-- mengisi jarak saat menyetujui pengiriman, lalu server menghitung ongkir final.
-- -----------------------------------------------------------------------------

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Simpan jarak pengiriman per pesanan
-- -----------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shipping_distance_km numeric(6,2);

ALTER TABLE public.orders
  DROP CONSTRAINT IF EXISTS orders_shipping_distance_check;
ALTER TABLE public.orders
  ADD CONSTRAINT orders_shipping_distance_check
  CHECK (shipping_distance_km IS NULL OR shipping_distance_km > 0);

-- -----------------------------------------------------------------------------
-- 2. Fungsi perhitungan ongkir (dipakai server saat approval)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calculate_shipping_cost(
  p_distance_km numeric,
  p_total_items integer
)
RETURNS bigint LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog
AS $fn$
DECLARE
  v_km integer;
  v_extra_km bigint;
  v_extra_item_groups bigint;
BEGIN
  IF p_distance_km IS NULL OR p_distance_km <= 0 OR p_distance_km > 1000 THEN
    RAISE EXCEPTION 'Invalid shipping distance' USING ERRCODE = '22023';
  END IF;
  IF p_total_items IS NULL OR p_total_items < 1 THEN
    RAISE EXCEPTION 'Invalid item count' USING ERRCODE = '22023';
  END IF;

  v_km := GREATEST(1, CEIL(p_distance_km))::integer;
  v_extra_km := v_km - 1;
  v_extra_item_groups := (p_total_items - 1) / 5;

  RETURN 5000 + (v_extra_km * 5000) + (v_extra_item_groups * 10000);
END;
$fn$;
REVOKE ALL ON FUNCTION public.calculate_shipping_cost(numeric,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.calculate_shipping_cost(numeric,integer) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Checkout: delivery belum memasukkan ongkir (dihitung saat approval)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calculate_order_totals(
  p_items jsonb,
  p_fulfillment text DEFAULT 'pickup',
  p_address_id uuid DEFAULT NULL,
  p_coupon_code text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_item jsonb;
  v_snapshot jsonb := '[]'::jsonb;
  v_subtotal bigint := 0;
  v_discount bigint := 0;
  v_tax bigint := 0;
  v_shipping bigint := 0;
  v_settings public.store_settings;
  v_price bigint;
  v_qty integer;
  v_variant_name text;
  v_coupon public.coupons;
  v_product_name text;
  v_sku text;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Items must contain between 1 and 100 rows' USING ERRCODE = '22023';
  END IF;
  IF p_fulfillment NOT IN ('pickup','delivery') THEN
    RAISE EXCEPTION 'Invalid fulfillment type' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_settings FROM public.store_settings WHERE id = 1;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    IF jsonb_typeof(v_item -> 'product_id') <> 'number'
       OR jsonb_typeof(v_item -> 'quantity') <> 'number'
       OR (v_item ->> 'quantity') !~ '^[1-9][0-9]{0,5}$' THEN
      RAISE EXCEPTION 'Invalid item payload' USING ERRCODE = '22023';
    END IF;
    v_qty := (v_item ->> 'quantity')::integer;
    IF v_qty > 100000 THEN
      RAISE EXCEPTION 'Quantity exceeds limit' USING ERRCODE = '22023';
    END IF;

    SELECT p.nama, p.harga, p.sku INTO v_product_name, v_price, v_sku
    FROM public.products p WHERE p.id = (v_item ->> 'product_id')::bigint AND p.is_active;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Product % is not available', v_item ->> 'product_id' USING ERRCODE = 'P0002';
    END IF;

    v_variant_name := NULL;
    IF v_item ? 'variant_id' AND jsonb_typeof(v_item -> 'variant_id') = 'string'
       AND v_item ->> 'variant_id' <> '' THEN
      SELECT p.harga + COALESCE(v.price_adjustment, 0), v.name
        INTO v_price, v_variant_name
      FROM public.products p
      JOIN public.product_variants v
        ON v.id = (v_item ->> 'variant_id')::uuid
       AND v.product_id = p.id
       AND v.is_active
      WHERE p.id = (v_item ->> 'product_id')::bigint;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Variant is not available' USING ERRCODE = 'P0002';
      END IF;
    END IF;

    v_snapshot := v_snapshot || jsonb_build_object(
      'product_id', (v_item ->> 'product_id')::bigint,
      'variant_id', CASE WHEN v_item ? 'variant_id' AND v_item ->> 'variant_id' <> ''
                         THEN (v_item ->> 'variant_id')::uuid ELSE NULL END,
      'product_name', v_product_name,
      'sku', v_sku,
      'variant_name', v_variant_name,
      'quantity', v_qty,
      'unit_price', v_price,
      'line_total', v_price::bigint * v_qty::bigint
    );
    v_subtotal := v_subtotal + v_price::bigint * v_qty::bigint;
  END LOOP;

  IF p_coupon_code IS NOT NULL AND btrim(p_coupon_code) <> '' THEN
    SELECT * INTO v_coupon FROM public.coupons
    WHERE code = upper(btrim(p_coupon_code)) AND is_active
      AND (starts_at IS NULL OR starts_at <= now())
      AND (ends_at IS NULL OR ends_at >= now())
      AND (usage_limit IS NULL OR used_count < usage_limit);
    IF FOUND THEN
      IF v_subtotal >= v_coupon.min_subtotal THEN
        IF v_coupon.type = 'percent' THEN
          v_discount := round(v_subtotal::numeric * LEAST(v_coupon.value,100)::numeric / 100)::bigint;
          IF v_coupon.max_discount IS NOT NULL THEN
            v_discount := LEAST(v_discount, v_coupon.max_discount);
          END IF;
        ELSIF v_coupon.type = 'fixed' THEN
          v_discount := LEAST(v_coupon.value, v_subtotal);
        ELSE
          -- Ongkir delivery baru dihitung saat approval; coupon gratis ongkir
          -- tetap dihormati di approve_order_shipping().
          v_discount := 0;
          v_shipping := 0;
        END IF;
      END IF;
    END IF;
  END IF;

  IF p_fulfillment = 'delivery' AND p_address_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.customer_addresses a WHERE a.id = p_address_id AND a.customer_id = auth.uid()) THEN
      RAISE EXCEPTION 'Shipping address is not valid' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_tax := round((v_subtotal - v_discount)::numeric * v_settings.tax_percent::numeric / 100)::bigint;

  RETURN jsonb_build_object(
    'items', v_snapshot,
    'subtotal', v_subtotal,
    'discount_total', v_discount,
    'tax_total', v_tax,
    'shipping_cost', v_shipping,
    'service_fee', v_settings.service_fee,
    'grand_total', v_subtotal - v_discount + v_tax + v_shipping + v_settings.service_fee,
    'coupon_id', CASE WHEN p_coupon_code IS NULL OR btrim(p_coupon_code) = '' THEN NULL ELSE v_coupon.id END
  );
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.calculate_order_totals(jsonb,text,uuid,text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. Approval pengiriman memakai jarak (km) dan menghitung ongkir di server
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.approve_order_shipping(uuid,bigint);

CREATE OR REPLACE FUNCTION public.approve_order_shipping(
  p_order_id uuid,
  p_distance_km numeric
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_order public.orders;
  v_total bigint;
  v_items integer;
  v_distance numeric(6,2);
  v_shipping bigint;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'Staff only' USING ERRCODE = '42501'; END IF;
  IF p_distance_km IS NULL OR p_distance_km <= 0 OR p_distance_km > 1000 THEN
    RAISE EXCEPTION 'Invalid shipping distance' USING ERRCODE = '22023';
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

  SELECT COALESCE(SUM(quantity), 0)::integer INTO v_items
    FROM public.order_items WHERE order_id = p_order_id;
  IF v_items < 1 THEN
    RAISE EXCEPTION 'Pesanan tidak memiliki item' USING ERRCODE = '22023';
  END IF;

  v_distance := round(p_distance_km, 2);
  v_shipping := public.calculate_shipping_cost(v_distance, v_items);

  -- Kupon gratis ongkir membuat ongkir final menjadi Rp0.
  IF EXISTS (
    SELECT 1
      FROM public.coupon_redemptions cr
      JOIN public.coupons c ON c.id = cr.coupon_id
     WHERE cr.order_id = p_order_id
       AND c.type = 'free_shipping'
  ) THEN
    v_shipping := 0;
  END IF;

  v_total := v_order.subtotal - v_order.discount_total + v_order.tax_total
             + v_shipping + v_order.service_fee;
  IF v_total < 0 THEN
    RAISE EXCEPTION 'Invalid order total' USING ERRCODE = '22023';
  END IF;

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
    auth.uid(),
    'order.shipping_approved',
    'orders',
    p_order_id::text,
    jsonb_build_object('shipping_distance_km', v_order.shipping_distance_km,
                       'shipping_cost', v_order.shipping_cost,
                       'grand_total', v_order.grand_total,
                       'order_status', v_order.order_status),
    jsonb_build_object('shipping_distance_km', v_distance,
                       'shipping_cost', v_shipping,
                       'grand_total', v_total,
                       'order_status', 'PENDING_PAYMENT')
  );

  IF v_order.customer_id IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, title, body, type, reference_id)
    VALUES (v_order.customer_id, 'Ongkos kirim disetujui',
            'Pesanan ' || v_order.order_number || ' siap dibayar. Jarak ' || v_distance::text
            || ' km, ' || v_items::text || ' barang, ongkir Rp ' || v_shipping::text || '.',
            'info', v_order.id::text);
  END IF;

  RETURN jsonb_build_object('order_id', p_order_id,
                            'shipping_distance_km', v_distance,
                            'total_items', v_items,
                            'shipping_cost', v_shipping,
                            'grand_total', v_total,
                            'status', 'PENDING_PAYMENT');
END;
$fn$;
REVOKE ALL ON FUNCTION public.approve_order_shipping(uuid,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_order_shipping(uuid,numeric) TO authenticated;

COMMIT;
