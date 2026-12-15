-- 0044 partner pricing phase 3: «اشترِ المنتج» — orders priced by the database, the 11 states, payment directly to the
-- supplier (Jolt holds no money), receipts, timeouts, and the order's conversation.
-- A separate module: nothing here reads or changes stays, bookings, guest services or their payments.

-- 1. Types and tables.
create type public.supplier_order_status as enum ('new', 'awaiting_supplier', 'confirmed', 'awaiting_payment', 'paid', 'preparing',
  'shipped', 'out_for_delivery', 'delivered', 'completed', 'cancelled', 'returned');
create type public.supplier_order_payment_state as enum ('unpaid', 'proof_sent', 'deposit_paid', 'paid');
create type public.supplier_order_payment_method as enum ('bank_transfer', 'payment_link', 'cash_on_delivery', 'deposit');

create sequence public.supplier_order_ref_seq start 1000001;

create table public.supplier_orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('JP' || lpad(nextval('public.supplier_order_ref_seq')::text, 7, '0')),
  product_id uuid not null references public.supplier_products (id) on delete restrict,
  variant_id uuid references public.product_variants (id) on delete set null,
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  owner_id uuid not null references public.users (id) on delete restrict,
  city_id int not null references public.cities (id),
  inquiry_id uuid references public.supplier_inquiries (id) on delete set null,
  quantity int not null check (quantity between 1 and 10000),
  with_delivery boolean not null,
  with_installation boolean not null,
  address text not null check (char_length(address) between 5 and 300),
  note text check (char_length(note) <= 500),
  payment_method public.supplier_order_payment_method not null,
  deposit_pct int check (deposit_pct between 10 and 90),
  payout jsonb not null default '{}',
  product_name text not null,
  variant_name text,
  unit_price bigint not null check (unit_price >= 0),
  items_total bigint not null check (items_total >= 0),
  discount_total bigint not null default 0 check (discount_total >= 0),
  delivery_fee bigint not null default 0 check (delivery_fee >= 0),
  installation_fee bigint not null default 0 check (installation_fee >= 0),
  vat_rate int not null default 0 check (vat_rate in (0, 15)),
  vat_amount bigint not null default 0 check (vat_amount >= 0),
  total bigint not null check (total >= 0),
  deposit_amount bigint check (deposit_amount >= 0),
  due_on_delivery bigint not null default 0 check (due_on_delivery >= 0),
  eta_from date,
  eta_to date,
  warranty text,
  sale_terms text,
  return_policy text,
  status public.supplier_order_status not null default 'new',
  payment_state public.supplier_order_payment_state not null default 'unpaid',
  needs_owner_approval boolean not null default false,
  stock_reserved boolean not null default false,
  cancel_reason text check (char_length(cancel_reason) <= 300),
  status_changed_at timestamptz not null default now(),
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index supplier_orders_supplier_idx on public.supplier_orders (supplier_id, status, created_at desc);
create index supplier_orders_owner_idx on public.supplier_orders (owner_id, created_at desc);
create index supplier_orders_open_idx on public.supplier_orders (status, status_changed_at)
  where status in ('awaiting_supplier', 'awaiting_payment', 'delivered');
create trigger supplier_orders_touch before update on public.supplier_orders for each row execute function public.touch_updated_at();
create trigger supplier_orders_audit after insert or update or delete on public.supplier_orders
  for each row execute function public.audit_row();

create table public.supplier_order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.supplier_orders (id) on delete cascade,
  at timestamptz not null default clock_timestamp(),
  actor_kind text not null check (actor_kind in ('owner', 'supplier', 'system')),
  actor_id uuid references public.users (id) on delete set null,
  status public.supplier_order_status not null,
  payment_state public.supplier_order_payment_state not null,
  note text check (char_length(note) <= 500)
);
create index supplier_order_events_order_idx on public.supplier_order_events (order_id, id);

create table public.order_receipts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.supplier_orders (id) on delete cascade,
  path text not null,
  uploaded_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index order_receipts_order_idx on public.order_receipts (order_id, created_at);

