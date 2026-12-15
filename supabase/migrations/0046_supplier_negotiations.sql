-- 0046 partner pricing phase 4: «تفاوض على السعر» — offers and counter-offers kept with their times, a binding quote
-- priced by the database with a validity date, and «تأكيد الشراء» that turns the quote into a phase-3 order.
-- A negotiation never takes payment. Nothing here reads or changes stays, bookings or guest services.

-- 1. Types and tables.
create type public.supplier_negotiation_status as enum ('open', 'agreed', 'declined', 'withdrawn', 'expired', 'ordered', 'quote_expired');
create sequence public.supplier_negotiation_ref_seq start 1000001;

create table public.supplier_negotiations (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('JN' || lpad(nextval('public.supplier_negotiation_ref_seq')::text, 7, '0')),
  product_id uuid not null references public.supplier_products (id) on delete restrict,
  variant_id uuid references public.product_variants (id) on delete set null,
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  owner_id uuid not null references public.users (id) on delete restrict,
  city_id int not null references public.cities (id),
  inquiry_id uuid references public.supplier_inquiries (id) on delete set null,
  quantity int not null check (quantity between 1 and 10000),
  with_delivery boolean not null,
  with_installation boolean not null,
  status public.supplier_negotiation_status not null default 'open',
  turn text not null check (turn in ('owner', 'supplier')),
  last_offer_at timestamptz not null default now(),
  end_reason text check (char_length(end_reason) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index supplier_negotiations_one_open_idx on public.supplier_negotiations (product_id, owner_id) where status = 'open';
create index supplier_negotiations_supplier_idx on public.supplier_negotiations (supplier_id, status, last_offer_at desc);
create index supplier_negotiations_owner_idx on public.supplier_negotiations (owner_id, created_at desc);
create trigger supplier_negotiations_touch before update on public.supplier_negotiations for each row execute function public.touch_updated_at();
create trigger supplier_negotiations_audit after insert or update or delete on public.supplier_negotiations
  for each row execute function public.audit_row();

create table public.negotiation_offers (
  id bigint generated always as identity primary key,
  negotiation_id uuid not null references public.supplier_negotiations (id) on delete cascade,
  actor text not null check (actor in ('owner', 'supplier')),
  actor_id uuid references public.users (id) on delete set null,
  quantity int not null check (quantity between 1 and 10000),
  unit_price bigint not null check (unit_price between 1 and 1000000000),
  delivery_fee bigint check (delivery_fee between 0 and 10000000),
  installation_fee bigint check (installation_fee between 0 and 10000000),
  lead_days_min int check (lead_days_min between 0 and 120),
  lead_days_max int check (lead_days_max between 0 and 120),
  valid_days int check (valid_days between 1 and 30),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default clock_timestamp()
);
create index negotiation_offers_negotiation_idx on public.negotiation_offers (negotiation_id, id);

create table public.supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  negotiation_id uuid not null unique references public.supplier_negotiations (id) on delete cascade,
  product_id uuid not null references public.supplier_products (id) on delete restrict,
  variant_id uuid references public.product_variants (id) on delete set null,
  supplier_id uuid not null references public.suppliers (id) on delete restrict,
  owner_id uuid not null references public.users (id) on delete restrict,
  city_id int not null references public.cities (id),
  quantity int not null check (quantity between 1 and 10000),
  with_delivery boolean not null,
  with_installation boolean not null,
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
  lead_days_min int not null,
  lead_days_max int not null,
  warranty text,
  sale_terms text,
  return_policy text,
  valid_until timestamptz not null,
  status text not null default 'active' check (status in ('active', 'ordered', 'expired')),
  order_id uuid references public.supplier_orders (id) on delete set null,
  created_at timestamptz not null default now()
);
create index supplier_quotes_open_idx on public.supplier_quotes (valid_until) where status = 'active';
create trigger supplier_quotes_audit after insert or update or delete on public.supplier_quotes
  for each row execute function public.audit_row();

alter table public.supplier_negotiations enable row level security;
alter table public.negotiation_offers enable row level security;
alter table public.supplier_quotes enable row level security;
create policy supplier_negotiations_read on public.supplier_negotiations for select to authenticated
  using (owner_id = auth.uid() or public.is_supplier_member(supplier_id) or public.is_admin());
create policy negotiation_offers_read on public.negotiation_offers for select to authenticated
  using (exists (select 1 from public.supplier_negotiations n where n.id = negotiation_id
                 and (n.owner_id = auth.uid() or public.is_supplier_member(n.supplier_id) or public.is_admin())));
create policy supplier_quotes_read on public.supplier_quotes for select to authenticated
  using (owner_id = auth.uid() or public.is_supplier_member(supplier_id) or public.is_admin());
revoke all on public.supplier_negotiations, public.negotiation_offers, public.supplier_quotes from anon;
revoke insert, update, delete, truncate on public.supplier_negotiations, public.negotiation_offers, public.supplier_quotes from authenticated;
grant select on public.supplier_negotiations, public.negotiation_offers, public.supplier_quotes to authenticated;

-- 2. Internal helpers.
-- The product's terms for a city: the same checks as checkout, without the price. Returns the city's row.
create or replace function public.negotiation_terms(p_product uuid, p_variant uuid, p_city int, p_qty int, p_delivery boolean,
  p_installation boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.supplier_products;
  c record;
begin
  select * into p from public.supplier_products where id = p_product;
  if exists (select 1 from public.product_variants where product_id = p.id) and p_variant is null then
    raise exception 'VARIANT_REQUIRED' using errcode = '23514';
  end if;
  if p_variant is not null and not exists (select 1 from public.product_variants where id = p_variant and product_id = p.id) then
    raise exception 'VARIANT_INVALID' using errcode = '23514';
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
  return to_jsonb(c);
end $$;

-- Locks a negotiation for the caller; anyone but the owner or a member of the supplier reads «not found».
create or replace function public.negotiation_lock(p_id uuid) returns public.supplier_negotiations
language plpgsql volatile security definer set search_path = public as $$
declare
  n public.supplier_negotiations;
begin
  select * into n from public.supplier_negotiations where id = p_id for update;
  if not found or not (n.owner_id = auth.uid() or public.is_supplier_member(n.supplier_id)) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  return n;
end $$;

create or replace function public.negotiation_side(n public.supplier_negotiations) returns text
language sql stable security definer set search_path = public as $$
  select case when n.owner_id = auth.uid() then 'owner' else 'supplier' end
$$;

-- A line in the owner–supplier conversation of the product, from the side that acted.
create or replace function public.negotiation_message(p_id uuid, p_side text, p_body text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  n public.supplier_negotiations;
begin
  select * into n from public.supplier_negotiations where id = p_id;
  insert into public.inquiry_messages (inquiry_id, sender_kind, sender_id, body) values (n.inquiry_id, p_side, auth.uid(), p_body);
  update public.supplier_inquiries set status = 'open', last_sender = p_side, last_message_at = now(),
    owner_read_at = case when p_side = 'owner' then now() else owner_read_at end,
    supplier_read_at = case when p_side = 'supplier' then now() else supplier_read_at end
  where id = n.inquiry_id;
end $$;

create or replace function public.sar_text(p_halalas bigint) returns text
language sql immutable set search_path = public as $$
  select trim(to_char(p_halalas / 100.0, 'FM999999990.00')) || ' ر.س'
$$;

-- Tells the other side (or both, for the system) that the negotiation changed.
create or replace function public.negotiation_notify(p_id uuid, p_actor text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  n public.supplier_negotiations;
  payload jsonb;
begin
  select * into n from public.supplier_negotiations where id = p_id;
  payload := jsonb_build_object('negotiation_id', n.id, 'reference', n.reference, 'status', n.status,
    'name', (select name from public.supplier_products where id = n.product_id));
  if p_actor in ('supplier', 'system') then
    perform public.notify_user(n.owner_id, 'negotiation_update', payload || jsonb_build_object('to', 'owner'));
  end if;
  if p_actor in ('owner', 'system') then
    perform public.notify_supplier(n.supplier_id, 'negotiation_update', payload || jsonb_build_object('to', 'supplier'));
  end if;
end $$;

-- 3. The owner opens a negotiation with a first offer.
create or replace function public.start_negotiation(p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  product uuid := (p ->> 'product')::uuid;
  variant uuid := nullif(p ->> 'variant', '')::uuid;
  city int := (p ->> 'city')::int;
  qty int := (p ->> 'quantity')::int;
  dlv boolean := coalesce((p ->> 'delivery')::boolean, false);
  inst boolean := coalesce((p ->> 'installation')::boolean, false);
  unit bigint := nullif(p ->> 'unit_price', '')::bigint;
  note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  pr public.supplier_products;
  nid uuid;
  ref text;
  iid uuid;
begin
  perform public.require_order_buyer(product);
  perform pg_advisory_xact_lock(hashtextextended('negotiation:' || auth.uid()::text, 0));
  select * into pr from public.supplier_products where id = product;
  if jsonb_array_length(public.supplier_payment_options(pr.supplier_id) -> 'methods') = 0 then
    raise exception 'METHOD_UNAVAILABLE' using errcode = '23514';
  end if;
  perform public.negotiation_terms(product, variant, city, qty, dlv, inst);
  if unit is null or unit not between 1 and 1000000000 then
    raise exception 'PRICE_INVALID' using errcode = '23514';
  end if;
  if char_length(note) > 500 then
    raise exception 'NOTE_TOO_LONG' using errcode = '23514';
  end if;
  if exists (select 1 from public.supplier_negotiations where product_id = product and owner_id = auth.uid() and status = 'open') then
    raise exception 'NEGOTIATION_OPEN' using errcode = '23514';
  end if;
  if (select count(*) from public.supplier_negotiations where owner_id = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'RATE_LIMITED' using errcode = '23514';
  end if;

  insert into public.supplier_inquiries (product_id, supplier_id, owner_id, city_id, last_sender, owner_read_at)
  values (product, pr.supplier_id, auth.uid(), city, 'owner', now())
  on conflict (product_id, owner_id) do update set status = 'open'
  returning id into iid;
  insert into public.supplier_negotiations (product_id, variant_id, supplier_id, owner_id, city_id, inquiry_id, quantity,
    with_delivery, with_installation, turn)
  values (product, variant, pr.supplier_id, auth.uid(), city, iid, qty, dlv, inst, 'supplier')
  returning id, reference into nid, ref;
  insert into public.negotiation_offers (negotiation_id, actor, actor_id, quantity, unit_price, note)
  values (nid, 'owner', auth.uid(), qty, unit, note);
  perform public.negotiation_message(nid, 'owner', 'تفاوض ' || ref || ': عرض ' || public.sar_text(unit) || ' للوحدة × ' || qty);
  perform public.notify_supplier(pr.supplier_id, 'negotiation_new', jsonb_build_object('negotiation_id', nid, 'reference', ref,
    'name', pr.name, 'owner_name', (select full_name from public.users where id = auth.uid())));
  return nid;
end $$;

-- 4. Turns: counter, accept, decline; either side may withdraw.
create or replace function public.negotiation_counter(p_id uuid, p jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  n public.supplier_negotiations := public.negotiation_lock(p_id);
  side text := public.negotiation_side(n);
  qty int := nullif(p ->> 'quantity', '')::int;
  unit bigint := nullif(p ->> 'unit_price', '')::bigint;
  note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  dfee bigint;
  ifee bigint;
  lmin int;
  lmax int;
  vdays int;
begin
  if n.status <> 'open' then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if (select count(*) from public.negotiation_offers where negotiation_id = n.id) >= 20 then
    raise exception 'TOO_MANY_OFFERS' using errcode = '23514';
  end if;
  if n.turn <> side then
    raise exception 'NOT_YOUR_TURN' using errcode = '23514';
  end if;
  if not public.product_visible(n.product_id) then
    raise exception 'INQUIRY_LOCKED' using errcode = '23514';
  end if;
  if unit is null or unit not between 1 and 1000000000 then
    raise exception 'PRICE_INVALID' using errcode = '23514';
  end if;
  perform public.negotiation_terms(n.product_id, n.variant_id, n.city_id, qty, n.with_delivery, n.with_installation);
  if char_length(note) > 500 then
    raise exception 'NOTE_TOO_LONG' using errcode = '23514';
  end if;
  -- Fees, delivery days and validity are the supplier's; the owner's values for them are ignored.
  if side = 'supplier' then
    dfee := nullif(p ->> 'delivery_fee', '')::bigint;
    ifee := nullif(p ->> 'installation_fee', '')::bigint;
    lmin := nullif(p ->> 'lead_days_min', '')::int;
    lmax := nullif(p ->> 'lead_days_max', '')::int;
    vdays := coalesce(nullif(p ->> 'valid_days', '')::int, 3);
    if (dfee is not null and (dfee not between 0 and 10000000 or (not n.with_delivery and dfee > 0)))
       or (ifee is not null and (ifee not between 0 and 10000000 or (not n.with_installation and ifee > 0))) then
      raise exception 'AMOUNT_INVALID' using errcode = '23514';
    end if;
    if (lmin is null) <> (lmax is null) or lmin not between 0 and 120 or lmax not between 0 and 120 or lmin > lmax then
      raise exception 'LEAD_DAYS_INVALID' using errcode = '23514';
    end if;
    if vdays not between 1 and 30 then
      raise exception 'VALIDITY_INVALID' using errcode = '23514';
    end if;
  end if;
  insert into public.negotiation_offers (negotiation_id, actor, actor_id, quantity, unit_price, delivery_fee, installation_fee,
    lead_days_min, lead_days_max, valid_days, note)
  values (n.id, side, auth.uid(), qty, unit, dfee, ifee, lmin, lmax, vdays, note);
  update public.supplier_negotiations set turn = case when side = 'owner' then 'supplier' else 'owner' end,
    quantity = qty, last_offer_at = now() where id = n.id;
  perform public.negotiation_message(n.id, side, 'تفاوض ' || n.reference || ': عرض مقابل ' || public.sar_text(unit) || ' للوحدة × ' || qty);
  perform public.negotiation_notify(n.id, side);
end $$;

-- Acceptance prices the binding quote from the last offer and the supplier's latest fees and days.
create or replace function public.negotiation_accept(p_id uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  n public.supplier_negotiations := public.negotiation_lock(p_id);
  side text := public.negotiation_side(n);
  last public.negotiation_offers;
  pr public.supplier_products;
  v public.product_variants;
  s public.suppliers;
  c jsonb;
  dfee bigint := 0;
  ifee bigint := 0;
  lmin int;
  lmax int;
  items bigint;
  vat int := 0;
  vat_amt bigint;
  qid uuid;
begin
  if n.status <> 'open' then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if n.turn <> side then
    raise exception 'NOT_YOUR_TURN' using errcode = '23514';
  end if;
  if not public.product_visible(n.product_id) then
    raise exception 'INQUIRY_LOCKED' using errcode = '23514';
  end if;
  select * into last from public.negotiation_offers where negotiation_id = n.id order by id desc limit 1;
  select * into pr from public.supplier_products where id = n.product_id;
  select * into v from public.product_variants where id = n.variant_id;
  select * into s from public.suppliers where id = n.supplier_id;
  c := public.negotiation_terms(n.product_id, n.variant_id, n.city_id, last.quantity, n.with_delivery, n.with_installation);
  if n.with_delivery then
    dfee := coalesce((select o.delivery_fee from public.negotiation_offers o where o.negotiation_id = n.id and o.actor = 'supplier'
                      and o.delivery_fee is not null order by o.id desc limit 1), (c ->> 'delivery_fee')::bigint);
  end if;
  if n.with_installation then
    ifee := coalesce((select o.installation_fee from public.negotiation_offers o where o.negotiation_id = n.id and o.actor = 'supplier'
                      and o.installation_fee is not null order by o.id desc limit 1), (c ->> 'installation_fee')::bigint);
  end if;
  select o.lead_days_min, o.lead_days_max into lmin, lmax from public.negotiation_offers o
  where o.negotiation_id = n.id and o.actor = 'supplier' and o.lead_days_min is not null order by o.id desc limit 1;
  lmin := coalesce(lmin, (c ->> 'lead_days_min')::int);
  lmax := coalesce(lmax, (c ->> 'lead_days_max')::int);
  items := last.unit_price * last.quantity;
  if s.vat_number is not null and not pr.prices_include_vat then
    vat := 15;
  end if;
  vat_amt := round((items + dfee + ifee) * vat / 100.0)::bigint;
  -- No «saving» on a quote: a negotiated price has no verifiable reference price to compare against.

  insert into public.supplier_quotes (negotiation_id, product_id, variant_id, supplier_id, owner_id, city_id, quantity, with_delivery,
    with_installation, product_name, variant_name, unit_price, items_total, discount_total, delivery_fee, installation_fee, vat_rate,
    vat_amount, total, lead_days_min, lead_days_max, warranty, sale_terms, return_policy, valid_until)
  values (n.id, n.product_id, n.variant_id, n.supplier_id, n.owner_id, n.city_id, last.quantity, n.with_delivery, n.with_installation,
    pr.name, v.name, last.unit_price, items, 0, dfee, ifee, vat, vat_amt,
    items + dfee + ifee + vat_amt, lmin, lmax, pr.warranty, pr.sale_terms, pr.return_policy,
    now() + make_interval(days => case when last.actor = 'supplier' then coalesce(last.valid_days, 3) else 3 end))
  returning id into qid;
  update public.supplier_negotiations set status = 'agreed', quantity = last.quantity where id = n.id;
  perform public.negotiation_message(n.id, side, 'تفاوض ' || n.reference || ': تم الاتفاق على ' || public.sar_text(last.unit_price)
    || ' للوحدة × ' || last.quantity);
  perform public.negotiation_notify(n.id, side);
  return qid;
end $$;

create or replace function public.negotiation_decline(p_id uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  n public.supplier_negotiations := public.negotiation_lock(p_id);
  side text := public.negotiation_side(n);
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if n.status <> 'open' then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if n.turn <> side then
    raise exception 'NOT_YOUR_TURN' using errcode = '23514';
  end if;
  if reason is null or char_length(reason) not between 3 and 300 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  update public.supplier_negotiations set status = 'declined', end_reason = reason where id = n.id;
  perform public.negotiation_message(n.id, side, 'تفاوض ' || n.reference || ': رُفض العرض — ' || reason);
  perform public.negotiation_notify(n.id, side);
end $$;

create or replace function public.negotiation_withdraw(p_id uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  n public.supplier_negotiations := public.negotiation_lock(p_id);
  side text := public.negotiation_side(n);
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if n.status <> 'open' then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if char_length(reason) > 300 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  update public.supplier_negotiations set status = 'withdrawn', end_reason = reason where id = n.id;
  perform public.negotiation_message(n.id, side, 'تفاوض ' || n.reference || ': انسحب ' || case when side = 'owner' then 'المالك' else 'المورد' end
    || coalesce(' — ' || reason, ''));
  perform public.negotiation_notify(n.id, side);
end $$;

-- 5. Reading.
create or replace function public.negotiation_view(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  n public.supplier_negotiations;
  role text;
  c record;
  qt public.supplier_quotes;
begin
  select * into n from public.supplier_negotiations where id = p_id;
  role := case when not found then null when n.owner_id = auth.uid() then 'owner'
               when public.is_supplier_member(n.supplier_id) then 'supplier' when public.is_admin() then 'admin' end;
  if role is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into c from public.product_cities(n.product_id) x where x.city_id = n.city_id;
  select * into qt from public.supplier_quotes where negotiation_id = n.id;
  return to_jsonb(n) || jsonb_build_object(
    'role', role,
    'offers', coalesce((select jsonb_agg(to_jsonb(o) - 'negotiation_id' - 'actor_id' order by o.id)
                        from public.negotiation_offers o where o.negotiation_id = n.id), '[]'),
    'quote', case when qt.id is null then null else to_jsonb(qt) end,
    'order_id', qt.order_id,
    'product_name', (select name from public.supplier_products where id = n.product_id),
    'variant_name', (select name from public.product_variants where id = n.variant_id),
    'min_qty', (select min_order_qty from public.supplier_products where id = n.product_id),
    'cover_path', (select path from public.product_images where product_id = n.product_id order by is_cover desc, sort_order limit 1),
    'supplier_name', (select trade_name from public.suppliers where id = n.supplier_id),
    'owner_name', (select full_name from public.users where id = n.owner_id),
    'city', (select name_ar from public.cities where id = n.city_id),
    'base_delivery_fee', c.delivery_fee, 'base_installation_fee', c.installation_fee,
    'base_lead_min', c.lead_days_min, 'base_lead_max', c.lead_days_max);
end $$;

create or replace function public.my_negotiations(p_filter text, p_q text) returns setof jsonb
language sql stable security definer set search_path = public as $$
  with me as (select public.my_supplier_id() sid),
  term as (select nullif(left(btrim(coalesce(p_q, '')), 60), '') t)
  select jsonb_build_object('id', n.id, 'reference', n.reference, 'product_id', n.product_id, 'product_name', p.name,
    'status', n.status, 'turn', n.turn, 'role', case when me.sid is null then 'owner' else 'supplier' end,
    'quantity', n.quantity, 'last_offer_at', n.last_offer_at, 'created_at', n.created_at,
    'unit_price', (select o.unit_price from public.negotiation_offers o where o.negotiation_id = n.id order by o.id desc limit 1),
    'supplier_name', s.trade_name, 'owner_name', u.full_name, 'city', ci.name_ar,
    'cover_path', (select path from public.product_images where product_id = n.product_id order by is_cover desc, sort_order limit 1))
  from public.supplier_negotiations n
  cross join me cross join term
  join public.supplier_products p on p.id = n.product_id
  join public.suppliers s on s.id = n.supplier_id
  join public.users u on u.id = n.owner_id
  join public.cities ci on ci.id = n.city_id
  where ((me.sid is not null and n.supplier_id = me.sid) or (me.sid is null and n.owner_id = auth.uid()))
    and case coalesce(p_filter, 'all')
          when 'my_turn' then n.status = 'open' and n.turn = case when me.sid is null then 'owner' else 'supplier' end
          when 'their_turn' then n.status = 'open' and n.turn <> case when me.sid is null then 'owner' else 'supplier' end
          when 'ended' then n.status not in ('open', 'agreed')
          else true end
    and (term.t is null or p.name ilike '%' || term.t || '%' or n.reference ilike '%' || term.t || '%'
         or (me.sid is not null and u.full_name ilike '%' || term.t || '%'))
  order by n.last_offer_at desc
  limit 200
$$;

create or replace function public.supplier_negotiation_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('my_turn', count(*) filter (where status = 'open' and turn = 'supplier'),
                            'open', count(*) filter (where status = 'open'))
  from public.supplier_negotiations where supplier_id = public.require_supplier()
$$;

-- 6. The daily job (service role): unanswered offers expire after 72 hours, unused quotes at their date.
create or replace function public.run_negotiation_timeouts() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  n_exp int := 0;
  n_q int := 0;
begin
  for r in select id from public.supplier_negotiations where status = 'open' and last_offer_at < now() - interval '72 hours'
           for update skip locked loop
    update public.supplier_negotiations set status = 'expired', end_reason = 'لم يُرد على العرض خلال 72 ساعة' where id = r.id;
    perform public.negotiation_notify(r.id, 'system');
    n_exp := n_exp + 1;
  end loop;
  for r in select id, negotiation_id from public.supplier_quotes where status = 'active' and valid_until < now()
           for update skip locked loop
    update public.supplier_quotes set status = 'expired' where id = r.id;
    update public.supplier_negotiations set status = 'quote_expired' where id = r.negotiation_id;
    perform public.negotiation_notify(r.negotiation_id, 'system');
    n_q := n_q + 1;
  end loop;
  return jsonb_build_object('expired', n_exp, 'quotes_expired', n_q);
end $$;

-- 7. The product page: «تفاوض على السعر» shows for any price type, with the caller's negotiation in progress.
create or replace function public.product_purchase_options(p_product uuid, p_city int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.supplier_products;
  m jsonb;
  can boolean;
begin
  perform public.require_partner_pricing();
  if not public.product_visible(p_product) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into p from public.supplier_products where id = p_product;
  m := public.supplier_payment_options(p.supplier_id) -> 'methods';
  can := jsonb_array_length(m) > 0 and not public.is_admin() and public.my_supplier_id() is null
    and exists (select 1 from public.product_cities(p.id) c where c.city_id = p_city and (c.delivery_available or c.installation_available));
  return jsonb_build_object('methods', m, 'buyable', can and p.price_type <> 'negotiable', 'negotiable', can,
    'negotiation_id', (select n.id from public.supplier_negotiations n where n.product_id = p.id and n.owner_id = auth.uid()
                       and n.status in ('open', 'agreed') order by n.created_at desc limit 1));
end $$;

-- 8. Grants.
do $$
declare f text;
begin
  foreach f in array array['public.start_negotiation(jsonb)', 'public.negotiation_counter(uuid, jsonb)', 'public.negotiation_accept(uuid)',
    'public.negotiation_decline(uuid, text)', 'public.negotiation_withdraw(uuid, text)', 'public.negotiation_view(uuid)',
    'public.my_negotiations(text, text)', 'public.supplier_negotiation_counts()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.negotiation_terms(uuid, uuid, int, int, boolean, boolean)', 'public.negotiation_lock(uuid)',
    'public.negotiation_side(public.supplier_negotiations)', 'public.negotiation_message(uuid, text, text)',
    'public.negotiation_notify(uuid, text)', 'public.sar_text(bigint)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  execute 'revoke execute on function public.run_negotiation_timeouts() from public, anon, authenticated';
  execute 'grant execute on function public.run_negotiation_timeouts() to service_role';
end $$;

-- 9. «تأكيد الشراء»: a binding quote becomes a phase-3 order at its amounts.
alter table public.supplier_orders add column quote_id uuid references public.supplier_quotes (id) on delete set null;
create unique index supplier_orders_quote_idx on public.supplier_orders (quote_id) where quote_id is not null;

-- The owner's active quote, locked when p_lock; anyone else reads «not found», a used or late one «expired».
create or replace function public.quote_for_owner(p_quote uuid, p_lock boolean) returns public.supplier_quotes
language plpgsql volatile security definer set search_path = public as $$
declare
  qt public.supplier_quotes;
begin
  if p_lock then
    select * into qt from public.supplier_quotes where id = p_quote for update;
  else
    select * into qt from public.supplier_quotes where id = p_quote;
  end if;
  if not found or qt.owner_id is distinct from auth.uid() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.require_order_buyer(qt.product_id);
  if qt.status <> 'active' or qt.valid_until <= now() then
    raise exception 'QUOTE_EXPIRED' using errcode = '23514';
  end if;
  return qt;
end $$;

-- What the owner would pay with a method: the quote's total, today's deposit percent and dates.
create or replace function public.quote_payment_terms(qt public.supplier_quotes, p_method text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  opts jsonb := public.supplier_payment_options(qt.supplier_id);
  pct int := (opts ->> 'deposit_pct')::int;
  dep bigint;
  today date := (now() at time zone 'Asia/Riyadh')::date;
begin
  if p_method is not null and not (opts -> 'methods' ? p_method) then
    raise exception 'METHOD_UNAVAILABLE' using errcode = '23514';
  end if;
  dep := case when p_method = 'deposit' then round(qt.total * pct / 100.0)::bigint end;
  return jsonb_build_object('total', qt.total, 'deposit_pct', pct, 'deposit_amount', dep,
    'due_on_delivery', case p_method when 'deposit' then qt.total - dep when 'cash_on_delivery' then qt.total else 0 end,
    'methods', opts -> 'methods', 'eta_from', today + qt.lead_days_min, 'eta_to', today + qt.lead_days_max,
    'valid_until', qt.valid_until);
end $$;

create or replace function public.quote_checkout(p_quote uuid, p_method text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  return public.quote_payment_terms(public.quote_for_owner(p_quote, false), nullif(p_method, ''));
end $$;

create or replace function public.place_quote_order(p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  qt public.supplier_quotes;
  method text := nullif(p ->> 'method', '');
  addr text := btrim(coalesce(p ->> 'address', ''));
  note text := nullif(btrim(coalesce(p ->> 'note', '')), '');
  t jsonb;
  inv record;
  d public.supplier_payout_details;
  nref text;
  oid uuid;
  ref text;
begin
  perform pg_advisory_xact_lock(hashtextextended('place_order:' || auth.uid()::text, 0));
  qt := public.quote_for_owner((p ->> 'quote')::uuid, true);
  if method is null then
    raise exception 'METHOD_UNAVAILABLE' using errcode = '23514';
  end if;
  t := public.quote_payment_terms(qt, method);
  if char_length(addr) not between 5 and 300 then
    raise exception 'ADDRESS_INVALID' using errcode = '23514';
  end if;
  if char_length(note) > 500 then
    raise exception 'NOTE_TOO_LONG' using errcode = '23514';
  end if;
  if (select count(*) from public.supplier_orders where owner_id = auth.uid() and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'RATE_LIMITED' using errcode = '23514';
  end if;
  if (p ->> 'expected_total') is null or (p ->> 'expected_total')::bigint <> qt.total
     or (method = 'deposit' and ((p ->> 'expected_deposit') is null
         or (p ->> 'expected_deposit')::bigint is distinct from (t ->> 'deposit_amount')::bigint)) then
    raise exception 'PRICE_CHANGED' using errcode = '23514';
  end if;
  select i.stock_status, i.quantity into inv from public.product_inventory i
  where i.product_id = qt.product_id and i.variant_id is not distinct from qt.variant_id for update;
  select * into d from public.supplier_payout_details where supplier_id = qt.supplier_id;

  insert into public.supplier_orders (product_id, variant_id, supplier_id, owner_id, city_id, quantity, with_delivery, with_installation,
    address, note, payment_method, deposit_pct, payout, product_name, variant_name, unit_price, items_total, discount_total,
    delivery_fee, installation_fee, vat_rate, vat_amount, total, deposit_amount, due_on_delivery, eta_from, eta_to,
    warranty, sale_terms, return_policy, quote_id)
  values (qt.product_id, qt.variant_id, qt.supplier_id, auth.uid(), qt.city_id, qt.quantity, qt.with_delivery, qt.with_installation,
    addr, note, method::public.supplier_order_payment_method,
    case when method = 'deposit' then (t ->> 'deposit_pct')::int end,
    jsonb_build_object('iban', case when method in ('bank_transfer', 'deposit') then d.iban end,
      'beneficiary', case when method in ('bank_transfer', 'deposit') then d.beneficiary end,
      'bank_name', case when method in ('bank_transfer', 'deposit') then d.bank_name end,
      'payment_link', case when method in ('payment_link', 'deposit') then d.payment_link end),
    qt.product_name, qt.variant_name, qt.unit_price, qt.items_total, qt.discount_total, qt.delivery_fee, qt.installation_fee,
    qt.vat_rate, qt.vat_amount, qt.total, (t ->> 'deposit_amount')::bigint, (t ->> 'due_on_delivery')::bigint,
    (t ->> 'eta_from')::date, (t ->> 'eta_to')::date, qt.warranty, qt.sale_terms, qt.return_policy, qt.id)
  returning id, reference into oid, ref;
  perform public.order_event(oid, 'owner', note);
  update public.supplier_quotes set status = 'ordered', order_id = oid where id = qt.id;
  update public.supplier_negotiations set status = 'ordered' where id = qt.negotiation_id returning reference into nref;
  update public.supplier_orders set inquiry_id = (select inquiry_id from public.supplier_negotiations where id = qt.negotiation_id)
  where id = oid;
  perform public.negotiation_message(qt.negotiation_id, 'owner', 'طلب شراء ' || ref || ' من عرض السعر ' || nref || ' — الكمية ' || qt.quantity);
  perform public.notify_supplier(qt.supplier_id, 'order_new', jsonb_build_object('order_id', oid, 'reference', ref, 'name', qt.product_name,
    'owner_name', (select full_name from public.users where id = auth.uid())));
  -- The price is agreed; only short or unknown stock waits for the supplier.
  if inv.stock_status is null or inv.stock_status in ('on_order', 'out') or (inv.quantity is not null and inv.quantity < qt.quantity) then
    perform public.order_set_status(oid, 'awaiting_supplier', 'system', 'stock');
  else
    perform public.confirm_order(oid, 'system');
  end if;
  return oid;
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
  -- An order from a binding quote keeps its price: only the delivery dates may change (with the owner's approval).
  if o.quote_id is not null and ((unit is not null and unit <> o.unit_price) or (dfee is not null and dfee <> o.delivery_fee)
                                  or (ifee is not null and ifee <> o.installation_fee)) then
    raise exception 'QUOTE_LOCKED' using errcode = '23514';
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

do $$
declare f text;
begin
  foreach f in array array['public.quote_checkout(uuid, text)', 'public.place_quote_order(jsonb)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.quote_for_owner(uuid, boolean)', 'public.quote_payment_terms(public.supplier_quotes, text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
