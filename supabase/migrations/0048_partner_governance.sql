-- 0048 partner pricing phase 5b: supplier agreement and its gating, recorded-only commission, cities, admin monitoring.
-- Commission is recorded for Jolt's own accounting only: nothing is charged, collected, deducted or shown to suppliers.

-- 1. The supplier agreement. Gating starts only once a version is published.
create table public.supplier_agreements (
  version serial primary key,
  body text not null check (char_length(body) between 50 and 20000),
  published_at timestamptz not null default now(),
  published_by uuid references public.users (id) on delete set null
);
create table public.supplier_agreement_acceptances (
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  version int not null references public.supplier_agreements (version) on delete cascade,
  user_id uuid references public.users (id) on delete set null,
  accepted_at timestamptz not null default now(),
  primary key (supplier_id, version)
);
create trigger supplier_agreements_audit after insert or update or delete on public.supplier_agreements
  for each row execute function public.audit_row();

create or replace function public.agreement_ok(p_supplier uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (select 1 from public.supplier_agreements)
      or exists (select 1 from public.supplier_agreement_acceptances a where a.supplier_id = p_supplier
                 and a.version = (select max(version) from public.supplier_agreements))
$$;

create or replace function public.admin_publish_agreement(p_body text) returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  body text := btrim(coalesce(p_body, ''));
  v int;
  s record;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if char_length(body) not between 50 and 20000 then
    raise exception 'AGREEMENT_TEXT_INVALID' using errcode = '23514';
  end if;
  insert into public.supplier_agreements (body, published_by) values (body, auth.uid()) returning version into v;
  for s in select id from public.suppliers where status = 'approved' loop
    perform public.notify_supplier(s.id, 'agreement_published', jsonb_build_object('version', v));
  end loop;
  return v;
end $$;

-- The current version for the caller's supplier, or null when none is published.
create or replace function public.current_agreement() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
  a public.supplier_agreements;
begin
  select * into a from public.supplier_agreements order by version desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object('version', a.version, 'body', a.body, 'published_at', a.published_at,
    'accepted', exists (select 1 from public.supplier_agreement_acceptances where supplier_id = sid and version = a.version));
end $$;

create or replace function public.accept_agreement(p_version int) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
begin
  if p_version is distinct from (select max(version) from public.supplier_agreements) then
    raise exception 'AGREEMENT_OUTDATED' using errcode = '23514';
  end if;
  insert into public.supplier_agreement_acceptances (supplier_id, version, user_id) values (sid, p_version, auth.uid())
  on conflict do nothing;
end $$;

create or replace function public.admin_agreement_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  a public.supplier_agreements;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  select * into a from public.supplier_agreements order by version desc limit 1;
  return jsonb_build_object(
    'current', case when a.version is null then null else jsonb_build_object('version', a.version, 'body', a.body, 'published_at', a.published_at) end,
    'accepted', (select count(*) from public.supplier_agreement_acceptances where version = a.version),
    'suppliers', (select count(*) from public.suppliers where status = 'approved'),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'trade_name', s.trade_name) order by s.trade_name)
                         from public.suppliers s where s.status = 'approved' and a.version is not null
                           and not exists (select 1 from public.supplier_agreement_acceptances x where x.supplier_id = s.id and x.version = a.version)), '[]'));
end $$;

-- Gate publishing and confirming: the earlier bodies stay as they are, behind a check.
alter function public.publish_product(uuid) rename to publish_product_core;
create or replace function public.publish_product(p_product uuid) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
begin
  if not public.agreement_ok(r.supplier_id) then
    raise exception 'AGREEMENT_REQUIRED' using errcode = '23514';
  end if;
  return public.publish_product_core(p_product);
end $$;

alter function public.supplier_confirm_order(uuid, jsonb) rename to supplier_confirm_order_core;
create or replace function public.supplier_confirm_order(p_order uuid, p jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'supplier');
begin
  if not public.agreement_ok(o.supplier_id) then
    raise exception 'AGREEMENT_REQUIRED' using errcode = '23514';
  end if;
  perform public.supplier_confirm_order_core(p_order, p);
end $$;

