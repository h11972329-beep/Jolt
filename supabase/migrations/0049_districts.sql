-- 0049 provider districts: Jolt admin keeps a district list per city, a chalet may name its district, and a service
-- provider may price delivery and arrival time per district. Without a district price the city's values apply.

create table public.districts (
  id serial primary key,
  city_id int not null references public.cities (id),
  name_ar text not null check (char_length(name_ar) between 2 and 60),
  active boolean not null default true,
  unique (city_id, name_ar)
);
create trigger districts_audit after insert or update or delete on public.districts
  for each row execute function public.audit_row();

alter table public.properties add column district_id int references public.districts (id);
create index properties_district_idx on public.properties (district_id) where district_id is not null;

-- A chalet's district is an active district of its own city. Checked when it is chosen or the city moves, so a
-- district switched off later stays on the chalets that already named it.
create or replace function public.property_district_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.district_id is not null and (tg_op = 'INSERT' or new.district_id is distinct from old.district_id or new.city_id is distinct from old.city_id)
     and not exists (select 1 from public.districts d where d.id = new.district_id and d.city_id = new.city_id and d.active) then
    raise exception 'DISTRICT_INVALID' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger properties_district_check before insert or update of district_id, city_id on public.properties
  for each row execute function public.property_district_check();

create table public.provider_district_rates (
  provider_id uuid not null references public.service_providers (id) on delete cascade,
  district_id int not null references public.districts (id) on delete cascade,
  delivery_fee bigint not null check (delivery_fee between 0 and 100000),
  travel_minutes int not null check (travel_minutes between 1 and 600),
  primary key (provider_id, district_id)
);

-- A district price needs the provider to cover the district's city.
create or replace function public.district_rate_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.districts d join public.provider_coverage pc on pc.city_id = d.city_id and pc.provider_id = new.provider_id
                 where d.id = new.district_id) then
    raise exception 'DISTRICT_INVALID' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger provider_district_rates_check before insert or update on public.provider_district_rates
  for each row execute function public.district_rate_check();

-- Leaving a city leaves its district prices too.
create or replace function public.coverage_drop_districts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.provider_district_rates r using public.districts d
  where r.provider_id = old.provider_id and d.id = r.district_id and d.city_id = old.city_id;
  return old;
end $$;
create trigger provider_coverage_drop_districts after delete on public.provider_coverage
  for each row execute function public.coverage_drop_districts();

create or replace function public.admin_save_district(p_id int, p_city int, p_name text, p_active boolean) returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  nm text := btrim(coalesce(p_name, ''));
  rid int;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if char_length(nm) not between 2 and 60 or not exists (select 1 from public.cities where id = p_city) then
    raise exception 'DISTRICT_NAME_INVALID' using errcode = '23514';
  end if;
  if exists (select 1 from public.districts where city_id = p_city and name_ar = nm and id is distinct from p_id) then
    raise exception 'DISTRICT_EXISTS' using errcode = '23505';
  end if;
  if p_id is null then
    insert into public.districts (city_id, name_ar, active) values (p_city, nm, coalesce(p_active, true)) returning id into rid;
  else
    update public.districts set name_ar = nm, active = coalesce(p_active, true) where id = p_id and city_id = p_city returning id into rid;
    if rid is null then
      raise exception 'NOT_FOUND' using errcode = 'P0002';
    end if;
  end if;
  return rid;
end $$;

