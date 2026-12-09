-- Merge duplicate cart lines and make add_to_cart atomic for nullable variants.
-- Safe to run repeatedly. Existing quantities over the supported limit are
-- rejected rather than silently discarded.
begin;

do $$
begin
  if exists (
    select 1
    from public.cart_items
    group by cart_id, product_id, variant_id
    having sum(quantity) > 100000
  ) then
    raise exception 'Duplicate cart quantities exceed the supported maximum; resolve them before applying migration 007';
  end if;
end;
$$;

with ranked as (
  select
    id,
    first_value(id) over (
      partition by cart_id, product_id, variant_id
      order by created_at, id
    ) as keeper_id,
    sum(quantity) over (partition by cart_id, product_id, variant_id) as total_quantity,
    row_number() over (
      partition by cart_id, product_id, variant_id
      order by created_at, id
    ) as row_number
  from public.cart_items
)
update public.cart_items item
set quantity = ranked.total_quantity::integer
from ranked
where item.id = ranked.keeper_id
  and ranked.row_number = 1
  and item.quantity <> ranked.total_quantity;

with ranked as (
  select
    id,
    row_number() over (
      partition by cart_id, product_id, variant_id
      order by created_at, id
    ) as row_number
  from public.cart_items
)
delete from public.cart_items item
using ranked
where item.id = ranked.id
  and ranked.row_number > 1;

alter table public.cart_items
  drop constraint if exists cart_items_cart_id_product_id_variant_id_key;

create unique index if not exists cart_items_cart_product_base_uidx
  on public.cart_items (cart_id, product_id)
  where variant_id is null;

create unique index if not exists cart_items_cart_product_variant_uidx
  on public.cart_items (cart_id, product_id, variant_id)
  where variant_id is not null;

create or replace function public.ensure_cart()
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $fn$
declare
  v_cart_id uuid;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  insert into public.carts (customer_id)
  values (v_uid)
  on conflict (customer_id)
  do update set customer_id = excluded.customer_id
  returning id into v_cart_id;

  return v_cart_id;
end;
$fn$;

create or replace function public.add_to_cart(
  p_product_id bigint,
  p_variant_id uuid,
  p_quantity integer
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog
as $fn$
declare
  v_cart_id uuid;
  v_item_id uuid;
  v_available integer;
begin
  if p_quantity is null or p_quantity < 1 or p_quantity > 100000 then
    raise exception 'Invalid quantity' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.products p
    where p.id = p_product_id and p.is_active
  ) then
    raise exception 'Product is not available' using errcode = 'P0002';
  end if;

  if p_variant_id is not null and not exists (
    select 1 from public.product_variants v
    where v.id = p_variant_id and v.product_id = p_product_id and v.is_active
  ) then
    raise exception 'Product variant is not available' using errcode = 'P0002';
  end if;

  select i.on_hand - i.reserved
  into v_available
  from public.inventory i
  where i.product_id = p_product_id;

  if coalesce(v_available, 0) < p_quantity then
    raise exception 'Insufficient stock' using errcode = '22000';
  end if;

  v_cart_id := public.ensure_cart();

  if p_variant_id is null then
    insert into public.cart_items (cart_id, product_id, variant_id, quantity)
    values (v_cart_id, p_product_id, null, p_quantity)
    on conflict (cart_id, product_id) where variant_id is null
    do update set quantity = public.cart_items.quantity + excluded.quantity
      where public.cart_items.quantity + excluded.quantity <= v_available
        and public.cart_items.quantity + excluded.quantity <= 100000
    returning id into v_item_id;
  else
    insert into public.cart_items (cart_id, product_id, variant_id, quantity)
    values (v_cart_id, p_product_id, p_variant_id, p_quantity)
    on conflict (cart_id, product_id, variant_id) where variant_id is not null
    do update set quantity = public.cart_items.quantity + excluded.quantity
      where public.cart_items.quantity + excluded.quantity <= v_available
        and public.cart_items.quantity + excluded.quantity <= 100000
    returning id into v_item_id;
  end if;

  if v_item_id is null then
    raise exception 'Insufficient stock for requested cart quantity' using errcode = '22000';
  end if;

  return v_item_id;
end;
$fn$;

grant execute on function public.ensure_cart() to authenticated;
grant execute on function public.add_to_cart(bigint, uuid, integer) to authenticated;

commit;
