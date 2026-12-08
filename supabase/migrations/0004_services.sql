-- 0004 services: providers, coverage, catalog, property selection, orders, messages.
-- Provider identity (name, phone, location) is visible only to the provider and Jolt admins.

create type public.provider_status as enum ('pending', 'approved', 'suspended');
create type public.service_status as enum ('pending_review', 'active', 'inactive');
create type public.order_status as enum (
  'pending_payment', 'awaiting_provider', 'accepted', 'rejected', 'expired',
  'on_the_way', 'arrived', 'completed', 'cancelled', 'refunded'
);
create type public.payment_method as enum ('online', 'cash');

create table public.service_providers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users (id) on delete cascade,
  business_name text not null,
  cr_number text,
  contact_phone text not null,
  base_city_id int references public.cities (id),
  lat double precision,
  lng double precision,
  accepts_cash boolean not null default true,
  accepts_online boolean not null default true,
  status public.provider_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger service_providers_touch before update on public.service_providers
  for each row execute function public.touch_updated_at();

create or replace function public.is_provider_user(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.service_providers where id = p and user_id = auth.uid())
$$;

create or replace function public.my_provider_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.service_providers where user_id = auth.uid()
$$;

create table public.provider_coverage (
  provider_id uuid not null references public.service_providers (id) on delete cascade,
  city_id int not null references public.cities (id),
  delivery_fee bigint not null default 0 check (delivery_fee >= 0),
  travel_minutes int not null check (travel_minutes > 0),
  primary key (provider_id, city_id)
);
create index provider_coverage_city_idx on public.provider_coverage (city_id);

create table public.service_categories (
  id serial primary key,
  key text not null unique,
  name_ar text not null,
  icon text,
  sort_order int not null default 0
);
insert into public.service_categories (key, name_ar, icon, sort_order) values
  ('entertainment', 'ترفيه', 'party-popper', 1),
  ('events', 'تجهيز المناسبات والحفلات', 'sparkles', 2),
  ('beverage_carts', 'عربات المشروبات', 'coffee', 3),
  ('sweets_machines', 'آلات الحلويات والضيافة', 'ice-cream-cone', 4);