-- 2. Who the caller is for an order: 'owner', 'supplier', 'admin' or null.
create or replace function public.order_party(p_order uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when o.owner_id = auth.uid() then 'owner'
              when public.is_supplier_member(o.supplier_id) then 'supplier'
              when public.is_admin() then 'admin' end
  from public.supplier_orders o where o.id = p_order
$$;

alter table public.supplier_orders enable row level security;
alter table public.supplier_order_events enable row level security;
alter table public.order_receipts enable row level security;
create policy supplier_orders_read on public.supplier_orders for select to authenticated
  using (owner_id = auth.uid() or public.is_supplier_member(supplier_id) or public.is_admin());
create policy supplier_order_events_read on public.supplier_order_events for select to authenticated
  using (public.order_party(order_id) is not null);
create policy order_receipts_read on public.order_receipts for select to authenticated
  using (public.order_party(order_id) is not null);
revoke all on public.supplier_orders, public.supplier_order_events, public.order_receipts from anon;
revoke insert, update, delete, truncate on public.supplier_orders, public.supplier_order_events, public.order_receipts from authenticated;
grant select on public.supplier_orders, public.supplier_order_events, public.order_receipts to authenticated;

-- 3. Stock changes made by the order RPCs (owner sessions, the daily job) cannot make a product incomplete, and the
-- live check would refuse them for not being the supplier's member: skip it for those inventory updates only.
create or replace function public.check_live_product() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  pid uuid := case when tg_table_name = 'supplier_products' then (rec ->> 'id')::uuid else (rec ->> 'product_id')::uuid end;
  r public.supplier_products;
  sub_min bigint;
  missing text[];
begin
  if tg_table_name = 'product_inventory' and tg_op = 'UPDATE'
     and not public.is_supplier_member(public.product_supplier(pid)) and not public.is_admin() then
    return null;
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

-- 4. Pricing. One function computes every amount; quote_order shows it, place_order recomputes and compares.
create or replace function public.order_live_offer(p_product uuid, p_kinds public.offer_kind[]) returns public.partner_offers
language sql stable security definer set search_path = public as $$
  select * from public.partner_offers
  where product_id = p_product and active and not admin_flag and kind = any (p_kinds)
    and starts_at <= now() and (ends_at is null or ends_at > now())
  order by starts_at desc limit 1
$$;

-- p_unit_price / p_delivery_fee / p_installation_fee override the computed values (the supplier's confirmed changes).
create or replace function public.compute_order(p_product uuid, p_variant uuid, p_city int, p_qty int, p_delivery boolean,
  p_installation boolean, p_method text, p_unit_price bigint default null, p_delivery_fee bigint default null,
  p_installation_fee bigint default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.supplier_products;
  v public.product_variants;
  s public.suppliers;
  c record;
  inv record;
  live boolean := public.product_terms_live(p_product);
  has_variants boolean;
  pre_unit bigint;
  unit bigint;
  o public.partner_offers;
  qo public.partner_offers;
  opts jsonb;
  methods text[];
  items bigint;
  dfee bigint := 0;
  ifee bigint := 0;
  vat int := 0;
  vat_amt bigint;
  total bigint;
  dep_pct int;
  dep bigint;
  due bigint;
  today date := (now() at time zone 'Asia/Riyadh')::date;
  reasons text[] := '{}';
begin
  select * into p from public.supplier_products where id = p_product;
  select * into s from public.suppliers where id = p.supplier_id;
  if p.price_type = 'negotiable' then
    raise exception 'NEGOTIABLE_ONLY' using errcode = '23514';
  end if;
  has_variants := exists (select 1 from public.product_variants where product_id = p.id);
  if has_variants and p_variant is null then
    raise exception 'VARIANT_REQUIRED' using errcode = '23514';
  end if;
  if p_variant is not null then
    select * into v from public.product_variants where id = p_variant and product_id = p.id;
    if not found then
      raise exception 'VARIANT_INVALID' using errcode = '23514';
    end if;
  end if;
  if p_qty is null or p_qty < p.min_order_qty or p_qty > 10000 then
    raise exception 'QTY_INVALID' using errcode = '23514';
  end if;
  select * into c from public.product_cities(p.id) x where x.city_id = p_city and (x.delivery_available or x.installation_available);
  if not found then
    raise exception 'CITY_NOT_SERVED' using errcode = '23514';
  end if;
  if coalesce(p_delivery, false) and not c.delivery_available then
    raise exception 'DELIVERY_UNAVAILABLE' using errcode = '23514';
  end if;
  if coalesce(p_installation, false) and not c.installation_available then
    raise exception 'INSTALLATION_UNAVAILABLE' using errcode = '23514';
  end if;
  opts := public.supplier_payment_options(p.supplier_id);
  select coalesce(array_agg(x), '{}') into methods from jsonb_array_elements_text(opts -> 'methods') x;
  if p_method is not null and not (p_method = any (methods)) then
    raise exception 'METHOD_UNAVAILABLE' using errcode = '23514';
  end if;

  -- Unit price: partner price while the partner terms are live, else base; then the live price offer, never above it.
  pre_unit := coalesce(case when live then coalesce(v.partner_price, p.partner_price) end, v.base_price, p.base_price);
  if pre_unit is null and p_unit_price is null then
    raise exception 'PRICE_MISSING' using errcode = '23514';
  end if;
  unit := pre_unit;
  if live and unit is not null then
    o := public.order_live_offer(p.id, array['percent', 'amount', 'special_price']::public.offer_kind[]);
    if o.id is not null then
      unit := least(unit, case o.kind when 'percent' then round(unit * (100 - o.value) / 100.0)::bigint
                                      when 'amount' then greatest(unit - o.value, 0)
                                      else o.value end);
    end if;
    qo := public.order_live_offer(p.id, array['quantity']::public.offer_kind[]);
    if qo.id is not null and p_qty >= qo.min_qty then
      unit := unit - case qo.value_kind when 'percent' then round(unit * qo.value / 100.0)::bigint else least(qo.value, unit) end;
    end if;
  end if;
  if p_unit_price is not null then
    unit := p_unit_price;
  end if;
  items := unit * p_qty;

  if coalesce(p_delivery, false) then
    -- A row-valued IS NOT NULL needs every field non-null, so test the offer's id.
    dfee := case when live and (public.order_live_offer(p.id, array['free_delivery']::public.offer_kind[])).id is not null then 0
                 else c.delivery_fee end;
  end if;
  if coalesce(p_installation, false) then
    ifee := case when live and (public.order_live_offer(p.id, array['free_installation']::public.offer_kind[])).id is not null then 0
                 else c.installation_fee end;
  end if;
  if p_delivery_fee is not null then dfee := p_delivery_fee; end if;
  if p_installation_fee is not null then ifee := p_installation_fee; end if;

  if s.vat_number is not null and not p.prices_include_vat then
    vat := 15;
  end if;
  vat_amt := round((items + dfee + ifee) * vat / 100.0)::bigint;
  total := items + dfee + ifee + vat_amt;
  dep_pct := (opts ->> 'deposit_pct')::int;
  if p_method = 'deposit' then
    dep := round(total * dep_pct / 100.0)::bigint;
    due := total - dep;
  elsif p_method = 'cash_on_delivery' then
    due := total;
  else
    due := 0;
  end if;

  -- When the supplier must confirm first.
  select i.stock_status, i.quantity into inv from public.product_inventory i
  where i.product_id = p.id and i.variant_id is not distinct from p_variant;
  if p.price_type = 'from' then reasons := reasons || 'price_from'::text; end if;
  if inv.stock_status is null or inv.stock_status in ('on_order', 'out') or (inv.quantity is not null and inv.quantity < p_qty) then
    reasons := reasons || 'stock'::text;
  end if;
  if not live and coalesce(v.partner_price, p.partner_price) is not null then reasons := reasons || 'terms_expired'::text; end if;
  if p_method = 'cash_on_delivery' then reasons := reasons || 'cash_on_delivery'::text; end if;

  return jsonb_build_object(
    'unit_price', unit, 'items_total', items, 'discount_total', greatest(coalesce(pre_unit, unit) * p_qty - items, 0),
    'delivery_fee', dfee, 'installation_fee', ifee, 'vat_rate', vat, 'vat_amount', vat_amt, 'total', total,
    'deposit_pct', dep_pct, 'deposit_amount', dep, 'due_on_delivery', due,
    'eta_from', today + c.lead_days_min, 'eta_to', today + c.lead_days_max,
    'needs_confirmation', cardinality(reasons) > 0, 'reasons', to_jsonb(reasons), 'methods', to_jsonb(methods),
    'min_qty', p.min_order_qty, 'delivery_available', c.delivery_available, 'installation_available', c.installation_available,
    'base_delivery_fee', c.delivery_fee, 'base_installation_fee', c.installation_fee);
end $$;

-- The owner's checks shared by quote and place.
create or replace function public.require_order_buyer(p_product uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_partner_pricing();
  if public.is_admin() or public.my_supplier_id() is not null then
    raise exception 'NO_ACCESS' using errcode = '42501';
  end if;
  if not public.product_visible(p_product) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
end $$;

create or replace function public.quote_order(p_product uuid, p_variant uuid, p_city int, p_qty int, p_delivery boolean,
  p_installation boolean, p_method text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_order_buyer(p_product);
  return public.compute_order(p_product, p_variant, p_city, p_qty, p_delivery, p_installation, p_method);
end $$;

-- Whether the product page shows «اشترِ المنتج», and which methods the supplier offers.
create or replace function public.product_purchase_options(p_product uuid, p_city int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.supplier_products;
  m jsonb;
begin
  perform public.require_partner_pricing();
  if not public.product_visible(p_product) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into p from public.supplier_products where id = p_product;
  m := public.supplier_payment_options(p.supplier_id) -> 'methods';
  return jsonb_build_object('methods', m,
    'buyable', jsonb_array_length(m) > 0 and p.price_type <> 'negotiable' and not public.is_admin()
      and public.my_supplier_id() is null
      and exists (select 1 from public.product_cities(p.id) c where c.city_id = p_city and (c.delivery_available or c.installation_available)));
end $$;

-- 5. Events and notifications.
create or replace function public.order_event(p_order uuid, p_actor text, p_note text) returns void
language sql volatile security definer set search_path = public as $$
  insert into public.supplier_order_events (order_id, actor_kind, actor_id, status, payment_state, note)
  select o.id, p_actor, case when p_actor = 'system' then null else auth.uid() end, o.status, o.payment_state, p_note
  from public.supplier_orders o where o.id = p_order
$$;

create or replace function public.order_set_status(p_order uuid, p_status public.supplier_order_status, p_actor text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.supplier_orders set status = p_status, status_changed_at = now(),
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end
  where id = p_order;
  perform public.order_event(p_order, p_actor, p_note);
end $$;

-- Tells the other side (or both, for the system) that the order changed.
create or replace function public.order_notify(p_order uuid, p_actor text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders;
  payload jsonb;
begin
  select * into o from public.supplier_orders where id = p_order;
  payload := jsonb_build_object('order_id', o.id, 'reference', o.reference, 'name', o.product_name, 'status', o.status);
  if p_actor in ('supplier', 'system') then
    perform public.notify_user(o.owner_id, 'order_update', payload || jsonb_build_object('to', 'owner'));
  end if;
  if p_actor in ('owner', 'system') then
    perform public.notify_supplier(o.supplier_id, 'order_update', payload || jsonb_build_object('to', 'supplier'));
  end if;
end $$;

-- 6. Confirmation: reserve known stock, then wait for payment, or prepare at once for cash on delivery.
create or replace function public.confirm_order(p_order uuid, p_actor text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders;
  inv public.product_inventory;
begin
  select * into o from public.supplier_orders where id = p_order for update;
  select * into inv from public.product_inventory i
  where i.product_id = o.product_id and i.variant_id is not distinct from o.variant_id for update;
  if inv.id is not null and inv.quantity is not null then
    if inv.quantity < o.quantity then
      raise exception 'OUT_OF_STOCK' using errcode = '23514';
    end if;
    update public.product_inventory set quantity = quantity - o.quantity where id = inv.id;
    update public.supplier_orders set stock_reserved = true where id = o.id;
  end if;
  update public.supplier_orders set needs_owner_approval = false where id = o.id;
  perform public.order_set_status(o.id, 'confirmed', p_actor, null);
  perform public.order_set_status(o.id, case when o.payment_method = 'cash_on_delivery' then 'preparing' else 'awaiting_payment' end
    ::public.supplier_order_status, 'system', null);
end $$;

-- Gives reserved stock back once.
create or replace function public.release_order_stock(p_order uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders;
begin
  select * into o from public.supplier_orders where id = p_order for update;
  if o.stock_reserved then
    update public.product_inventory set quantity = quantity + o.quantity,
      stock_status = case when stock_status = 'out' then 'in_stock' else stock_status end
    where product_id = o.product_id and variant_id is not distinct from o.variant_id and quantity is not null;
    update public.supplier_orders set stock_reserved = false where id = o.id;
  end if;
end $$;

-- 7. The owner places an order.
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
  select id into iid from public.supplier_inquiries where product_id = product and owner_id = auth.uid() for update;
  if iid is null then
    insert into public.supplier_inquiries (product_id, supplier_id, owner_id, city_id, last_sender, owner_read_at)
    values (product, pr.supplier_id, auth.uid(), city, 'owner', now()) returning id into iid;
  else
    update public.supplier_inquiries set status = 'open', last_sender = 'owner', last_message_at = now(), owner_read_at = now()
    where id = iid;
  end if;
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

-- 8. Actions. Each locks the order and checks the caller's side; another party reads «not found».
create or replace function public.order_for(p_order uuid, p_side text) returns public.supplier_orders
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders;
begin
  select * into o from public.supplier_orders where id = p_order for update;
  if not found or (p_side = 'owner' and o.owner_id is distinct from auth.uid())
     or (p_side = 'supplier' and not public.is_supplier_member(o.supplier_id)) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  return o;
end $$;

create or replace function public.supplier_confirm_order(p_order uuid, p jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'supplier');
  unit bigint := nullif(p ->> 'unit_price', '')::bigint;
  dfee bigint := nullif(p ->> 'delivery_fee', '')::bigint;
  ifee bigint := nullif(p ->> 'installation_fee', '')::bigint;
  efrom date := nullif(p ->> 'eta_from', '')::date;
  eto date := nullif(p ->> 'eta_to', '')::date;
  note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  changed boolean;
  price_changed boolean;
  n_unit bigint;
  n_dfee bigint;
  n_ifee bigint;
  n_items bigint;
  n_vat bigint;
  n_total bigint;
  n_dep bigint;
begin
  if o.status <> 'awaiting_supplier' or o.needs_owner_approval then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if (unit is not null and unit not between 0 and 1000000000) or (dfee is not null and dfee not between 0 and 10000000)
     or (ifee is not null and ifee not between 0 and 10000000) or (dfee is not null and not o.with_delivery and dfee > 0)
     or (ifee is not null and not o.with_installation and ifee > 0) then
    raise exception 'AMOUNT_INVALID' using errcode = '23514';
  end if;
  if (efrom is not null or eto is not null) and (efrom is null or eto is null or eto < efrom
      or efrom < (now() at time zone 'Asia/Riyadh')::date or eto > (now() at time zone 'Asia/Riyadh')::date + 365) then
    raise exception 'DATES_INVALID' using errcode = '23514';
  end if;
  if char_length(note) > 500 then
    raise exception 'NOTE_TOO_LONG' using errcode = '23514';
  end if;
  -- Price, fees or dates the supplier changes need the owner's new acceptance. The new amounts come from the
  -- order's own terms (quantity, VAT rate and deposit percent as placed), never from today's catalogue.
  price_changed := (unit is not null and unit <> o.unit_price) or (dfee is not null and dfee <> o.delivery_fee)
          or (ifee is not null and ifee <> o.installation_fee);
  changed := price_changed or (efrom is not null and (efrom is distinct from o.eta_from or eto is distinct from o.eta_to));
  if price_changed then
    n_unit := coalesce(unit, o.unit_price);
    n_dfee := coalesce(dfee, o.delivery_fee);
    n_ifee := coalesce(ifee, o.installation_fee);
    n_items := n_unit * o.quantity;
    n_vat := round((n_items + n_dfee + n_ifee) * o.vat_rate / 100.0)::bigint;
    n_total := n_items + n_dfee + n_ifee + n_vat;
    n_dep := case when o.payment_method = 'deposit' then round(n_total * o.deposit_pct / 100.0)::bigint end;
    update public.supplier_orders set unit_price = n_unit, items_total = n_items,
      discount_total = greatest(discount_total + items_total - n_items, 0), delivery_fee = n_dfee, installation_fee = n_ifee,
      vat_amount = n_vat, total = n_total, deposit_amount = n_dep,
      due_on_delivery = case payment_method when 'cash_on_delivery' then n_total when 'deposit' then n_total - n_dep else 0 end
    where id = o.id;
  end if;
  -- A reply restarts the 72-hour clock, now waiting for the owner.
  update public.supplier_orders set eta_from = coalesce(efrom, eta_from), eta_to = coalesce(eto, eta_to), needs_owner_approval = changed,
    status_changed_at = case when changed then now() else status_changed_at end
  where id = o.id;
  if changed then
    perform public.order_event(o.id, 'supplier', coalesce(note, 'عدّل المورد السعر أو الرسوم أو موعد التسليم'));
  else
    perform public.confirm_order(o.id, 'supplier');
  end if;
  perform public.order_notify(o.id, 'supplier');
end $$;

create or replace function public.owner_accept_changes(p_order uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'owner');
begin
  if o.status <> 'awaiting_supplier' or not o.needs_owner_approval then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  perform public.confirm_order(o.id, 'owner');
  perform public.order_notify(o.id, 'owner');
end $$;

create or replace function public.owner_report_payment(p_order uuid, p_path text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'owner');
  path text := nullif(btrim(coalesce(p_path, '')), '');
begin
  if o.status <> 'awaiting_payment' or o.payment_state not in ('unpaid', 'proof_sent') then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if path is null and o.payment_method = 'bank_transfer' then
    raise exception 'FILE_INVALID' using errcode = '23514';
  end if;
  if path is not null then
    if path !~ ('^' || o.id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$') then
      raise exception 'FILE_INVALID' using errcode = '23514';
    end if;
    if not exists (select 1 from storage.objects s where s.bucket_id = 'order-receipts' and s.name = path) then
      raise exception 'FILE_MISSING' using errcode = '23514';
    end if;
    insert into public.order_receipts (order_id, path, uploaded_by) values (o.id, path, auth.uid());
  end if;
  update public.supplier_orders set payment_state = 'proof_sent' where id = o.id;
  perform public.order_event(o.id, 'owner', case when path is null then 'أفاد المالك بالدفع' else 'أرفق المالك إيصال الدفع' end);
  perform public.order_notify(o.id, 'owner');
end $$;

create or replace function public.supplier_confirm_payment(p_order uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'supplier');
begin
  if o.status = 'awaiting_payment' and o.payment_method = 'deposit' then
    update public.supplier_orders set payment_state = 'deposit_paid' where id = o.id;
    perform public.order_set_status(o.id, 'preparing', 'supplier', 'استلم المورد العربون');
  elsif o.status = 'awaiting_payment' then
    update public.supplier_orders set payment_state = 'paid' where id = o.id;
    perform public.order_set_status(o.id, 'paid', 'supplier', 'استلم المورد المبلغ');
  elsif o.status in ('preparing', 'shipped', 'out_for_delivery', 'delivered') and o.payment_state in ('unpaid', 'deposit_paid')
        and o.payment_method in ('cash_on_delivery', 'deposit') then
    update public.supplier_orders set payment_state = 'paid', due_on_delivery = 0 where id = o.id;
    perform public.order_event(o.id, 'supplier', 'استلم المورد المبلغ');
  else
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  perform public.order_notify(o.id, 'supplier');
end $$;

create or replace function public.supplier_advance_order(p_order uuid, p_to public.supplier_order_status) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'supplier');
begin
  -- Forward only, along paid → preparing → shipped → out_for_delivery → delivered; steps may be skipped.
  if not (o.status in ('paid', 'preparing', 'shipped', 'out_for_delivery')
          and p_to in ('preparing', 'shipped', 'out_for_delivery', 'delivered') and p_to > o.status) then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  perform public.order_set_status(o.id, p_to, 'supplier', null);
  perform public.order_notify(o.id, 'supplier');
end $$;

create or replace function public.owner_confirm_receipt(p_order uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'owner');
begin
  if o.status <> 'delivered' then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if o.payment_state <> 'paid' then
    raise exception 'PAYMENT_PENDING' using errcode = '23514';
  end if;
  perform public.order_set_status(o.id, 'completed', 'owner', null);
  perform public.order_notify(o.id, 'owner');
end $$;

create or replace function public.cancel_order(p_order uuid, p_kind text, p_reason text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  side text := public.order_party(p_order);
  o public.supplier_orders;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
  money boolean;
  ok boolean;
begin
  if side is null or side = 'admin' then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  o := public.order_for(p_order, side);
  if reason is null or char_length(reason) not between 3 and 300 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  money := o.payment_state in ('deposit_paid', 'paid');
  ok := case
    when o.status in ('completed', 'cancelled', 'returned') then false
    when side = 'owner' then p_kind = 'cancelled' and o.status in ('awaiting_supplier', 'awaiting_payment') and not money
    when not money then p_kind = 'cancelled' and o.status not in ('shipped', 'out_for_delivery', 'delivered')
    else p_kind in ('cancelled', 'returned') end;
  if not ok then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if o.status not in ('shipped', 'out_for_delivery', 'delivered') then
    perform public.release_order_stock(o.id);
  end if;
  update public.supplier_orders set cancel_reason = reason, needs_owner_approval = false where id = o.id;
  perform public.order_set_status(o.id, p_kind::public.supplier_order_status, side, reason);
  perform public.order_notify(o.id, side);
end $$;

-- 9. The daily job (service role): stale orders are cancelled, delivered and paid ones complete.
create or replace function public.run_order_timeouts() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  n_cancel int := 0;
  n_done int := 0;
begin
  for r in select id, status, needs_owner_approval from public.supplier_orders
           where (status = 'awaiting_payment' and payment_state = 'unpaid' and status_changed_at < now() - interval '72 hours')
              or (status = 'awaiting_supplier' and status_changed_at < now() - interval '72 hours')
           for update skip locked loop
    perform public.release_order_stock(r.id);
    update public.supplier_orders set cancel_reason = case
        when r.status = 'awaiting_supplier' and r.needs_owner_approval then 'لم يوافق المالك على تعديل المورد خلال 72 ساعة'
        when r.status = 'awaiting_supplier' then 'لم يرد المورد خلال 72 ساعة'
        else 'لم يصل الدفع خلال 72 ساعة' end, needs_owner_approval = false where id = r.id;
    perform public.order_set_status(r.id, 'cancelled', 'system', 'إلغاء تلقائي');
    perform public.order_notify(r.id, 'system');
    n_cancel := n_cancel + 1;
  end loop;
  for r in select id from public.supplier_orders
           where status = 'delivered' and payment_state = 'paid' and delivered_at < now() - interval '7 days'
           for update skip locked loop
    perform public.order_set_status(r.id, 'completed', 'system', 'اكتمل تلقائياً بعد 7 أيام من التسليم');
    perform public.order_notify(r.id, 'system');
    n_done := n_done + 1;
  end loop;
  return jsonb_build_object('cancelled', n_cancel, 'completed', n_done);
end $$;

-- 10. Reading.
create or replace function public.order_view(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  side text := public.order_party(p_order);
  o public.supplier_orders;
begin
  if side is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into o from public.supplier_orders where id = p_order;
  return to_jsonb(o) - 'stock_reserved' || jsonb_build_object(
    'role', side,
    'cover_path', (select path from public.product_images where product_id = o.product_id order by is_cover desc, sort_order limit 1),
    'supplier_name', (select trade_name from public.suppliers where id = o.supplier_id),
    'supplier_phone', case when side <> 'supplier' then (select contact_phone from public.suppliers where id = o.supplier_id) end,
    'owner_name', (select full_name from public.users where id = o.owner_id),
    'city', (select name_ar from public.cities where id = o.city_id),
    'receipts', coalesce((select jsonb_agg(r.path order by r.created_at) from public.order_receipts r where r.order_id = o.id), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'actor', e.actor_kind, 'status', e.status,
        'payment_state', e.payment_state, 'note', e.note) order by e.id) from public.supplier_order_events e where e.order_id = o.id), '[]'));
end $$;

create or replace function public.my_orders(p_filter text, p_q text) returns setof jsonb
language sql stable security definer set search_path = public as $$
  with me as (select public.my_supplier_id() sid),
  term as (select nullif(left(btrim(coalesce(p_q, '')), 60), '') t)
  select jsonb_build_object('id', o.id, 'reference', o.reference, 'product_id', o.product_id, 'product_name', o.product_name,
    'variant_name', o.variant_name, 'quantity', o.quantity, 'total', o.total, 'status', o.status, 'payment_state', o.payment_state,
    'payment_method', o.payment_method, 'needs_owner_approval', o.needs_owner_approval, 'created_at', o.created_at,
    'status_changed_at', o.status_changed_at, 'supplier_name', s.trade_name, 'owner_name', u.full_name, 'city', ci.name_ar,
    'cover_path', (select path from public.product_images where product_id = o.product_id order by is_cover desc, sort_order limit 1))
  from public.supplier_orders o
  cross join me cross join term
  join public.suppliers s on s.id = o.supplier_id
  join public.users u on u.id = o.owner_id
  join public.cities ci on ci.id = o.city_id
  where ((me.sid is not null and o.supplier_id = me.sid) or (me.sid is null and o.owner_id = auth.uid()))
    and case coalesce(p_filter, 'all') when 'active' then o.status not in ('completed', 'cancelled', 'returned')
                                      when 'done' then o.status in ('completed', 'cancelled', 'returned') else true end
    and (term.t is null or o.product_name ilike '%' || term.t || '%' or o.reference ilike '%' || term.t || '%'
         or (me.sid is not null and u.full_name ilike '%' || term.t || '%'))
  order by o.created_at desc
  limit 200
$$;

create or replace function public.supplier_order_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'new', count(*) filter (where status in ('awaiting_supplier', 'awaiting_payment')),
    'in_progress', count(*) filter (where status in ('paid', 'preparing', 'shipped', 'out_for_delivery', 'delivered')),
    'completed', count(*) filter (where status = 'completed'),
    'total_value', coalesce(sum(total) filter (where status not in ('cancelled', 'returned')), 0))
  from public.supplier_orders where supplier_id = public.require_supplier()
$$;

-- 11. The order's conversation stays writable while the order is open, and for 30 days after it ends.
create or replace function public.inquiry_has_live_order(p_inquiry uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.supplier_orders o join public.supplier_inquiries i on i.id = p_inquiry
                 where o.owner_id = i.owner_id and o.product_id = i.product_id
                   and (o.status not in ('completed', 'cancelled', 'returned') or o.status_changed_at > now() - interval '30 days'))
$$;

create or replace function public.check_send_inquiry(p_inquiry uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  role text := public.inquiry_participant(p_inquiry);
  live_order boolean := public.inquiry_has_live_order(p_inquiry);
begin
  if role is null or role = 'admin' then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if role = 'owner' and not live_order then
    perform public.require_partner_pricing();
  end if;
  if not live_order and not public.product_visible((select product_id from public.supplier_inquiries where id = p_inquiry)) then
    raise exception 'INQUIRY_LOCKED' using errcode = '23514';
  end if;
  return role;
end $$;

create or replace function public.inquiry_state(p_inquiry uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  i public.supplier_inquiries;
begin
  if public.inquiry_participant(p_inquiry) is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into i from public.supplier_inquiries where id = p_inquiry;
  return jsonb_build_object('locked', not public.product_visible(i.product_id) and not public.inquiry_has_live_order(i.id), 'status', i.status);
end $$;

-- The conversation page reads the same lock.
create or replace function public.inquiry_view(p_inquiry uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  role text := public.inquiry_participant(p_inquiry);
  i public.supplier_inquiries;
begin
  if role is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into i from public.supplier_inquiries where id = p_inquiry;
  return jsonb_build_object(
    'id', i.id, 'role', role, 'status', i.status, 'last_sender', i.last_sender, 'created_at', i.created_at,
    'locked', not public.product_visible(i.product_id) and not public.inquiry_has_live_order(i.id),
    'product_id', i.product_id, 'product_name', (select name from public.supplier_products where id = i.product_id),
    'cover_path', (select path from public.product_images where product_id = i.product_id order by is_cover desc, sort_order limit 1),
    'supplier_name', (select trade_name from public.suppliers where id = i.supplier_id),
    'owner_name', (select full_name from public.users where id = i.owner_id),
    'city_id', i.city_id, 'city', (select name_ar from public.cities where id = i.city_id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender_kind', m.sender_kind, 'body', m.body,
        'attachments', to_jsonb(m.attachments), 'created_at', m.created_at) order by m.created_at, m.id)
      from public.inquiry_messages m where m.inquiry_id = i.id), '[]'));
end $$;

-- 12. Receipts: a private bucket. The browser uploads through signed links issued after the checks; parties read.
create or replace function public.can_read_order_receipt(name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  head text := split_part(name, '/', 1);
begin
  if head !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.order_party(head::uuid) is not null;
end $$;

do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('order-receipts', 'order-receipts', false, 5 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do nothing;
  create policy jolt_order_receipts_select on storage.objects for select to authenticated
    using (bucket_id = 'order-receipts' and public.can_read_order_receipt(name));
end $$;

-- 13. Grants.
do $$
declare f text;
begin
  foreach f in array array['public.order_party(uuid)', 'public.quote_order(uuid, uuid, int, int, boolean, boolean, text)',
    'public.product_purchase_options(uuid, int)', 'public.place_order(jsonb)', 'public.supplier_confirm_order(uuid, jsonb)',
    'public.owner_accept_changes(uuid)', 'public.owner_report_payment(uuid, text)', 'public.supplier_confirm_payment(uuid)',
    'public.supplier_advance_order(uuid, public.supplier_order_status)', 'public.owner_confirm_receipt(uuid)',
    'public.cancel_order(uuid, text, text)', 'public.order_view(uuid)', 'public.my_orders(text, text)',
    'public.supplier_order_counts()', 'public.can_read_order_receipt(text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.order_live_offer(uuid, public.offer_kind[])',
    'public.compute_order(uuid, uuid, int, int, boolean, boolean, text, bigint, bigint, bigint)',
    'public.require_order_buyer(uuid)', 'public.order_event(uuid, text, text)',
    'public.order_set_status(uuid, public.supplier_order_status, text, text)', 'public.order_notify(uuid, text)',
    'public.confirm_order(uuid, text)', 'public.release_order_stock(uuid)', 'public.order_for(uuid, text)',
    'public.inquiry_has_live_order(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  execute 'revoke execute on function public.run_order_timeouts() from public, anon, authenticated';
  execute 'grant execute on function public.run_order_timeouts() to service_role';
end $$;
