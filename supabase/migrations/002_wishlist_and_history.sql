-- Wishlist and automatic product price history. Safe to re-run.
begin;

CREATE TABLE IF NOT EXISTS public.wishlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wishlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wishlist_id uuid NOT NULL REFERENCES public.wishlists(id) ON DELETE CASCADE,
  product_id bigint NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (wishlist_id, product_id)
);
CREATE INDEX IF NOT EXISTS wishlist_items_wishlist_idx ON public.wishlist_items (wishlist_id);

ALTER TABLE public.wishlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wishlist_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.wishlists, public.wishlist_items TO authenticated;

DO $p$
DECLARE pol record;
BEGIN
  FOR pol IN SELECT policyname, tablename FROM pg_catalog.pg_policies
    WHERE schemaname='public' AND tablename IN ('wishlists','wishlist_items')
  LOOP
    EXECUTE pg_catalog.format('DROP POLICY %I ON public.%I', pol.policyname, pol.tablename);
  END LOOP;
END;
$p$;

CREATE POLICY "Customers manage own wishlist" ON public.wishlists FOR ALL TO authenticated
  USING (customer_id = auth.uid()) WITH CHECK (customer_id = auth.uid());
CREATE POLICY "Customers manage own wishlist items" ON public.wishlist_items FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.wishlists w WHERE w.id = wishlist_items.wishlist_id AND w.customer_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.wishlists w WHERE w.id = wishlist_items.wishlist_id AND w.customer_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.track_product_price_history()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $fn$
BEGIN
  IF NEW.harga IS DISTINCT FROM OLD.harga THEN
    INSERT INTO public.product_price_history (product_id, old_price, new_price, changed_by)
    VALUES (NEW.id, OLD.harga, NEW.harga, auth.uid());
  END IF;
  RETURN NEW;
END;
$fn$;
DROP TRIGGER IF EXISTS products_price_history ON public.products;
CREATE TRIGGER products_price_history
  AFTER UPDATE OF harga ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.track_product_price_history();

commit;