create table public.services (
  id uuid primary key default gen_random_uuid(),
  provider_id uuid not null references public.service_providers (id) on delete cascade,
  category_id int not null references public.service_categories (id),
  name text not null,
  description text,
  price bigint not null check (price >= 0),
  rental_duration_minutes int check (rental_duration_minutes > 0),
  delivery_terms text,
  setup_terms text,
  active boolean not null default true,
  status public.service_status not null default 'pending_review',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index services_provider_idx on public.services (provider_id);
create index services_category_idx on public.services (category_id) where status = 'active';
create trigger services_touch before update on public.services
  for each row execute function public.touch_updated_at();

create table public.service_images (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services (id) on delete cascade,
  path text not null,
  sort_order int not null default 0
);
create index service_images_service_idx on public.service_images (service_id, sort_order);

create table public.service_availability (
  id uuid primary key default gen_random_uuid(),
  service_id uuid not null references public.services (id) on delete cascade,
  weekdays int[] not null default '{0,1,2,3,4,5,6}',
  start_time time not null default '08:00',
  end_time time not null default '23:59',
  exception_date date,
  available boolean not null default true
);
create index service_availability_service_idx on public.service_availability (service_id);

create table public.property_services (
  property_id uuid not null references public.properties (id) on delete cascade,
  service_id uuid not null references public.services (id) on delete cascade,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (property_id, service_id)
);
create index property_services_service_idx on public.property_services (service_id);

create table public.service_orders (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default public.gen_reference('SRV'),
  booking_id uuid references public.bookings (id) on delete set null, -- null: ordered via in-chalet QR without a platform booking
  property_id uuid not null references public.properties (id) on delete restrict,
  service_id uuid not null references public.services (id) on delete restrict,
  provider_id uuid not null references public.service_providers (id) on delete restrict,
  guest_name text not null,
  guest_phone text not null,
  scheduled_at timestamptz not null,
  price bigint not null check (price >= 0),
  delivery_fee bigint not null default 0 check (delivery_fee >= 0),
  total bigint not null check (total >= 0),
  payment_method public.payment_method not null,
  status public.order_status not null default 'pending_payment',
  respond_by timestamptz,
  eta_minutes int,
  accepted_at timestamptz,
  on_the_way_at timestamptz,
  arrived_at timestamptz,
  completed_at timestamptz,
  commission_snapshot jsonb,
  tracking_token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index service_orders_provider_idx on public.service_orders (provider_id, status);
create index service_orders_property_idx on public.service_orders (property_id);
create index service_orders_booking_idx on public.service_orders (booking_id);
create index service_orders_respond_idx on public.service_orders (respond_by) where status = 'awaiting_provider';
create trigger service_orders_touch before update on public.service_orders
  for each row execute function public.touch_updated_at();

-- Providers may only move their order through its lifecycle; lifecycle timestamps are server-set.
-- awaiting_provider → accepted | rejected; accepted → on_the_way → arrived → completed.
create or replace function public.guard_order_provider_fields() returns trigger language plpgsql as $$
declare
  allowed constant text[] := array['status', 'eta_minutes', 'accepted_at', 'on_the_way_at', 'arrived_at', 'completed_at', 'updated_at'];
begin
  if public.is_trusted_caller() then
    return new;
  end if;
  if (to_jsonb(new) - allowed) is distinct from (to_jsonb(old) - allowed) then
    raise exception 'PROVIDER_FORBIDDEN_FIELD' using errcode = '42501';
  end if;
  new.accepted_at := old.accepted_at;
  new.on_the_way_at := old.on_the_way_at;
  new.arrived_at := old.arrived_at;
  new.completed_at := old.completed_at;
  if new.status is distinct from old.status then
    if not ((old.status = 'awaiting_provider' and new.status in ('accepted', 'rejected'))
         or (old.status = 'accepted' and new.status = 'on_the_way')
         or (old.status = 'on_the_way' and new.status = 'arrived')
         or (old.status = 'arrived' and new.status = 'completed')) then
      raise exception 'INVALID_TRANSITION: % -> %', old.status, new.status using errcode = '42501';
    end if;
    case new.status
      when 'accepted' then new.accepted_at := now();
      when 'on_the_way' then new.on_the_way_at := now();
      when 'arrived' then new.arrived_at := now();
      when 'completed' then new.completed_at := now();
      else null;
    end case;
  end if;
  return new;
end $$;
create trigger service_orders_guard before update on public.service_orders
  for each row execute function public.guard_order_provider_fields();

create or replace function public.guard_provider_admin_fields() returns trigger language plpgsql as $$
begin
  if public.is_trusted_caller() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' then raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501'; end if;
  elsif new.status is distinct from old.status or new.user_id is distinct from old.user_id then
    raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger service_providers_guard before insert or update on public.service_providers
  for each row execute function public.guard_provider_admin_fields();

-- Providers can deactivate their own services, but only admins publish them.
create or replace function public.guard_service_admin_fields() returns trigger language plpgsql as $$
begin
  if public.is_trusted_caller() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending_review' then raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501'; end if;
  elsif new.status is distinct from old.status and new.status = 'active'
     or new.provider_id is distinct from old.provider_id then
    raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger services_guard before insert or update on public.services
  for each row execute function public.guard_service_admin_fields();

create table public.order_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.service_orders (id) on delete cascade,
  sender text not null check (sender in ('guest', 'provider', 'admin')),
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index order_messages_order_idx on public.order_messages (order_id, created_at);

-- RLS
alter table public.service_providers enable row level security;
alter table public.provider_coverage enable row level security;
alter table public.service_categories enable row level security;
alter table public.services enable row level security;
alter table public.service_images enable row level security;
alter table public.service_availability enable row level security;
alter table public.property_services enable row level security;
alter table public.service_orders enable row level security;
alter table public.order_messages enable row level security;

grant select, insert, update, delete on
  public.service_providers, public.provider_coverage, public.service_categories, public.services, public.service_images,
  public.service_availability, public.property_services, public.service_orders, public.order_messages
  to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

create policy providers_self on public.service_providers for all to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check ((user_id = auth.uid() and public.has_role('provider')) or public.is_admin());

create policy coverage_self on public.provider_coverage for all to authenticated
  using (public.is_provider_user(provider_id) or public.is_admin())
  with check (public.is_provider_user(provider_id) or public.is_admin());

create policy categories_read on public.service_categories for select to anon, authenticated using (true);
create policy categories_admin on public.service_categories for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy services_self on public.services for all to authenticated
  using (public.is_provider_user(provider_id) or public.is_admin())
  with check (public.is_provider_user(provider_id) or public.is_admin());

create policy service_images_self on public.service_images for all to authenticated
  using (public.is_admin() or exists (select 1 from public.services s where s.id = service_id and public.is_provider_user(s.provider_id)))
  with check (public.is_admin() or exists (select 1 from public.services s where s.id = service_id and public.is_provider_user(s.provider_id)));

create policy service_availability_self on public.service_availability for all to authenticated
  using (public.is_admin() or exists (select 1 from public.services s where s.id = service_id and public.is_provider_user(s.provider_id)))
  with check (public.is_admin() or exists (select 1 from public.services s where s.id = service_id and public.is_provider_user(s.provider_id)));

create policy property_services_owner on public.property_services for all to authenticated
  using (public.owns_property(property_id) or public.is_admin())
  with check (public.owns_property(property_id) or public.is_admin());
create policy property_services_public_read on public.property_services for select to anon, authenticated
  using (enabled and public.property_is_public(property_id));

-- Orders: providers see their own; owners use owner_service_orders (no provider identity); writes via server.
create policy orders_provider_read on public.service_orders for select to authenticated
  using (public.is_provider_user(provider_id) or public.is_admin());
create policy orders_provider_update on public.service_orders for update to authenticated
  using (public.is_provider_user(provider_id) or public.is_admin())
  with check (public.is_provider_user(provider_id) or public.is_admin());
create policy orders_admin_write on public.service_orders for insert to authenticated with check (public.is_admin());
create policy orders_admin_delete on public.service_orders for delete to authenticated using (public.is_admin());

create policy messages_provider on public.order_messages for select to authenticated
  using (public.is_admin() or exists (select 1 from public.service_orders o where o.id = order_id and public.is_provider_user(o.provider_id)));
create policy messages_provider_insert on public.order_messages for insert to authenticated
  with check (
    (sender = 'provider' and exists (select 1 from public.service_orders o where o.id = order_id and public.is_provider_user(o.provider_id)))
    or (sender = 'admin' and public.is_admin())
  );

-- Public catalog: no provider identity or location. Runs as the view owner, so it filters explicitly.
create view public.public_services as
select
  s.id,
  s.category_id,
  s.name,
  s.description,
  s.price,
  s.rental_duration_minutes,
  s.delivery_terms,
  s.setup_terms,
  coalesce((select array_agg(i.path order by i.sort_order) from public.service_images i where i.service_id = s.id), '{}') as images,
  coalesce((select jsonb_agg(jsonb_build_object('city_id', pc.city_id, 'delivery_fee', pc.delivery_fee, 'travel_minutes', pc.travel_minutes))
            from public.provider_coverage pc where pc.provider_id = s.provider_id), '[]'::jsonb) as coverage,
  sp.accepts_cash,
  sp.accepts_online
from public.services s
join public.service_providers sp on sp.id = s.provider_id
where s.status = 'active' and s.active and sp.status = 'approved';

revoke all on public.public_services from anon, authenticated;
grant select on public.public_services to anon, authenticated, service_role;

-- Owner view of orders on their properties: no provider identity.
create view public.owner_service_orders as
select
  o.id, o.reference, o.booking_id, o.property_id, o.service_id, s.name as service_name, o.guest_name, o.guest_phone,
  o.scheduled_at, o.price, o.delivery_fee, o.total, o.payment_method, o.status, o.eta_minutes,
  o.accepted_at, o.completed_at, o.commission_snapshot, o.created_at
from public.service_orders o
join public.services s on s.id = o.service_id
where public.owns_property(o.property_id) or public.is_admin();

revoke all on public.owner_service_orders from anon, authenticated;
grant select on public.owner_service_orders to authenticated, service_role;
