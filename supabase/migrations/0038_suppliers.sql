-- 0038 suppliers (Jolt Partner Pricing, phase 1): the supplier store, its members, the cities it serves, product
-- categories, and the review lifecycle draft → pending_review → approved | returned, approved ↔ suspended.
-- A separate module: nothing here reads or changes bookings, guest services or payments.

-- 1. Tables.
create type public.supplier_status as enum ('draft', 'pending_review', 'approved', 'returned', 'suspended');

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  trade_name text not null check (char_length(btrim(trade_name)) between 2 and 80),
  legal_name text not null check (char_length(btrim(legal_name)) between 2 and 120),
  cr_number text not null check (cr_number ~ '^[0-9]{10}$'),
  vat_number text check (vat_number ~ '^3[0-9]{13}3$'),
  contact_phone text not null check (contact_phone ~ '^05[0-9]{8}$'),
  email extensions.citext not null check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and char_length(email) <= 254),
  main_city_id int not null references public.cities (id),
  about text not null check (char_length(btrim(about)) between 20 and 1000),
  logo_path text check (char_length(logo_path) <= 300),
  default_warranty text check (char_length(btrim(default_warranty)) between 2 and 500),
  default_sale_terms text check (char_length(btrim(default_sale_terms)) between 10 and 3000),
  default_return_policy text check (char_length(btrim(default_return_policy)) between 10 and 3000),
  status public.supplier_status not null default 'draft',
  review_note text check (char_length(review_note) <= 500),
  submitted_at timestamptz,
  approved_at timestamptz,
  agreement_accepted_at timestamptz,
  agreement_version text check (char_length(agreement_version) <= 20),
  commission_pct numeric(5, 2) check (commission_pct between 0 and 100), -- future use; nothing charges suppliers
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index suppliers_status_idx on public.suppliers (status, submitted_at);
create trigger suppliers_touch before update on public.suppliers for each row execute function public.touch_updated_at();

