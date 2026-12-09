-- Pastikan service role (dipakai route handler tepercaya) memiliki EXECUTE
-- pada seluruh RPC internal. Aman dijalankan ulang.
begin;

do $fn$
declare f text;
begin
  foreach f in array array[
    'public.log_audit(text,text,text,jsonb,jsonb,text)',
    'public.set_updated_at()',
    'public.is_admin()',
    'public.is_staff()',
    'public.is_cashier()',
    'public.sync_inventory_to_product()',
    'public.ensure_inventory_row()',
    'public.track_product_price_history()',
    'public.calculate_order_totals(jsonb,text,uuid,text)',
    'public.reserve_stock(jsonb,uuid,timestamptz)',
    'public.release_stock(uuid)',
    'public.commit_stock(uuid)',
    'public.issue_receipt(uuid)',
    'public.create_order(jsonb,text,uuid,text,text,text)',
    'public.mark_order_paid(uuid,text,text,text,text,bigint,jsonb)',
    'public.mark_payment_failed(uuid,text,jsonb)',
    'public.handle_payment_notification(text,text,text,bigint,text,text,jsonb)',
    'public.expire_reservations()',
    'public.cancel_order_v2(uuid,text)',
    'public.update_order_status(uuid,text)',
    'public.verify_pickup_token(text)',
    'public.ensure_cart()',
    'public.add_to_cart(bigint,uuid,integer)',
    'public.update_cart_item(uuid,integer)',
    'public.clear_cart()',
    'public.pos_checkout(jsonb,text,bigint,uuid,uuid,text,bigint)',
    'public.open_cashier_session(bigint,text)',
    'public.close_cashier_session(uuid,bigint,text)',
    'public.record_cash_movement(uuid,text,bigint,text)',
    'public.adjust_stock(bigint,integer,text)'
  ] loop
    execute pg_catalog.format('grant execute on function %s to service_role', f);
  end loop;
end;
$fn$;

commit;
