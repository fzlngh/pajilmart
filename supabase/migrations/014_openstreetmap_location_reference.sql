-- Replace the provider-specific address reference with a generic map provider ID.
BEGIN;

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'customer_addresses'
       AND column_name = 'google_place_id'
  ) AND NOT EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'customer_addresses'
       AND column_name = 'location_place_id'
  ) THEN
    ALTER TABLE public.customer_addresses
      RENAME COLUMN google_place_id TO location_place_id;
  END IF;
END;
$migration$;

COMMIT;
