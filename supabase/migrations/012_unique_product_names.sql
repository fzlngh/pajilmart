-- Prevent duplicate product names even when capitalization or surrounding
-- whitespace differs. Keep the existing numeric product id because it is
-- referenced by inventory, order items, variants, and other tables.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM public.products
     GROUP BY lower(btrim(nama))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION
      'Cannot enforce unique product names: existing duplicate names must be renamed first.';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS products_nama_unique_idx
  ON public.products (lower(btrim(nama)));

COMMIT;
