-- 0002 properties: cities, properties, images, amenities, policies, availability, pricing.

create table public.cities (
  id serial primary key,
  name_ar text not null unique,
  name_en text not null,
  region text,
  lat double precision,
  lng double precision,
  active boolean not null default true
);
insert into public.cities (name_ar, name_en, region, lat, lng) values
  ('الرياض', 'Riyadh', 'الرياض', 24.7136, 46.6753),
  ('جدة', 'Jeddah', 'مكة المكرمة', 21.4858, 39.1925),
  ('مكة المكرمة', 'Makkah', 'مكة المكرمة', 21.3891, 39.8579),
  ('المدينة المنورة', 'Madinah', 'المدينة المنورة', 24.5247, 39.5692),
  ('الدمام', 'Dammam', 'الشرقية', 26.4207, 50.0888),
  ('الخبر', 'Khobar', 'الشرقية', 26.2172, 50.1971),
  ('الطائف', 'Taif', 'مكة المكرمة', 21.2703, 40.4158),
  ('أبها', 'Abha', 'عسير', 18.2164, 42.5053),
  ('بريدة', 'Buraydah', 'القصيم', 26.3592, 43.9818),
  ('الأحساء', 'Al-Ahsa', 'الشرقية', 25.3832, 49.5860);

create type public.property_type as enum ('chalet', 'rest_house', 'villa');
create type public.booking_mode as enum ('instant', 'request');
create type public.booking_unit as enum ('night', 'period');
create type public.property_status as enum ('draft', 'pending_review', 'active', 'suspended');