create table public.supplier_users (
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  user_id uuid not null unique references public.users (id) on delete cascade,
  member_role text not null default 'owner' check (member_role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (supplier_id, user_id)
);

create table public.supplier_categories (
  id serial primary key,
  name text not null unique check (char_length(btrim(name)) between 2 and 60),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  sort_order int not null default 0,
  active boolean not null default true
);
insert into public.supplier_categories (name, slug, sort_order) values
  ('الأثاث والجلسات', 'furniture', 10),
  ('الأجهزة الكهربائية', 'appliances', 20),
  ('المكيفات والتبريد', 'cooling', 30),
  ('الشاشات والإلكترونيات', 'electronics', 40),
  ('مستلزمات المطابخ', 'kitchen', 50),
  ('المفروشات والضيافة', 'hospitality', 60),
  ('المسابح ومعداتها', 'pools', 70),
  ('التجهيزات الخارجية', 'outdoor', 80),
  ('الصيانة وقطع الغيار', 'maintenance', 90),
  ('مستلزمات تشغيل الشاليهات', 'operations', 100);

create table public.supplier_service_areas (
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  city_id int not null references public.cities (id),
  delivery_available boolean not null default true,
  delivery_fee bigint not null default 0 check (delivery_fee between 0 and 10000000),
  installation_available boolean not null default false,
  installation_fee bigint not null default 0 check (installation_fee between 0 and 10000000),
  lead_days_min int not null default 1 check (lead_days_min between 0 and 180),
  lead_days_max int not null default 3 check (lead_days_max between 0 and 180),
  primary key (supplier_id, city_id),
  check (lead_days_max >= lead_days_min)
);

-- 2. Membership helpers. DEFINER so policies can call them without recursive RLS.
create or replace function public.my_supplier_id() returns uuid
language sql stable security definer set search_path = public as $$
  select supplier_id from public.supplier_users where user_id = auth.uid() limit 1
$$;

create or replace function public.is_supplier_member(p_supplier uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.supplier_users where supplier_id = p_supplier and user_id = auth.uid())
$$;

-- 3. Row access: members read their own store, admins read all. Every write goes through the RPCs below.
alter table public.suppliers enable row level security;
alter table public.supplier_users enable row level security;
alter table public.supplier_categories enable row level security;
alter table public.supplier_service_areas enable row level security;

create policy suppliers_read on public.suppliers for select to authenticated
  using (public.is_supplier_member(id) or public.is_admin());
create policy supplier_users_read on public.supplier_users for select to authenticated
  using (user_id = auth.uid() or public.is_supplier_member(supplier_id) or public.is_admin());
create policy supplier_categories_read on public.supplier_categories for select to authenticated
  using (active or public.is_admin());
create policy supplier_areas_read on public.supplier_service_areas for select to authenticated
  using (public.is_supplier_member(supplier_id) or public.is_admin());

revoke all on public.suppliers, public.supplier_users, public.supplier_categories, public.supplier_service_areas from anon;
revoke insert, update, delete, truncate on public.suppliers, public.supplier_users, public.supplier_categories,
  public.supplier_service_areas from authenticated;
grant select on public.suppliers, public.supplier_users, public.supplier_categories, public.supplier_service_areas to authenticated;

-- 4. Notification helpers: the supplier's members get in-app and email; admins get in-app only.
create or replace function public.notify_user(p_user uuid, p_type text, p_payload jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  mail text;
begin
  insert into public.notifications (user_id, type, channel, payload) values (p_user, p_type, 'in_app', p_payload);
  select email into mail from public.users where id = p_user;
  if mail is not null then
    insert into public.notifications (user_id, email, type, channel, payload) values (p_user, mail, p_type, 'email', p_payload);
  end if;
end $$;

create or replace function public.notify_supplier(p_supplier uuid, p_type text, p_payload jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  m record;
begin
  for m in select user_id from public.supplier_users where supplier_id = p_supplier loop
    perform public.notify_user(m.user_id, p_type, p_payload);
  end loop;
end $$;

create or replace function public.notify_admins(p_type text, p_payload jsonb) returns void
language sql volatile security definer set search_path = public as $$
  insert into public.notifications (user_id, type, channel, payload)
  select ur.user_id, p_type, 'in_app', p_payload
  from public.user_roles ur join public.roles r on r.id = ur.role_id
  where r.key = 'super_admin'
$$;

-- 5. Supplier RPCs. Only a supplier account edits a store; admins act through admin_* RPCs.
create or replace function public.require_supplier() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare
  sid uuid := public.my_supplier_id();
begin
  if sid is null then
    raise exception 'NOT_SUPPLIER' using errcode = '42501';
  end if;
  return sid;
end $$;

create or replace function public.save_supplier_profile(p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.my_supplier_id();
  locked boolean;
  vat text := nullif(btrim(coalesce(p ->> 'vat_number', '')), '');
begin
  if (select status from public.suppliers where id = sid) = 'pending_review' then
    raise exception 'STORE_IN_REVIEW' using errcode = '23514';
  end if;
  if not public.has_role('supplier') then
    raise exception 'NOT_SUPPLIER' using errcode = '42501';
  end if;
  if not exists (select 1 from public.cities where id = (p ->> 'main_city_id')::int and active) then
    raise exception 'BAD_CITY' using errcode = '23514';
  end if;
  if sid is null then
    insert into public.suppliers (trade_name, legal_name, cr_number, vat_number, contact_phone, email, main_city_id, about)
    values (btrim(p ->> 'trade_name'), btrim(p ->> 'legal_name'), btrim(p ->> 'cr_number'), vat, btrim(p ->> 'contact_phone'),
            btrim(p ->> 'email'), (p ->> 'main_city_id')::int, btrim(p ->> 'about'))
    returning id into sid;
    insert into public.supplier_users (supplier_id, user_id, member_role) values (sid, auth.uid(), 'owner');
    return sid;
  end if;
  -- Identity fields lock once the store has been approved: changing them goes through Jolt support.
  select approved_at is not null into locked from public.suppliers where id = sid for update;
  update public.suppliers set
    trade_name = case when locked then trade_name else btrim(p ->> 'trade_name') end,
    legal_name = case when locked then legal_name else btrim(p ->> 'legal_name') end,
    cr_number = case when locked then cr_number else btrim(p ->> 'cr_number') end,
    vat_number = case when locked then vat_number else vat end,
    contact_phone = btrim(p ->> 'contact_phone'),
    email = btrim(p ->> 'email'),
    main_city_id = (p ->> 'main_city_id')::int,
    about = btrim(p ->> 'about')
  where id = sid;
  return sid;
end $$;

create or replace function public.save_supplier_terms(p jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
begin
  if (select status from public.suppliers where id = sid) = 'pending_review' then
    raise exception 'STORE_IN_REVIEW' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p ->> 'default_warranty', '')), '') is null
     or nullif(btrim(coalesce(p ->> 'default_sale_terms', '')), '') is null
     or nullif(btrim(coalesce(p ->> 'default_return_policy', '')), '') is null then
    raise exception 'TERMS_REQUIRED' using errcode = '23514';
  end if;
  update public.suppliers set default_warranty = btrim(p ->> 'default_warranty'),
    default_sale_terms = btrim(p ->> 'default_sale_terms'), default_return_policy = btrim(p ->> 'default_return_policy')
  where id = sid;
end $$;

-- The logo lives at supplier-media/<supplier>/logo/<file>; null removes it.
create or replace function public.set_supplier_logo(p_path text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
begin
  if p_path is not null and p_path !~ ('^' || sid::text || '/logo/[A-Za-z0-9._-]{1,100}$') then
    raise exception 'BAD_PATH' using errcode = '22023';
  end if;
  update public.suppliers set logo_path = p_path where id = sid;
end $$;

create or replace function public.set_supplier_areas(p_rows jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
begin
  if (select status from public.suppliers where id = sid) = 'pending_review' then
    raise exception 'STORE_IN_REVIEW' using errcode = '23514';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'AREAS_REQUIRED' using errcode = '23514';
  end if;
  if (select count(distinct (r ->> 'city_id')::int) from jsonb_array_elements(p_rows) r) <> jsonb_array_length(p_rows) then
    raise exception 'DUPLICATE_CITY' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_array_elements(p_rows) r
             where not exists (select 1 from public.cities ci where ci.id = (r ->> 'city_id')::int and ci.active)) then
    raise exception 'BAD_CITY' using errcode = '23514';
  end if;
  delete from public.supplier_service_areas where supplier_id = sid;
  insert into public.supplier_service_areas (supplier_id, city_id, delivery_available, delivery_fee, installation_available,
                                             installation_fee, lead_days_min, lead_days_max)
  select sid, (r ->> 'city_id')::int, coalesce((r ->> 'delivery_available')::boolean, true), coalesce((r ->> 'delivery_fee')::bigint, 0),
         coalesce((r ->> 'installation_available')::boolean, false), coalesce((r ->> 'installation_fee')::bigint, 0),
         coalesce((r ->> 'lead_days_min')::int, 1), coalesce((r ->> 'lead_days_max')::int, 3)
  from jsonb_array_elements(p_rows) r;
end $$;

-- What the store still needs before it can be submitted. Mirrored by supplierSteps() in src/lib/supplier/steps.ts.
create or replace function public.supplier_missing() returns text[]
language sql stable security definer set search_path = public as $$
  select case when s.id is null then array['profile', 'areas', 'terms']
    else array_remove(array[
      case when not exists (select 1 from public.supplier_service_areas a where a.supplier_id = s.id) then 'areas' end,
      case when s.default_warranty is null or s.default_sale_terms is null or s.default_return_policy is null then 'terms' end
    ], null) end
  from (select 1) one left join public.suppliers s on s.id = public.my_supplier_id()
$$;

create or replace function public.submit_supplier(p_agreement_version text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
  r record;
  missing text[] := public.supplier_missing();
begin
  select * into r from public.suppliers where id = sid for update;
  if r.status not in ('draft', 'returned') then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  if cardinality(missing) > 0 then
    raise exception 'INCOMPLETE' using errcode = '23514', detail = array_to_string(missing, ',');
  end if;
  if coalesce(p_agreement_version, '') !~ '^v[0-9]{1,3}$' then
    raise exception 'AGREEMENT_REQUIRED' using errcode = '23514';
  end if;
  update public.suppliers set status = 'pending_review', submitted_at = now(), review_note = null,
    agreement_accepted_at = now(), agreement_version = p_agreement_version
  where id = sid;
  perform public.notify_admins('supplier_submitted', jsonb_build_object('supplier_id', sid, 'name', r.trade_name));
end $$;

-- 6. Admin review.
create or replace function public.admin_review_supplier(p_supplier uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  select * into r from public.suppliers where id = p_supplier for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_decision in ('return', 'suspend') and (note is null or char_length(note) not between 3 and 500) then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  if p_decision = 'approve' and r.status = 'pending_review' then
    update public.suppliers set status = 'approved', review_note = null, approved_at = coalesce(approved_at, now()) where id = r.id;
  elsif p_decision = 'return' and r.status = 'pending_review' then
    update public.suppliers set status = 'returned', review_note = note where id = r.id;
  elsif p_decision = 'suspend' and r.status = 'approved' then
    update public.suppliers set status = 'suspended', review_note = note where id = r.id;
  elsif p_decision = 'reinstate' and r.status = 'suspended' then
    update public.suppliers set status = 'approved', review_note = null where id = r.id;
  else
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  perform public.notify_supplier(r.id, 'supplier_' || p_decision, jsonb_build_object('supplier_id', r.id, 'name', r.trade_name, 'note', note));
end $$;

-- 7. Grants.
do $$
declare f text;
begin
  foreach f in array array[
    'public.my_supplier_id()', 'public.is_supplier_member(uuid)', 'public.save_supplier_profile(jsonb)',
    'public.save_supplier_terms(jsonb)', 'public.set_supplier_logo(text)', 'public.set_supplier_areas(jsonb)',
    'public.supplier_missing()', 'public.submit_supplier(text)', 'public.admin_review_supplier(uuid, text, text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['public.notify_user(uuid, text, jsonb)', 'public.notify_supplier(uuid, text, jsonb)',
                           'public.notify_admins(text, jsonb)', 'public.require_supplier()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