-- Owners and guests see the district's fee and time where the chalet's active district has one.
create or replace function public.services_for_property(p_property uuid)
returns table (service_id uuid, category_id integer, name text, description text, price bigint, rental_duration_minutes integer,
               delivery_fee bigint, travel_minutes integer, images text[], accepts_cash boolean, accepts_online boolean, enabled boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.category_id, s.name, s.description, s.price, s.rental_duration_minutes,
         coalesce(dr.delivery_fee, pc.delivery_fee), coalesce(dr.travel_minutes, pc.travel_minutes),
         coalesce((select array_agg(i.path order by i.sort_order, i.id) from public.service_images i where i.service_id = s.id), '{}'),
         sp.accepts_cash, sp.accepts_online, coalesce(ps.enabled, false)
  from public.properties p
  join public.provider_coverage pc on pc.city_id = p.city_id
  join public.service_providers sp on sp.id = pc.provider_id and sp.status = 'approved'
  join public.services s on s.provider_id = sp.id and s.status = 'active' and s.active
  join public.service_categories cat on cat.id = s.category_id
  left join public.property_services ps on ps.property_id = p.id and ps.service_id = s.id
  left join lateral (select r.delivery_fee, r.travel_minutes from public.provider_district_rates r
                     join public.districts d on d.id = r.district_id and d.active
                     where r.provider_id = sp.id and r.district_id = p.district_id) dr on true
  where p.id = p_property and (p.owner_id = auth.uid() or public.is_admin())
  order by cat.sort_order, s.name
$$;

create or replace function public.guest_services(p_property uuid)
returns table (service_id uuid, category_id integer, category_name text, name text, description text, price bigint,
               rental_duration_minutes integer, delivery_fee bigint, travel_minutes integer, images text[], accepts_cash boolean, accepts_online boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.category_id, cat.name_ar, s.name, s.description, s.price, s.rental_duration_minutes,
         coalesce(dr.delivery_fee, pc.delivery_fee), coalesce(dr.travel_minutes, pc.travel_minutes),
         coalesce((select array_agg(i.path order by i.sort_order, i.id) from public.service_images i where i.service_id = s.id), '{}'),
         sp.accepts_cash, sp.accepts_online
  from public.properties p
  join public.property_services ps on ps.property_id = p.id and ps.enabled
  join public.services s on s.id = ps.service_id and s.status = 'active' and s.active
  join public.service_providers sp on sp.id = s.provider_id and sp.status = 'approved'
  join public.provider_coverage pc on pc.provider_id = sp.id and pc.city_id = p.city_id
  join public.service_categories cat on cat.id = s.category_id
  left join lateral (select r.delivery_fee, r.travel_minutes from public.provider_district_rates r
                     join public.districts d on d.id = r.district_id and d.active
                     where r.provider_id = sp.id and r.district_id = p.district_id) dr on true
  where p.id = p_property and public.services_open_at(p.id)
    and coalesce((public.commission_rule_for(s.id)).needs_review, true) = false
  order by cat.sort_order, s.name
$$;

create or replace function public.order_context(p_property uuid, p_service uuid, p_at timestamptz, p_method text, p_phone text,
                                                p_notes text, p_online_ok boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g record;
  r public.commission_rules;
begin
  if not public.services_open_at(p_property) then
    raise exception 'SERVICES_CLOSED' using errcode = '23514';
  end if;
  select s.price, coalesce(dr.delivery_fee, pc.delivery_fee) delivery_fee, coalesce(dr.travel_minutes, pc.travel_minutes) travel_minutes,
         sp.accepts_cash, sp.accepts_online, s.provider_id into g
  from public.properties p
  join public.property_services ps on ps.property_id = p.id and ps.service_id = p_service and ps.enabled
  join public.services s on s.id = ps.service_id and s.status = 'active' and s.active
  join public.service_providers sp on sp.id = s.provider_id and sp.status = 'approved'
  join public.provider_coverage pc on pc.provider_id = sp.id and pc.city_id = p.city_id
  left join lateral (select x.delivery_fee, x.travel_minutes from public.provider_district_rates x
                     join public.districts d on d.id = x.district_id and d.active
                     where x.provider_id = sp.id and x.district_id = p.district_id) dr on true
  where p.id = p_property;
  if not found then
    raise exception 'SERVICE_UNAVAILABLE' using errcode = '23514';
  end if;
  r := public.commission_rule_for(p_service);
  if r.id is null or r.needs_review then
    raise exception 'NO_COMMISSION_RULE' using errcode = '23514';
  end if;
  if p_method = 'online' then
    if not (coalesce(p_online_ok, false) and public.flag('online_payments') and g.accepts_online) then
      raise exception 'ONLINE_UNAVAILABLE' using errcode = '23514';
    end if;
  elsif p_method is distinct from 'cash' then
    raise exception 'METHOD_INVALID' using errcode = '22023';
  elsif not g.accepts_cash then
    raise exception 'CASH_NOT_ACCEPTED' using errcode = '23514';
  end if;
  if p_at is null or p_at < now() - interval '5 minutes' or p_at > now() + interval '14 days' then
    raise exception 'TIME_INVALID' using errcode = '22023';
  end if;
  if not public.service_available_at(p_service, p_at) then
    raise exception 'NOT_AVAILABLE_AT_TIME' using errcode = '23514';
  end if;
  if (select count(*) from public.service_orders where guest_phone = p_phone and status in ('pending_payment', 'awaiting_provider')) >= 3 then
    raise exception 'TOO_MANY_ORDERS' using errcode = '23514';
  end if;
  if char_length(coalesce(p_notes, '')) > 300 then
    raise exception 'NOTES_TOO_LONG' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'provider_id', g.provider_id, 'method', p_method,
    'price', g.price, 'delivery_fee', g.delivery_fee, 'travel_minutes', g.travel_minutes,
    'snapshot', jsonb_build_object('rule_id', r.id, 'scope', r.scope, 'scope_id', r.scope_id, 'provider_pct', r.provider_pct,
                                   'owner_pct', r.owner_pct, 'platform_pct', r.platform_pct, 'fee_bearer', r.fee_bearer));
end $$;

-- RLS and grants. Districts are public reference data, written through admin_save_district only.
alter table public.districts enable row level security;
alter table public.provider_district_rates enable row level security;
create policy districts_read on public.districts for select to anon, authenticated using (true);
create policy district_rates_self on public.provider_district_rates for all to authenticated
  using (public.is_provider_user(provider_id) or public.is_admin())
  with check (public.is_provider_user(provider_id));
revoke all on public.districts, public.provider_district_rates from anon;
revoke insert, update, delete, truncate on public.districts from authenticated;
grant select on public.districts to anon, authenticated;
grant select, insert, update, delete on public.provider_district_rates to authenticated;

revoke execute on function public.admin_save_district(int, int, text, boolean) from public, anon;
grant execute on function public.admin_save_district(int, int, text, boolean) to authenticated;
revoke execute on function public.property_district_check() from public, anon, authenticated;
revoke execute on function public.district_rate_check() from public, anon, authenticated;
revoke execute on function public.coverage_drop_districts() from public, anon, authenticated;

create or replace function public.admin_districts(p_city int) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  return query select jsonb_build_object('id', d.id, 'city_id', d.city_id, 'name_ar', d.name_ar, 'active', d.active,
      'chalets', (select count(*) from public.properties p where p.district_id = d.id),
      'providers', (select count(*) from public.provider_district_rates r where r.district_id = d.id))
    from public.districts d where d.city_id = p_city order by d.active desc, d.name_ar;
end $$;
revoke execute on function public.admin_districts(int) from public, anon;
grant execute on function public.admin_districts(int) to authenticated;