create table public.cancellation_policies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references public.users (id) on delete cascade, -- null = platform policy
  name text not null,
  description text,
  rules jsonb not null default '[]'::jsonb, -- [{"days_before": 7, "refund_pct": 100}, ...]
  created_at timestamptz not null default now()
);
create index cancellation_policies_owner_idx on public.cancellation_policies (owner_id);
insert into public.cancellation_policies (name, description, rules) values
  ('مرنة', 'استرداد كامل قبل 7 أيام، 50٪ قبل 3 أيام، لا استرداد بعدها',
   '[{"days_before": 7, "refund_pct": 100}, {"days_before": 3, "refund_pct": 50}, {"days_before": 0, "refund_pct": 0}]');

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users (id) on delete cascade,
  slug citext not null unique
    check (length(slug) between 3 and 60 and slug::text ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  type public.property_type not null default 'chalet',
  city_id int not null references public.cities (id),
  address text,
  lat double precision,
  lng double precision,
  description text,
  rooms_count int check (rooms_count >= 0),
  facilities_count int check (facilities_count >= 0),
  max_guests int check (max_guests > 0),
  check_in_time time default '16:00',
  check_out_time time default '12:00',
  booking_mode public.booking_mode not null default 'request',
  booking_unit public.booking_unit not null default 'night',
  min_nights int not null default 1 check (min_nights >= 1),
  working_days int[] not null default '{0,1,2,3,4,5,6}',
  cancellation_policy_id uuid references public.cancellation_policies (id),
  onboarding_step text,
  onboarding_progress int not null default 0 check (onboarding_progress between 0 and 100),
  status public.property_status not null default 'draft',
  license_number text,
  license_approved_at timestamptz,
  bookings_enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index properties_owner_idx on public.properties (owner_id);
create index properties_city_idx on public.properties (city_id);
create index properties_status_idx on public.properties (status);
create trigger properties_touch before update on public.properties
  for each row execute function public.touch_updated_at();

create or replace function public.owns_property(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.properties where id = p and owner_id = auth.uid())
$$;

create or replace function public.property_is_public(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.properties where id = p and status = 'active')
$$;

-- Fields only Jolt admins may change: licensing, booking enablement, activation/suspension.
create or replace function public.guard_property_admin_fields() returns trigger language plpgsql as $$
begin
  if public.is_admin() or current_user in ('postgres', 'service_role') then
    return new;
  end if;
  if new.bookings_enabled is distinct from old.bookings_enabled
     or new.license_approved_at is distinct from old.license_approved_at
     or new.owner_id is distinct from old.owner_id
     or (new.status is distinct from old.status and (new.status in ('active', 'suspended') or old.status = 'suspended')) then
    raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger properties_guard before update on public.properties
  for each row execute function public.guard_property_admin_fields();

create or replace function public.guard_property_insert() returns trigger language plpgsql as $$
begin
  if public.is_admin() or current_user in ('postgres', 'service_role') then
    return new;
  end if;
  if new.bookings_enabled or new.license_approved_at is not null or new.status not in ('draft', 'pending_review') then
    raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger properties_guard_insert before insert on public.properties
  for each row execute function public.guard_property_insert();

create table public.property_images (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  path text not null,
  caption text,
  sort_order int not null default 0,
  is_cover boolean not null default false,
  created_at timestamptz not null default now()
);
create index property_images_property_idx on public.property_images (property_id, sort_order);
create unique index property_images_one_cover on public.property_images (property_id) where is_cover;

create table public.amenities (
  id serial primary key,
  key text not null unique,
  name_ar text not null,
  icon text
);
insert into public.amenities (key, name_ar, icon) values
  ('pool', 'مسبح', 'waves'),
  ('kids_pool', 'مسبح أطفال', 'baby'),
  ('outdoor_seating', 'جلسة خارجية', 'armchair'),
  ('bbq', 'شواية', 'flame'),
  ('playground', 'ملعب', 'goal'),
  ('kids_games', 'ألعاب أطفال', 'puzzle'),
  ('wifi', 'واي فاي', 'wifi'),
  ('kitchen', 'مطبخ مجهز', 'chef-hat'),
  ('ac', 'تكييف', 'air-vent'),
  ('parking', 'مواقف', 'car'),
  ('driver_room', 'غرفة سائق', 'bed-single'),
  ('speakers', 'سماعات', 'speaker'),
  ('screen', 'شاشة عرض', 'tv'),
  ('night_lighting', 'إضاءة ليلية', 'lamp'),
  ('lawn', 'مسطحات خضراء', 'trees');

create table public.property_amenities (
  property_id uuid not null references public.properties (id) on delete cascade,
  amenity_id int not null references public.amenities (id),
  primary key (property_id, amenity_id)
);
create index property_amenities_amenity_idx on public.property_amenities (amenity_id);

create table public.availability (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  date date not null,
  status text not null default 'closed' check (status in ('closed')),
  reason text,
  created_at timestamptz not null default now(),
  unique (property_id, date)
);

create table public.pricing_rules (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  kind text not null check (kind in ('base', 'weekday', 'season', 'date')),
  weekdays int[],
  date_from date,
  date_to date,
  price bigint not null check (price >= 0),
  min_nights int check (min_nights >= 1),
  priority int not null default 0,
  created_at timestamptz not null default now(),
  check (date_to is null or date_from is null or date_to >= date_from)
);
create index pricing_rules_property_idx on public.pricing_rules (property_id);

create table public.property_periods (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  start_time time not null,
  end_time time not null,
  price bigint not null check (price >= 0),
  sort_order int not null default 0
);
create index property_periods_property_idx on public.property_periods (property_id);

-- RLS
alter table public.cities enable row level security;
alter table public.cancellation_policies enable row level security;
alter table public.properties enable row level security;
alter table public.property_images enable row level security;
alter table public.amenities enable row level security;
alter table public.property_amenities enable row level security;
alter table public.availability enable row level security;
alter table public.pricing_rules enable row level security;
alter table public.property_periods enable row level security;

grant select, insert, update, delete on
  public.cities, public.cancellation_policies, public.properties, public.property_images, public.amenities,
  public.property_amenities, public.availability, public.pricing_rules, public.property_periods
  to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- Reference data: readable by all, writable by admin.
create policy cities_read on public.cities for select to anon, authenticated using (true);
create policy cities_admin on public.cities for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy amenities_read on public.amenities for select to anon, authenticated using (true);
create policy amenities_admin on public.amenities for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy policies_read on public.cancellation_policies for select to anon, authenticated
  using (owner_id is null or owner_id = auth.uid() or public.is_admin());
create policy policies_owner_write on public.cancellation_policies for all to authenticated
  using (owner_id = auth.uid() or public.is_admin()) with check (owner_id = auth.uid() or public.is_admin());

-- Properties
create policy properties_public_read on public.properties for select to anon, authenticated using (status = 'active');
create policy properties_owner_read on public.properties for select to authenticated using (owner_id = auth.uid() or public.is_admin());
create policy properties_owner_insert on public.properties for insert to authenticated
  with check ((owner_id = auth.uid() and public.has_role('owner')) or public.is_admin());
create policy properties_owner_update on public.properties for update to authenticated
  using (owner_id = auth.uid() or public.is_admin()) with check (owner_id = auth.uid() or public.is_admin());
create policy properties_owner_delete on public.properties for delete to authenticated using (owner_id = auth.uid() or public.is_admin());

-- Child tables: owner manages via owns_property; public reads only for active properties.
create policy images_public_read on public.property_images for select to anon, authenticated using (public.property_is_public(property_id));
create policy images_owner on public.property_images for all to authenticated
  using (public.owns_property(property_id) or public.is_admin()) with check (public.owns_property(property_id) or public.is_admin());

create policy pam_public_read on public.property_amenities for select to anon, authenticated using (public.property_is_public(property_id));
create policy pam_owner on public.property_amenities for all to authenticated
  using (public.owns_property(property_id) or public.is_admin()) with check (public.owns_property(property_id) or public.is_admin());

create policy pricing_public_read on public.pricing_rules for select to anon, authenticated using (public.property_is_public(property_id));
create policy pricing_owner on public.pricing_rules for all to authenticated
  using (public.owns_property(property_id) or public.is_admin()) with check (public.owns_property(property_id) or public.is_admin());

create policy periods_public_read on public.property_periods for select to anon, authenticated using (public.property_is_public(property_id));
create policy periods_owner on public.property_periods for all to authenticated
  using (public.owns_property(property_id) or public.is_admin()) with check (public.owns_property(property_id) or public.is_admin());

-- Availability (closed days) is private; the public booking page reads it through a server function (Phase 6).
create policy availability_owner on public.availability for all to authenticated
  using (public.owns_property(property_id) or public.is_admin()) with check (public.owns_property(property_id) or public.is_admin());
