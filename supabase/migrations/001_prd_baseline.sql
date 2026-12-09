-- =============================================================================
-- Integrated Commerce Management System — baseline PRD migration
-- Jalankan file ini di Supabase SQL Editor SETELAH supabase/schema.sql.
-- Aman dijalankan ulang (idempotent).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Legacy order tables are preserved for audit but renamed so the new
--    commerce domain can use the PRD table names.
-- -----------------------------------------------------------------------------
DO $legacy$
DECLARE
  pol record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'orders'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'order_number'
  ) THEN
    FOR pol IN
      SELECT policyname, tablename FROM pg_catalog.pg_policies
      WHERE schemaname = 'public' AND tablename IN ('orders', 'order_items')
    LOOP
      EXECUTE pg_catalog.format('DROP POLICY %I ON public.%I', pol.policyname,
        CASE WHEN pol.tablename = 'orders' THEN 'orders' ELSE 'order_items' END);
    END LOOP;
    ALTER TABLE public.order_items RENAME TO legacy_order_items;
    ALTER TABLE public.orders RENAME TO legacy_orders;
  END IF;
END;
$legacy$;

-- -----------------------------------------------------------------------------
-- 1. Shared helpers
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_cashier()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = auth.uid() AND p.role = 'kasir' AND p.is_active
  );
$fn$;
REVOKE ALL ON FUNCTION public.is_cashier() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_cashier() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE p.id = auth.uid() AND p.role IN ('admin','kasir') AND p.is_active
  );
$fn$;
REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;