-- Unhiding puts a product back live, so it is gated like publishing.
alter function public.set_product_visibility(uuid, boolean) rename to set_product_visibility_core;
create or replace function public.set_product_visibility(p_product uuid, p_hidden boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
begin
  if not p_hidden and not public.agreement_ok(r.supplier_id) then
    raise exception 'AGREEMENT_REQUIRED' using errcode = '23514';
  end if;
  perform public.set_product_visibility_core(p_product, p_hidden);
end $$;

-- 2. Commission, recorded only. Kept out of supplier_orders so no order read can show it.
create table public.partner_commission_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  pct numeric(5, 2) not null default 0 check (pct between 0 and 30),
  updated_by uuid references public.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.partner_commission_settings default values;
create table public.partner_commission_overrides (
  category_id int primary key references public.supplier_categories (id) on delete cascade,
  pct numeric(5, 2) not null check (pct between 0 and 30)
);
create table public.supplier_order_commissions (
  order_id uuid primary key references public.supplier_orders (id) on delete cascade,
  pct numeric(5, 2) not null,
  base bigint not null,
  amount bigint not null,
  created_at timestamptz not null default now()
);
create trigger partner_commission_settings_audit after insert or update or delete on public.partner_commission_settings
  for each row execute function public.audit_row();

create or replace function public.commission_record() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  st public.partner_commission_settings;
  rate numeric;
  base bigint;
begin
  select * into st from public.partner_commission_settings;
  if not coalesce(st.enabled, false) then return new; end if;
  select o.pct into rate from public.partner_commission_overrides o
    join public.supplier_products p on p.category_id = o.category_id where p.id = new.product_id;
  rate := coalesce(rate, st.pct);
  base := greatest(new.items_total - new.discount_total, 0);
  insert into public.supplier_order_commissions (order_id, pct, base, amount) values (new.id, rate, base, round(base * rate / 100));
  return new;
end $$;
create trigger supplier_orders_commission after insert on public.supplier_orders
  for each row execute function public.commission_record();

-- When the supplier's confirmation changes the items, the recorded base and amount follow at the recorded rate.
create or replace function public.commission_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.supplier_order_commissions c set base = greatest(new.items_total - new.discount_total, 0),
    amount = round(greatest(new.items_total - new.discount_total, 0) * c.pct / 100)
  where c.order_id = new.id;
  return new;
end $$;
create trigger supplier_orders_commission_follow after update of items_total, discount_total on public.supplier_orders
  for each row when (old.items_total is distinct from new.items_total or old.discount_total is distinct from new.discount_total)
  execute function public.commission_follow();

create or replace function public.admin_save_commission(p_enabled boolean, p_pct numeric, p_overrides jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if p_pct is null or p_pct not between 0 and 30 or jsonb_typeof(coalesce(p_overrides, '[]')) <> 'array'
     or exists (select 1 from jsonb_array_elements(coalesce(p_overrides, '[]')) r
                where (r ->> 'pct') is null or (r ->> 'pct')::numeric not between 0 and 30
                   or not exists (select 1 from public.supplier_categories c where c.id = (r ->> 'category_id')::int))
     or (select count(distinct r ->> 'category_id') from jsonb_array_elements(coalesce(p_overrides, '[]')) r)
        <> jsonb_array_length(coalesce(p_overrides, '[]')) then
    raise exception 'COMMISSION_INVALID' using errcode = '23514';
  end if;
  update public.partner_commission_settings set enabled = coalesce(p_enabled, false), pct = p_pct, updated_by = auth.uid(), updated_at = now();
  -- Rates of switched-off categories are not on the form, so they are kept.
  delete from public.partner_commission_overrides o using public.supplier_categories c where c.id = o.category_id and c.active;
  insert into public.partner_commission_overrides (category_id, pct)
  select (r ->> 'category_id')::int, (r ->> 'pct')::numeric from jsonb_array_elements(coalesce(p_overrides, '[]')) r
  on conflict (category_id) do update set pct = excluded.pct;
end $$;

create or replace function public.admin_commission_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  return (select jsonb_build_object('enabled', s.enabled, 'pct', s.pct, 'updated_at', s.updated_at,
    'overrides', coalesce((select jsonb_agg(jsonb_build_object('category_id', o.category_id, 'pct', o.pct) order by o.category_id)
                           from public.partner_commission_overrides o), '[]'),
    'recorded_30d', (select coalesce(sum(c.amount), 0) from public.supplier_order_commissions c join public.supplier_orders o on o.id = c.order_id
                     where c.created_at > now() - interval '30 days' and o.status not in ('cancelled', 'returned')),
    'orders_30d', (select count(*) from public.supplier_order_commissions c join public.supplier_orders o on o.id = c.order_id
                   where c.created_at > now() - interval '30 days' and o.status not in ('cancelled', 'returned')))
  from public.partner_commission_settings s);
end $$;

-- 3. Cities. Inactive ones drop out of every product's coverage, so the catalogue, checkout, inquiries and
-- negotiations refuse them (CITY_NOT_SERVED); orders keep their stored city.
create or replace function public.product_cities(p_product uuid)
returns table (city_id int, delivery_available boolean, delivery_fee bigint, installation_available boolean, installation_fee bigint,
               lead_days_min int, lead_days_max int)
language sql stable security definer set search_path = public as $$
  select a.city_id, a.delivery_available, coalesce(sr.fee, a.delivery_fee),
         p.installation_available and a.installation_available and coalesce(ir.available, true),
         coalesce(ir.fee, a.installation_fee), coalesce(sr.lead_days_min, a.lead_days_min), coalesce(sr.lead_days_max, a.lead_days_max)
  from public.supplier_products p
  join public.supplier_service_areas a on a.supplier_id = p.supplier_id and not (a.city_id = any (p.excluded_city_ids))
  join public.cities ci on ci.id = a.city_id and ci.active
  left join public.supplier_shipping_rates sr on sr.product_id = p.id and sr.city_id = a.city_id
  left join public.supplier_installation_rates ir on ir.product_id = p.id and ir.city_id = a.city_id
  where p.id = p_product
$$;

-- A binding quote checks out only while its city is still served.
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
  if not exists (select 1 from public.cities where id = qt.city_id and active) then
    raise exception 'CITY_NOT_SERVED' using errcode = '23514';
  end if;
  return qt;
end $$;

create or replace function public.admin_save_city(p_id int, p_name_ar text, p_name_en text, p_region text, p_active boolean) returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  ar text := btrim(coalesce(p_name_ar, ''));
  en text := btrim(coalesce(p_name_en, ''));
  rid int;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if char_length(ar) not between 2 and 60 or char_length(en) not between 2 and 60 or char_length(coalesce(p_region, '')) > 60 then
    raise exception 'CITY_NAME_INVALID' using errcode = '23514';
  end if;
  if exists (select 1 from public.cities where name_ar = ar and id is distinct from p_id) then
    raise exception 'CITY_EXISTS' using errcode = '23505';
  end if;
  if p_id is null then
    insert into public.cities (name_ar, name_en, region, active) values (ar, en, nullif(btrim(p_region), ''), coalesce(p_active, true))
    returning id into rid;
  else
    update public.cities set name_ar = ar, name_en = en, region = nullif(btrim(p_region), ''), active = coalesce(p_active, true)
    where id = p_id returning id into rid;
    if rid is null then
      raise exception 'NOT_FOUND' using errcode = 'P0002';
    end if;
  end if;
  return rid;
end $$;

create or replace function public.admin_cities() returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  return query select jsonb_build_object('id', ci.id, 'name_ar', ci.name_ar, 'name_en', ci.name_en, 'region', ci.region, 'active', ci.active,
      'suppliers', (select count(*) from public.supplier_service_areas a where a.city_id = ci.id),
      'orders', (select count(*) from public.supplier_orders o where o.city_id = ci.id))
    from public.cities ci order by ci.active desc, ci.name_ar;
end $$;

-- 4. Monitoring.
create or replace function public.admin_partner_counts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'open_orders', (select count(*) from public.supplier_orders where status not in ('completed', 'cancelled', 'returned')),
    'stale_orders', (select count(*) from public.supplier_orders where status in ('awaiting_supplier', 'awaiting_payment')
                     and status_changed_at < now() - interval '48 hours'),
    'open_negotiations', (select count(*) from public.supplier_negotiations where status = 'open'),
    'open_inquiries', (select count(*) from public.supplier_inquiries where status = 'open'),
    'open_complaints', (select count(*) from public.order_complaints where status in ('open', 'in_review')),
    'open_reports', (select count(*) from public.offer_reports where status = 'open'));
end $$;

create or replace function public.admin_partner_list(p_kind text, p_status text, p_supplier uuid, p_city int, p_q text) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  t text := nullif(left(btrim(coalesce(p_q, '')), 60), '');
  st text := nullif(btrim(coalesce(p_status, '')), '');
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if p_kind = 'orders' then
    return query select jsonb_build_object('id', o.id, 'reference', o.reference, 'product_name', o.product_name, 'quantity', o.quantity,
        'total', o.total, 'status', o.status, 'payment_state', o.payment_state, 'payment_method', o.payment_method,
        'created_at', o.created_at, 'status_changed_at', o.status_changed_at, 'supplier_id', o.supplier_id,
        'supplier_name', s.trade_name, 'owner_name', u.full_name, 'city', ci.name_ar,
        'stale', o.status in ('awaiting_supplier', 'awaiting_payment') and o.status_changed_at < now() - interval '48 hours')
      from public.supplier_orders o join public.suppliers s on s.id = o.supplier_id join public.users u on u.id = o.owner_id
      join public.cities ci on ci.id = o.city_id
      where (st is null or o.status::text = st or (st = 'active' and o.status not in ('completed', 'cancelled', 'returned')))
        and (p_supplier is null or o.supplier_id = p_supplier) and (p_city is null or o.city_id = p_city)
        and (t is null or o.reference ilike '%' || t || '%' or o.product_name ilike '%' || t || '%'
             or s.trade_name ilike '%' || t || '%' or u.full_name ilike '%' || t || '%')
      order by o.created_at desc limit 200;
  elsif p_kind = 'negotiations' then
    return query select jsonb_build_object('id', n.id, 'reference', n.reference, 'product_name', p.name, 'quantity', n.quantity,
        'status', n.status, 'turn', n.turn, 'last_offer_at', n.last_offer_at, 'created_at', n.created_at, 'supplier_id', n.supplier_id,
        'supplier_name', s.trade_name, 'owner_name', u.full_name, 'city', ci.name_ar,
        'last_price', (select x.unit_price from public.negotiation_offers x where x.negotiation_id = n.id order by x.id desc limit 1))
      from public.supplier_negotiations n join public.supplier_products p on p.id = n.product_id
      join public.suppliers s on s.id = n.supplier_id join public.users u on u.id = n.owner_id join public.cities ci on ci.id = n.city_id
      where (st is null or n.status::text = st) and (p_supplier is null or n.supplier_id = p_supplier) and (p_city is null or n.city_id = p_city)
        and (t is null or n.reference ilike '%' || t || '%' or p.name ilike '%' || t || '%'
             or s.trade_name ilike '%' || t || '%' or u.full_name ilike '%' || t || '%')
      order by n.created_at desc limit 200;
  elsif p_kind = 'inquiries' then
    return query select jsonb_build_object('id', i.id, 'product_name', p.name, 'status', i.status, 'last_sender', i.last_sender,
        'last_message_at', i.last_message_at, 'created_at', i.created_at, 'supplier_id', i.supplier_id,
        'supplier_name', s.trade_name, 'owner_name', u.full_name, 'city', ci.name_ar,
        'messages', (select count(*) from public.inquiry_messages m where m.inquiry_id = i.id))
      from public.supplier_inquiries i join public.supplier_products p on p.id = i.product_id
      join public.suppliers s on s.id = i.supplier_id join public.users u on u.id = i.owner_id join public.cities ci on ci.id = i.city_id
      where (st is null or i.status = st) and (p_supplier is null or i.supplier_id = p_supplier) and (p_city is null or i.city_id = p_city)
        and (t is null or p.name ilike '%' || t || '%' or s.trade_name ilike '%' || t || '%' or u.full_name ilike '%' || t || '%')
      order by i.last_message_at desc limit 200;
  else
    raise exception 'KIND_INVALID' using errcode = '23514';
  end if;
end $$;

-- 5. Supplier performance: admins for any supplier, members for their own.
create or replace function public.supplier_performance(p_supplier uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  n int;
begin
  if p_supplier is null or not (public.is_admin() or public.is_supplier_member(p_supplier)) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select count(*) into n from public.supplier_orders where supplier_id = p_supplier;
  return jsonb_build_object(
    'orders', n,
    'completed_pct', case when n > 0 then round(100.0 * (select count(*) from public.supplier_orders
                       where supplier_id = p_supplier and status = 'completed') / n) end,
    'supplier_cancel_pct', case when n > 0 then round(100.0 * (select count(distinct e.order_id) from public.supplier_order_events e
                       join public.supplier_orders o on o.id = e.order_id
                       where o.supplier_id = p_supplier and e.actor_kind = 'supplier' and e.status = 'cancelled') / n) end,
    'median_first_reply_minutes', (select round(percentile_cont(0.5) within group (order by mins)::numeric)
      from (select extract(epoch from (min(m.created_at) filter (where m.sender_kind = 'supplier')
                                       - min(m.created_at) filter (where m.sender_kind = 'owner'))) / 60 mins
            from public.supplier_inquiries i join public.inquiry_messages m on m.inquiry_id = i.id
            where i.supplier_id = p_supplier group by i.id) x where mins >= 0),
    'rating', public.supplier_rating(p_supplier),
    'complaints_open', (select count(*) from public.order_complaints k join public.supplier_orders o on o.id = k.order_id
                        where o.supplier_id = p_supplier and k.status in ('open', 'in_review')),
    'complaints_total', (select count(*) from public.order_complaints k join public.supplier_orders o on o.id = k.order_id
                         where o.supplier_id = p_supplier),
    'reports', (select count(*) from public.offer_reports r join public.supplier_products p on p.id = r.product_id
                where p.supplier_id = p_supplier));
end $$;

-- 6. RLS and grants: these tables are read through the functions above only.
alter table public.supplier_agreements enable row level security;
alter table public.supplier_agreement_acceptances enable row level security;
alter table public.partner_commission_settings enable row level security;
alter table public.partner_commission_overrides enable row level security;
alter table public.supplier_order_commissions enable row level security;
create policy supplier_agreements_admin on public.supplier_agreements for select to authenticated using (public.is_admin());
create policy supplier_agreement_acceptances_read on public.supplier_agreement_acceptances for select to authenticated
  using (public.is_admin() or public.is_supplier_member(supplier_id));
create policy partner_commission_settings_admin on public.partner_commission_settings for select to authenticated using (public.is_admin());
create policy partner_commission_overrides_admin on public.partner_commission_overrides for select to authenticated using (public.is_admin());
create policy supplier_order_commissions_admin on public.supplier_order_commissions for select to authenticated using (public.is_admin());
revoke all on public.supplier_agreements, public.supplier_agreement_acceptances, public.partner_commission_settings,
  public.partner_commission_overrides, public.supplier_order_commissions from anon;
revoke insert, update, delete, truncate on public.supplier_agreements, public.supplier_agreement_acceptances,
  public.partner_commission_settings, public.partner_commission_overrides, public.supplier_order_commissions from authenticated;
grant select on public.supplier_agreements, public.supplier_agreement_acceptances, public.partner_commission_settings,
  public.partner_commission_overrides, public.supplier_order_commissions to authenticated;

do $$
declare f text;
begin
  foreach f in array array['public.admin_publish_agreement(text)', 'public.current_agreement()', 'public.accept_agreement(int)',
    'public.admin_agreement_state()', 'public.publish_product(uuid)', 'public.set_product_visibility(uuid, boolean)',
    'public.supplier_confirm_order(uuid, jsonb)', 'public.admin_save_commission(boolean, numeric, jsonb)',
    'public.admin_commission_state()', 'public.admin_save_city(int, text, text, text, boolean)', 'public.admin_cities()',
    'public.admin_partner_counts()', 'public.admin_partner_list(text, text, uuid, int, text)', 'public.supplier_performance(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.publish_product_core(uuid)', 'public.supplier_confirm_order_core(uuid, jsonb)',
    'public.set_product_visibility_core(uuid, boolean)', 'public.agreement_ok(uuid)', 'public.quote_for_owner(uuid, boolean)',
    'public.commission_record()', 'public.commission_follow()', 'public.product_cities(uuid)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
