-- 0045 partner pricing phase 3, deferred minors: a racing order for the last unit waits for the supplier instead of
-- failing; stock-only changes skip the product live checks; the deposit is part of the agreed price; receipts are
-- unique, at most five, and required for a deposit paid by transfer; one placement per owner at a time.

create or replace function public.check_live_product() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  pid uuid := case when tg_table_name = 'supplier_products' then (rec ->> 'id')::uuid else (rec ->> 'product_id')::uuid end;
  r public.supplier_products;
  sub_min bigint;
  missing text[];
begin
  -- A change of quantity or stock status alone (an order reserving or returning stock, or the supplier's count)
  -- cannot make a product incomplete or an offer exceed its price: skip the checks, whoever made it.
  if tg_table_name = 'product_inventory' and tg_op = 'UPDATE' and rec ->> 'stock_status' is not null then
    if to_jsonb(old) - 'quantity' - 'stock_status' = rec - 'quantity' - 'stock_status' then
      return null;
    end if;
  end if;
  select * into r from public.supplier_products where id = pid;
  if not found then
    return null;
  end if;
  select min(coalesce(vr.partner_price, r.partner_price, vr.base_price, r.base_price)) into sub_min
  from (select null::bigint partner_price, null::bigint base_price
        where not exists (select 1 from public.product_variants where product_id = r.id)
        union all select partner_price, base_price from public.product_variants where product_id = r.id) vr;
  if exists (select 1 from public.partner_offers o where o.product_id = r.id and not o.admin_flag and (o.ends_at is null or o.ends_at > now())
               and ((o.kind = 'amount' or (o.kind = 'quantity' and o.value_kind = 'amount')) and (sub_min is null or o.value >= sub_min)
                    or (o.kind = 'special_price' and (r.base_price is null or o.value >= r.base_price)))) then
    raise exception 'OFFER_EXCEEDS_PRICE' using errcode = '23514';
  end if;
  if r.status in ('published', 'hidden', 'pending_review') then
    missing := array_remove(public.product_missing(r.id), 'supplier_not_approved');
    if cardinality(missing) > 0 then
      raise exception 'INCOMPLETE' using errcode = '23514', detail = array_to_string(missing, ',');
    end if;
  end if;
  return null;
end $$;

create or replace function public.place_order(p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  product uuid := (p ->> 'product')::uuid;
  variant uuid := nullif(p ->> 'variant', '')::uuid;
  city int := (p ->> 'city')::int;
  qty int := (p ->> 'quantity')::int;
  dlv boolean := coalesce((p ->> 'delivery')::boolean, false);
  inst boolean := coalesce((p ->> 'installation')::boolean, false);
  method text := nullif(p ->> 'method', '');
  addr text := btrim(coalesce(p ->> 'address', ''));
  note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  q jsonb;
  pr public.supplier_products;
  d public.supplier_payout_details;
  iid uuid;
  oid uuid;
  ref text;
begin
  perform public.require_order_buyer(product);
  -- One placement per owner at a time (the hourly limit and the conversation stay exact), and the stock row is
  -- locked before pricing, so a racing order sees the stock the first one left and waits for the supplier.
  perform pg_advisory_xact_lock(hashtextextended('place_order:' || auth.uid()::text, 0));
  perform 1 from public.product_inventory i where i.product_id = product and i.variant_id is not distinct from variant for update;
  if method is null or method not in ('bank_transfer', 'payment_link', 'cash_on_delivery', 'deposit') then
    raise exception 'METHOD_UNAVAILABLE' using errcode = '23514';
  end if;
  if char_length(addr) not between 5 and 300 then
    raise exception 'ADDRESS_INVALID' using errcode = '23514';
  end if;
  if char_length(note) > 500 then
    raise exception 'NOTE_TOO_LONG' using errcode = '23514';
  end if;
  if (select count(*) from public.supplier_orders where owner_id = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'RATE_LIMITED' using errcode = '23514';
  end if;
  q := public.compute_order(product, variant, city, qty, dlv, inst, method);
  if (p ->> 'expected_total') is null or (p ->> 'expected_total')::bigint <> (q ->> 'total')::bigint then
    raise exception 'PRICE_CHANGED' using errcode = '23514';
  end if;
  -- What the owner pays now (the deposit) is part of the price they agreed to.
  if method = 'deposit' and ((p ->> 'expected_deposit') is null
      or (p ->> 'expected_deposit')::bigint is distinct from (q ->> 'deposit_amount')::bigint) then
    raise exception 'PRICE_CHANGED' using errcode = '23514';
  end if;
  select * into pr from public.supplier_products where id = product;
  select * into d from public.supplier_payout_details where supplier_id = pr.supplier_id;

  insert into public.supplier_orders (product_id, variant_id, supplier_id, owner_id, city_id, quantity, with_delivery, with_installation,
    address, note, payment_method, deposit_pct, payout, product_name, variant_name, unit_price, items_total, discount_total,
    delivery_fee, installation_fee, vat_rate, vat_amount, total, deposit_amount, due_on_delivery, eta_from, eta_to,
    warranty, sale_terms, return_policy)
  values (product, variant, pr.supplier_id, auth.uid(), city, qty, dlv, inst, addr, note, method::public.supplier_order_payment_method,
    case when method = 'deposit' then (q ->> 'deposit_pct')::int end,
    jsonb_build_object('iban', case when method in ('bank_transfer', 'deposit') then d.iban end,
      'beneficiary', case when method in ('bank_transfer', 'deposit') then d.beneficiary end,
      'bank_name', case when method in ('bank_transfer', 'deposit') then d.bank_name end,
      'payment_link', case when method in ('payment_link', 'deposit') then d.payment_link end),
    pr.name, (select name from public.product_variants where id = variant),
    (q ->> 'unit_price')::bigint, (q ->> 'items_total')::bigint, (q ->> 'discount_total')::bigint, (q ->> 'delivery_fee')::bigint,
    (q ->> 'installation_fee')::bigint, (q ->> 'vat_rate')::int, (q ->> 'vat_amount')::bigint, (q ->> 'total')::bigint,
    (q ->> 'deposit_amount')::bigint, (q ->> 'due_on_delivery')::bigint, (q ->> 'eta_from')::date, (q ->> 'eta_to')::date,
    pr.warranty, pr.sale_terms, pr.return_policy)
  returning id, reference into oid, ref;
  perform public.order_event(oid, 'owner', note);

  -- The order's conversation: the owner's conversation about this product, created if needed.
  insert into public.supplier_inquiries (product_id, supplier_id, owner_id, city_id, last_sender, owner_read_at)
  values (product, pr.supplier_id, auth.uid(), city, 'owner', now())
  on conflict (product_id, owner_id) do update set status = 'open', last_sender = 'owner', last_message_at = now(), owner_read_at = now()
  returning id into iid;
  insert into public.inquiry_messages (inquiry_id, sender_kind, sender_id, body)
  values (iid, 'owner', auth.uid(), 'طلب شراء ' || ref || ' — الكمية ' || qty);
  update public.supplier_orders set inquiry_id = iid where id = oid;

  perform public.notify_supplier(pr.supplier_id, 'order_new', jsonb_build_object('order_id', oid, 'reference', ref, 'name', pr.name,
    'owner_name', (select full_name from public.users where id = auth.uid())));
  if (q ->> 'needs_confirmation')::boolean then
    perform public.order_set_status(oid, 'awaiting_supplier', 'system', array_to_string(array(select jsonb_array_elements_text(q -> 'reasons')), ','));
  else
    perform public.confirm_order(oid, 'system');
  end if;
  return oid;
end $$;

create or replace function public.owner_report_payment(p_order uuid, p_path text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'owner');
  v_path text := nullif(btrim(coalesce(p_path, '')), '');
begin
  if o.status <> 'awaiting_payment' or o.payment_state not in ('unpaid', 'proof_sent') then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  -- A receipt is required for a transfer (a deposit without the supplier's payment link is a transfer), and for
  -- any report after the first: a second «دفعت» without a new file adds nothing.
  if v_path is null and (o.payment_method = 'bank_transfer' or o.payment_state = 'proof_sent'
      or (o.payment_method = 'deposit' and nullif(o.payout ->> 'payment_link', '') is null)) then
    raise exception 'FILE_INVALID' using errcode = '23514';
  end if;
  if v_path is not null then
    if v_path !~ ('^' || o.id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$')
       or exists (select 1 from public.order_receipts r where r.path = v_path) then
      raise exception 'FILE_INVALID' using errcode = '23514';
    end if;
    if (select count(*) from public.order_receipts r where r.order_id = o.id) >= 5 then
      raise exception 'TOO_MANY_FILES' using errcode = '23514';
    end if;
    if not exists (select 1 from storage.objects s where s.bucket_id = 'order-receipts' and s.name = v_path) then
      raise exception 'FILE_MISSING' using errcode = '23514';
    end if;
    insert into public.order_receipts (order_id, path, uploaded_by) values (o.id, v_path, auth.uid());
  end if;
  update public.supplier_orders set payment_state = 'proof_sent' where id = o.id;
  perform public.order_event(o.id, 'owner', case when v_path is null then 'أفاد المالك بالدفع' else 'أرفق المالك إيصال الدفع' end);
  perform public.order_notify(o.id, 'owner');
end $$;

create unique index order_receipts_path_idx on public.order_receipts (path);