CREATE OR REPLACE FUNCTION public.log_audit(
  p_action text, p_entity text, p_entity_id text,
  p_before jsonb DEFAULT NULL, p_after jsonb DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
BEGIN
  INSERT INTO public.audit_logs (actor_id, action, entity, entity_id, before_data, after_data, reason)
  VALUES (auth.uid(), p_action, p_entity, p_entity_id, p_before, p_after, p_reason);
END;
$fn$;
REVOKE ALL ON FUNCTION public.log_audit(text,text,text,jsonb,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_audit(text,text,text,jsonb,jsonb,text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 2. Profile extensions and catalog tables
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS phone text CHECK (phone IS NULL OR char_length(phone) <= 30),
  ADD COLUMN IF NOT EXISTS avatar_url text CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 2048);

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sku text CHECK (sku IS NULL OR char_length(sku) <= 80),
  ADD COLUMN IF NOT EXISTS barcode text CHECK (barcode IS NULL OR char_length(barcode) <= 80),
  ADD COLUMN IF NOT EXISTS description text CHECK (description IS NULL OR char_length(description) <= 2000),
  ADD COLUMN IF NOT EXISTS weight_gram integer NOT NULL DEFAULT 0 CHECK (weight_gram >= 0),
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS category_id uuid,
  ADD COLUMN IF NOT EXISTS min_stock integer NOT NULL DEFAULT 0 CHECK (min_stock >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS products_sku_idx ON public.products (sku) WHERE sku IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS products_barcode_idx ON public.products (barcode) WHERE barcode IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_is_active_idx ON public.products (is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS products_category_idx ON public.products (category_id);

CREATE TABLE IF NOT EXISTS public.categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]{1,100}$'),
  description text,
  parent_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id bigint NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  path text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_images_product_idx ON public.product_images (product_id, position);

CREATE TABLE IF NOT EXISTS public.product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id bigint NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  sku text,
  price_adjustment bigint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_variants_product_idx ON public.product_variants (product_id);

CREATE TABLE IF NOT EXISTS public.product_price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id bigint NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  old_price bigint NOT NULL,
  new_price bigint NOT NULL,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_price_history_product_idx ON public.product_price_history (product_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. Inventory (on_hand / reserved) and movement ledger
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inventory (
  product_id bigint PRIMARY KEY REFERENCES public.products(id) ON DELETE CASCADE,
  on_hand integer NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved integer NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_no_negative_available CHECK (on_hand - reserved >= 0)
);

INSERT INTO public.inventory (product_id, on_hand)
SELECT p.id, GREATEST(p.stok, 0) FROM public.products p
ON CONFLICT (product_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id bigint NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  change_amount integer NOT NULL,
  movement_type text NOT NULL CHECK (movement_type IN ('in','out','reserve','release','adjustment')),
  reference_type text,
  reference_id text,
  reason text,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_movements_product_idx ON public.inventory_movements (product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inventory_movements_ref_idx ON public.inventory_movements (reference_type, reference_id);

-- Keep the legacy products.stok column as a read mirror of inventory.on_hand.
CREATE OR REPLACE FUNCTION public.sync_inventory_to_product()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
BEGIN
  UPDATE public.products SET stok = NEW.on_hand WHERE id = NEW.product_id;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS inventory_sync_product ON public.inventory;
CREATE TRIGGER inventory_sync_product
  AFTER INSERT OR UPDATE OF on_hand ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.sync_inventory_to_product();

CREATE OR REPLACE FUNCTION public.ensure_inventory_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
BEGIN
  INSERT INTO public.inventory (product_id, on_hand)
  VALUES (NEW.id, GREATEST(NEW.stok, 0))
  ON CONFLICT (product_id) DO NOTHING;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS products_create_inventory ON public.products;
CREATE TRIGGER products_create_inventory
  AFTER INSERT ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.ensure_inventory_row();

-- -----------------------------------------------------------------------------
-- 4. Customers, carts and commerce orders
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 50),
  recipient_name text NOT NULL CHECK (char_length(btrim(recipient_name)) BETWEEN 1 AND 100),
  phone text NOT NULL CHECK (char_length(btrim(phone)) BETWEEN 6 AND 30),
  address_line text NOT NULL CHECK (char_length(btrim(address_line)) BETWEEN 5 AND 300),
  city text NOT NULL CHECK (char_length(btrim(city)) BETWEEN 2 AND 100),
  postal_code text NOT NULL DEFAULT '',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS addresses_customer_idx ON public.customer_addresses (customer_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS addresses_one_default ON public.customer_addresses (customer_id) WHERE is_default;

CREATE TABLE IF NOT EXISTS public.carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cart_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id uuid NOT NULL REFERENCES public.carts(id) ON DELETE CASCADE,
  product_id bigint NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cart_id, product_id, variant_id)
);
CREATE INDEX IF NOT EXISTS cart_items_cart_idx ON public.cart_items (cart_id);

-- Created before orders because orders references an active cashier session.
CREATE TABLE IF NOT EXISTS public.cashier_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cashier_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  opening_cash bigint NOT NULL CHECK (opening_cash >= 0),
  expected_closing_cash bigint,
  actual_closing_cash bigint,
  cash_sales_total bigint NOT NULL DEFAULT 0,
  non_cash_sales_total bigint NOT NULL DEFAULT 0,
  difference bigint,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  notes text,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS sessions_cashier_idx ON public.cashier_sessions (cashier_id, opened_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_one_open ON public.cashier_sessions (cashier_id) WHERE status = 'OPEN';

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number text NOT NULL UNIQUE,
  customer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cashier_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cashier_session_id uuid REFERENCES public.cashier_sessions(id) ON DELETE SET NULL,
  channel text NOT NULL DEFAULT 'online' CHECK (channel IN ('online','pos','admin')),
  fulfillment_type text NOT NULL DEFAULT 'pickup' CHECK (fulfillment_type IN ('pickup','delivery')),
  shipping_address_snapshot jsonb,
  subtotal bigint NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_total bigint NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  tax_total bigint NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  shipping_cost bigint NOT NULL DEFAULT 0 CHECK (shipping_cost >= 0),
  service_fee bigint NOT NULL DEFAULT 0 CHECK (service_fee >= 0),
  grand_total bigint NOT NULL CHECK (grand_total >= 0),
  order_status text NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK (order_status IN (
    'PENDING_PAYMENT','CONFIRMED','PROCESSING','READY_FOR_PICKUP','SHIPPED',
    'DELIVERED','COMPLETED','CANCELLED','FAILED','RETURN_REQUESTED','RETURNED')),
  payment_status text NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN
    ('PENDING','PAID','EXPIRED','FAILED','CANCELLED','REFUNDED')),
  pickup_token text UNIQUE,
  idempotency_key text NOT NULL UNIQUE,
  reservation_expires_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_customer_idx ON public.orders (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_cashier_idx ON public.orders (cashier_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_idx ON public.orders (order_status, payment_status);
CREATE INDEX IF NOT EXISTS orders_created_idx ON public.orders (created_at DESC);
CREATE INDEX IF NOT EXISTS orders_session_idx ON public.orders (cashier_session_id);

CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id bigint REFERENCES public.products(id) ON DELETE SET NULL,
  variant_id uuid REFERENCES public.product_variants(id) ON DELETE SET NULL,
  product_name text NOT NULL,
  sku text,
  variant_name text,
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100000),
  unit_price bigint NOT NULL CHECK (unit_price >= 0),
  discount_total bigint NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  line_total bigint NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS order_items_product_idx ON public.order_items (product_id);

-- -----------------------------------------------------------------------------
-- 5. Payments, events, refunds, receipts
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('xendit','cash','other')),
  payment_method text NOT NULL DEFAULT 'pending',
  provider_order_id text UNIQUE,
  provider_transaction_id text UNIQUE,
  gross_amount bigint NOT NULL CHECK (gross_amount >= 0),
  transaction_status text NOT NULL DEFAULT 'PENDING',
  fraud_status text,
  paid_at timestamptz,
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_order_idx ON public.payments (order_id);
CREATE INDEX IF NOT EXISTS payments_status_idx ON public.payments (transaction_status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key text NOT NULL UNIQUE,
  provider text NOT NULL DEFAULT 'xendit',
  order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  payload jsonb NOT NULL,
  processed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  payment_id uuid REFERENCES public.payments(id) ON DELETE SET NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 500),
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN
    ('REQUESTED','APPROVED','PROCESSING','SUCCEEDED','FAILED')),
  provider_refund_id text,
  requested_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS refunds_order_idx ON public.refunds (order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  receipt_number text NOT NULL UNIQUE,
  public_token text NOT NULL UNIQUE,
  channel text NOT NULL,
  cashier_name text,
  store_name text NOT NULL,
  total bigint NOT NULL,
  payment_status text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.receipt_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id uuid NOT NULL REFERENCES public.receipts(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('print','reprint','verify')),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS receipt_events_receipt_idx ON public.receipt_events (receipt_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 6. Cashier sessions, coupons, loyalty, reviews, notifications, settings
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cash_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.cashier_sessions(id) ON DELETE RESTRICT,
  type text NOT NULL CHECK (type IN ('in','out')),
  amount bigint NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 200),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cash_movements_session_idx ON public.cash_movements (session_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{3,40}$'),
  type text NOT NULL CHECK (type IN ('percent','fixed','free_shipping')),
  value bigint NOT NULL CHECK (value >= 0),
  min_subtotal bigint NOT NULL DEFAULT 0,
  max_discount bigint,
  usage_limit integer,
  used_count integer NOT NULL DEFAULT 0,
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.coupon_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id uuid NOT NULL REFERENCES public.coupons(id) ON DELETE RESTRICT,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  discount_amount bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (coupon_id, order_id)
);

CREATE TABLE IF NOT EXISTS public.loyalty_points (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  points integer NOT NULL,
  reason text NOT NULL,
  reference_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS loyalty_customer_idx ON public.loyalty_points (customer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id bigint NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text,
  is_visible boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, customer_id)
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  type text NOT NULL DEFAULT 'info',
  is_read boolean NOT NULL DEFAULT false,
  reference_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON public.notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON public.audit_logs (entity, entity_id);

CREATE TABLE IF NOT EXISTS public.store_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  store_name text NOT NULL DEFAULT 'Toko Pajila',
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT 'admin@toko.local',
  tax_percent numeric(5,2) NOT NULL DEFAULT 0,
  service_fee bigint NOT NULL DEFAULT 0 CHECK (service_fee >= 0),
  shipping_flat bigint NOT NULL DEFAULT 0 CHECK (shipping_flat >= 0),
  currency text NOT NULL DEFAULT 'IDR',
  receipt_footer text NOT NULL DEFAULT 'Terima kasih telah berbelanja',
  pickup_enabled boolean NOT NULL DEFAULT true,
  delivery_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.store_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- updated_at triggers for the new tables
DO $triggers$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'inventory','carts','orders','payments','refunds','store_settings'
  ] LOOP
    EXECUTE pg_catalog.format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_set_updated_at', t);
    EXECUTE pg_catalog.format(
      'CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      t || '_set_updated_at', t);
  END LOOP;
END;
$triggers$;

-- -----------------------------------------------------------------------------
-- 7. Pricing / stock / order RPC functions (all atomic, server-side)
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
          v_discount := 0;
          v_shipping := v_settings.shipping_flat;
        END IF;
      END IF;
    END IF;
  END IF;

  IF p_fulfillment = 'delivery' AND v_shipping = 0 THEN
    v_shipping := v_settings.shipping_flat;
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

CREATE OR REPLACE FUNCTION public.reserve_stock(
  p_items jsonb, p_order_id uuid, p_expires timestamptz
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT (item.value ->> 'product_id')::bigint AS product_id,
           sum((item.value ->> 'quantity')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) AS item(value)
    GROUP BY 1 ORDER BY 1
  LOOP
    UPDATE public.inventory AS i
       SET reserved = i.reserved + r.qty, updated_at = now()
     WHERE i.product_id = r.product_id
       AND i.on_hand - i.reserved >= r.qty;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Insufficient stock for product %', r.product_id USING ERRCODE = '22000';
    END IF;
    INSERT INTO public.inventory_movements
      (product_id, change_amount, movement_type, reference_type, reference_id, reason, actor_id)
    VALUES (r.product_id, r.qty, 'reserve', 'order', p_order_id::text, 'Stock reservation', auth.uid());
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.reserve_stock(jsonb,uuid,timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.release_stock(p_order_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE r record;
BEGIN
  FOR r IN SELECT oi.product_id, oi.quantity FROM public.order_items oi WHERE oi.order_id = p_order_id LOOP
    UPDATE public.inventory
       SET reserved = GREATEST(0, reserved - r.quantity), updated_at = now()
     WHERE product_id = r.product_id;
    INSERT INTO public.inventory_movements
      (product_id, change_amount, movement_type, reference_type, reference_id, reason, actor_id)
    VALUES (r.product_id, r.quantity, 'release', 'order', p_order_id::text, 'Reservation released', auth.uid());
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.release_stock(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.commit_stock(p_order_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE r record;
BEGIN
  FOR r IN SELECT oi.product_id, oi.quantity FROM public.order_items oi WHERE oi.order_id = p_order_id LOOP
    UPDATE public.inventory
       SET on_hand = on_hand - r.quantity,
           reserved = GREATEST(0, reserved - r.quantity),
           updated_at = now()
     WHERE product_id = r.product_id AND on_hand >= r.quantity;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cannot commit stock for product %', r.product_id USING ERRCODE = '22000';
    END IF;
    INSERT INTO public.inventory_movements
      (product_id, change_amount, movement_type, reference_type, reference_id, reason, actor_id)
    VALUES (r.product_id, -r.quantity, 'out', 'order', p_order_id::text, 'Paid order', auth.uid());
  END LOOP;
END;
$fn$;
REVOKE ALL ON FUNCTION public.commit_stock(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.issue_receipt(p_order_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_order public.orders;
  v_token text;
  v_cashier text;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;
  SELECT r.public_token INTO v_token FROM public.receipts r WHERE r.order_id = p_order_id;
  IF FOUND THEN RETURN v_token; END IF;

  SELECT p.display_name INTO v_cashier FROM public.profiles p WHERE p.id = v_order.cashier_id;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  INSERT INTO public.receipts
    (order_id, receipt_number, public_token, channel, cashier_name, store_name, total, payment_status)
  VALUES (
    p_order_id,
    'STR-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substring(v_token FROM 1 FOR 8)),
    v_token, v_order.channel, v_cashier,
    (SELECT store_name FROM public.store_settings WHERE id = 1),
    v_order.grand_total, v_order.payment_status
  );
  RETURN v_token;
END;
$fn$;
REVOKE ALL ON FUNCTION public.issue_receipt(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_receipt(uuid) TO authenticated;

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
         reservation_expires_at = NULL, updated_at = now()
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

CREATE OR REPLACE FUNCTION public.mark_payment_failed(
  p_order_id uuid, p_status text, p_raw_event jsonb DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF v_order.payment_status = 'PAID' THEN RETURN; END IF;

  UPDATE public.payments
     SET transaction_status = p_status, raw_payload = COALESCE(p_raw_event, raw_payload), updated_at = now()
   WHERE order_id = p_order_id;
  UPDATE public.orders
     SET payment_status = CASE WHEN p_status = 'EXPIRED' THEN 'EXPIRED'
                               WHEN p_status = 'CANCELLED' THEN 'CANCELLED' ELSE 'FAILED' END,
         order_status = 'CANCELLED', updated_at = now()
   WHERE id = p_order_id AND payment_status <> 'PAID';
  PERFORM public.release_stock(p_order_id);
END;
$fn$;
REVOKE ALL ON FUNCTION public.mark_payment_failed(uuid,text,jsonb) FROM PUBLIC, anon, authenticated;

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

CREATE OR REPLACE FUNCTION public.expire_reservations()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE r record; v_count integer := 0;
BEGIN
  FOR r IN
    SELECT id FROM public.orders
     WHERE order_status = 'PENDING_PAYMENT' AND payment_status = 'PENDING'
       AND reservation_expires_at IS NOT NULL AND reservation_expires_at < now()
  LOOP
    PERFORM public.mark_payment_failed(r.id, 'EXPIRED', NULL);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$fn$;
REVOKE ALL ON FUNCTION public.expire_reservations() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.cancel_order_v2(
  p_order_id uuid, p_reason text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found' USING ERRCODE = 'P0002'; END IF;
  IF v_order.customer_id <> auth.uid() AND NOT public.is_staff() THEN
    RAISE EXCEPTION 'Not allowed to cancel this order' USING ERRCODE = '42501';
  END IF;
  IF v_order.payment_status = 'PAID' THEN
    RAISE EXCEPTION 'Paid orders require a refund process' USING ERRCODE = '22023';
  END IF;
  IF v_order.order_status IN ('CANCELLED','FAILED','COMPLETED') THEN
    RAISE EXCEPTION 'Order cannot be cancelled' USING ERRCODE = '22023';
  END IF;
  UPDATE public.orders
     SET order_status = 'CANCELLED', payment_status = 'CANCELLED', notes = COALESCE(p_reason, notes), updated_at = now()
   WHERE id = p_order_id;
  UPDATE public.payments SET transaction_status = 'CANCELLED', updated_at = now() WHERE order_id = p_order_id;
  PERFORM public.release_stock(p_order_id);
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.cancel_order_v2(uuid,text) TO authenticated;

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

  UPDATE public.orders SET order_status = p_status, updated_at = now() WHERE id = p_order_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid,text) TO authenticated;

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
  IF v_order.payment_status <> 'PAID' THEN
    RETURN jsonb_build_object('valid', false, 'message', 'Pembayaran belum terverifikasi');
  END IF;
  UPDATE public.orders
     SET order_status = 'COMPLETED', pickup_token = NULL, updated_at = now()
   WHERE id = v_order.id;
  RETURN jsonb_build_object('valid', true, 'order_number', v_order.order_number,
                            'total', v_order.grand_total, 'status', 'COMPLETED');
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.verify_pickup_token(text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 8. Cart RPCs
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_cart()
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_cart_id uuid; v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT id INTO v_cart_id FROM public.carts WHERE customer_id = v_uid;
  IF NOT FOUND THEN
    INSERT INTO public.carts (customer_id) VALUES (v_uid) RETURNING id INTO v_cart_id;
  END IF;
  RETURN v_cart_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.ensure_cart() TO authenticated;

CREATE OR REPLACE FUNCTION public.add_to_cart(
  p_product_id bigint, p_variant_id uuid, p_quantity integer
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_cart_id uuid; v_item_id uuid; v_available integer;
BEGIN
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 100000 THEN
    RAISE EXCEPTION 'Invalid quantity' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.products p WHERE p.id = p_product_id AND p.is_active) THEN
    RAISE EXCEPTION 'Product is not available' USING ERRCODE = 'P0002';
  END IF;
  SELECT i.on_hand - i.reserved INTO v_available FROM public.inventory i WHERE i.product_id = p_product_id;
  IF COALESCE(v_available,0) < p_quantity THEN
    RAISE EXCEPTION 'Insufficient stock' USING ERRCODE = '22000';
  END IF;
  v_cart_id := public.ensure_cart();
  INSERT INTO public.cart_items (cart_id, product_id, variant_id, quantity)
  VALUES (v_cart_id, p_product_id, p_variant_id, p_quantity)
  ON CONFLICT (cart_id, product_id, variant_id)
  DO UPDATE SET quantity = LEAST(100000, public.cart_items.quantity + EXCLUDED.quantity)
  RETURNING id INTO v_item_id;
  RETURN v_item_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.add_to_cart(bigint,uuid,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_cart_item(p_item_id uuid, p_quantity integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_cart_id uuid;
BEGIN
  v_cart_id := public.ensure_cart();
  IF p_quantity < 1 OR p_quantity > 100000 THEN
    DELETE FROM public.cart_items WHERE id = p_item_id AND cart_id = v_cart_id;
  ELSE
    UPDATE public.cart_items SET quantity = p_quantity WHERE id = p_item_id AND cart_id = v_cart_id;
  END IF;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.update_cart_item(uuid,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.clear_cart()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
BEGIN
  DELETE FROM public.cart_items WHERE cart_id = public.ensure_cart();
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.clear_cart() TO authenticated;

-- -----------------------------------------------------------------------------
-- 9. POS, cashier sessions and stock adjustment
-- -----------------------------------------------------------------------------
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

CREATE OR REPLACE FUNCTION public.open_cashier_session(p_opening_cash bigint, p_notes text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_id uuid;
BEGIN
  IF NOT (public.is_cashier() OR public.is_admin()) THEN
    RAISE EXCEPTION 'Cashier or admin access required' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.cashier_sessions (cashier_id, opening_cash, notes)
  VALUES (auth.uid(), p_opening_cash, p_notes)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.open_cashier_session(bigint,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.close_cashier_session(
  p_session_id uuid, p_actual_closing_cash bigint, p_notes text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE
  v_session public.cashier_sessions;
  v_cash bigint := 0;
  v_non_cash bigint := 0;
  v_movement bigint := 0;
  v_expected bigint;
BEGIN
  SELECT * INTO v_session FROM public.cashier_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND OR v_session.status <> 'OPEN' THEN
    RAISE EXCEPTION 'Session is not open' USING ERRCODE = '22023';
  END IF;
  IF v_session.cashier_id <> auth.uid() AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Session belongs to another cashier' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(sum(grand_total),0) INTO v_cash
    FROM public.orders o JOIN public.payments p ON p.order_id = o.id
   WHERE o.cashier_session_id = p_session_id AND p.provider = 'cash' AND o.payment_status = 'PAID';
  SELECT COALESCE(sum(grand_total),0) INTO v_non_cash
    FROM public.orders o JOIN public.payments p ON p.order_id = o.id
   WHERE o.cashier_session_id = p_session_id AND p.provider <> 'cash' AND o.payment_status = 'PAID';
  SELECT COALESCE(sum(CASE WHEN type = 'in' THEN amount ELSE -amount END),0) INTO v_movement
    FROM public.cash_movements WHERE session_id = p_session_id;

  v_expected := v_session.opening_cash + v_cash + v_movement;
  UPDATE public.cashier_sessions
     SET status = 'CLOSED', closed_at = now(), actual_closing_cash = p_actual_closing_cash,
         expected_closing_cash = v_expected, cash_sales_total = v_cash,
         non_cash_sales_total = v_non_cash, difference = p_actual_closing_cash - v_expected,
         notes = COALESCE(p_notes, notes), approved_by = CASE WHEN public.is_admin() THEN auth.uid() ELSE NULL END
   WHERE id = p_session_id;
  RETURN p_session_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.close_cashier_session(uuid,bigint,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_cash_movement(
  p_session_id uuid, p_type text, p_amount bigint, p_reason text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
DECLARE v_session public.cashier_sessions; v_id uuid;
BEGIN
  SELECT * INTO v_session FROM public.cashier_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND OR v_session.status <> 'OPEN' THEN RAISE EXCEPTION 'Session is not open' USING ERRCODE = '22023'; END IF;
  IF v_session.cashier_id <> auth.uid() AND NOT public.is_admin() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.cash_movements (session_id, type, amount, reason, actor_id)
  VALUES (p_session_id, p_type, p_amount, p_reason, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.record_cash_movement(uuid,text,bigint,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.adjust_stock(
  p_product_id bigint, p_change integer, p_reason text
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Admin only' USING ERRCODE = '42501'; END IF;
  IF p_change = 0 THEN RAISE EXCEPTION 'Change cannot be zero' USING ERRCODE = '22023'; END IF;
  IF char_length(btrim(p_reason)) < 3 THEN RAISE EXCEPTION 'Reason is required' USING ERRCODE = '22023'; END IF;

  UPDATE public.inventory
     SET on_hand = on_hand + p_change, updated_at = now()
   WHERE product_id = p_product_id AND on_hand + p_change >= 0
     AND on_hand + p_change - reserved >= 0;
  IF NOT FOUND THEN RAISE EXCEPTION 'Adjustment would make stock negative' USING ERRCODE = '22000'; END IF;

  INSERT INTO public.inventory_movements
    (product_id, change_amount, movement_type, reference_type, reason, actor_id)
  VALUES (p_product_id, p_change, 'adjustment', 'manual', p_reason, auth.uid());
END;
$fn$;
GRANT EXECUTE ON FUNCTION public.adjust_stock(bigint,integer,text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 10. RLS and grants
-- -----------------------------------------------------------------------------
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashier_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupon_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loyalty_points ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_price_history ENABLE ROW LEVEL SECURITY;

-- Reset policies on the new tables so the migration is repeatable.
DO $reset_policies$
DECLARE pol record;
BEGIN
  FOR pol IN
    SELECT tablename, policyname FROM pg_catalog.pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'categories','product_images','product_variants','inventory',
        'inventory_movements','customer_addresses','carts','cart_items',
        'orders','order_items','payments','payment_events','refunds',
        'receipts','receipt_events','cashier_sessions','cash_movements',
        'coupons','coupon_redemptions','loyalty_points','reviews',
        'notifications','audit_logs','store_settings','product_price_history')
  LOOP
    EXECUTE pg_catalog.format('DROP POLICY %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END;
$reset_policies$;

-- Public catalog
GRANT SELECT ON public.categories, public.product_images, public.product_variants TO anon;
GRANT SELECT ON public.categories, public.product_images, public.product_variants,
  public.products, public.inventory, public.reviews, public.store_settings TO authenticated;

CREATE POLICY "Public reads categories" ON public.categories FOR SELECT TO anon, authenticated USING (is_active);
CREATE POLICY "Public reads product images" ON public.product_images FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Public reads active variants" ON public.product_variants FOR SELECT TO anon, authenticated USING (is_active);
CREATE POLICY "Anyone reads store settings" ON public.store_settings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "Admins manage store settings" ON public.store_settings FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Public reads visible reviews" ON public.reviews FOR SELECT TO anon, authenticated USING (is_visible);
CREATE POLICY "Customers manage own reviews" ON public.reviews FOR ALL TO authenticated
  USING (customer_id = auth.uid()) WITH CHECK (customer_id = auth.uid());
CREATE POLICY "Admins moderate reviews" ON public.reviews FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Staff read inventory" ON public.inventory FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY "Staff read movements" ON public.inventory_movements FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY "Admins manage price history" ON public.product_price_history FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Customer-scoped data
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_addresses, public.carts, public.cart_items TO authenticated;
GRANT SELECT ON public.orders, public.order_items, public.payments, public.receipts,
  public.notifications, public.loyalty_points, public.refunds TO authenticated;
GRANT SELECT, INSERT ON public.reviews TO authenticated;

CREATE POLICY "Customers manage own addresses" ON public.customer_addresses FOR ALL TO authenticated
  USING (customer_id = auth.uid()) WITH CHECK (customer_id = auth.uid());
CREATE POLICY "Customers manage own cart" ON public.carts FOR ALL TO authenticated
  USING (customer_id = auth.uid()) WITH CHECK (customer_id = auth.uid());
CREATE POLICY "Customers manage own cart items" ON public.cart_items FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_items.cart_id AND c.customer_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.carts c WHERE c.id = cart_items.cart_id AND c.customer_id = auth.uid()));

CREATE POLICY "Customers read own orders" ON public.orders FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_staff());
CREATE POLICY "Customers read own order items" ON public.order_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_items.order_id
                 AND (o.customer_id = auth.uid() OR public.is_staff())));
CREATE POLICY "Customers read own payments" ON public.payments FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = payments.order_id
                 AND (o.customer_id = auth.uid() OR public.is_staff())));
CREATE POLICY "Customers read own receipts" ON public.receipts FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = receipts.order_id
                 AND (o.customer_id = auth.uid() OR public.is_staff())));
CREATE POLICY "Customers read own refunds" ON public.refunds FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id = refunds.order_id
                 AND (o.customer_id = auth.uid() OR public.is_staff())));
CREATE POLICY "Customers read own notifications" ON public.notifications FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Customers read own loyalty" ON public.loyalty_points FOR SELECT TO authenticated
  USING (customer_id = auth.uid());

-- Staff-only operational tables; direct writes go through service role/RPCs.
GRANT SELECT ON public.payment_events, public.receipt_events, public.cashier_sessions,
  public.cash_movements, public.audit_logs, public.coupons, public.coupon_redemptions
  TO authenticated;
CREATE POLICY "Staff read payment events" ON public.payment_events FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY "Staff read receipt events" ON public.receipt_events FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY "Staff read sessions" ON public.cashier_sessions FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY "Staff read cash movements" ON public.cash_movements FOR SELECT TO authenticated USING (public.is_staff());
CREATE POLICY "Admins read audit logs" ON public.audit_logs FOR SELECT TO authenticated USING (public.is_admin());
CREATE POLICY "Anyone reads active coupons" ON public.coupons FOR SELECT TO anon, authenticated USING (is_active);
CREATE POLICY "Staff read coupon redemptions" ON public.coupon_redemptions FOR SELECT TO authenticated USING (public.is_staff());

-- Payment/refund/receipt writes are only permitted via trusted server services.
REVOKE ALL ON public.payment_events, public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payment_events TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;

-- Admin write policies for catalog tables.
CREATE POLICY "Admins manage categories" ON public.categories FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins manage product images" ON public.product_images FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins manage variants" ON public.product_variants FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins manage coupons" ON public.coupons FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins manage orders" ON public.orders FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins manage payments" ON public.payments FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins manage refunds" ON public.refunds FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "Admins manage sessions" ON public.cashier_sessions FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Cashiers can create/read the orders they handle through SECURITY DEFINER RPCs.
CREATE POLICY "Cashiers read handled orders" ON public.orders FOR SELECT TO authenticated
  USING (cashier_id = auth.uid() AND public.is_staff());

commit;
