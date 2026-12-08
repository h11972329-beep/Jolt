-- 0001 identity: profiles, roles, helper functions, RLS.

-- Extensions live in the `extensions` schema, as on Supabase (which keeps it on the search_path).
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists btree_gist with schema extensions;
grant usage on schema extensions to anon, authenticated, service_role;

create type public.app_role as enum ('super_admin', 'owner', 'provider');

create table public.roles (
  id smallserial primary key,
  key public.app_role not null unique,
  name text not null
);
insert into public.roles (key, name) values
  ('super_admin', 'مدير المنصة'),
  ('owner', 'صاحب الشاليه'),
  ('provider', 'مقدم الخدمة');

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  phone text,
  email citext,
  status text not null default 'active' check (status in ('active', 'suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index users_phone_idx on public.users (phone);

create table public.user_roles (
  user_id uuid not null references public.users (id) on delete cascade,
  role_id smallint not null references public.roles (id),
  created_at timestamptz not null default now(),
  primary key (user_id, role_id)
);
create index user_roles_role_idx on public.user_roles (role_id);

-- Generic updated_at maintenance, attached to every table with updated_at.
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger users_touch before update on public.users
  for each row execute function public.touch_updated_at();

-- Role helpers. SECURITY DEFINER so policies can call them without recursive RLS.
create or replace function public.has_role(r public.app_role) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles ur join public.roles ro on ro.id = ur.role_id
    where ur.user_id = auth.uid() and ro.key = r
  )
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.has_role('super_admin')
$$;

-- Trust is decided from the caller's JWT role, never from current_user: inside a SECURITY DEFINER
-- function current_user is the function owner, which would silently skip every guard.
-- Trusted: admins, service_role JWTs, and direct DB sessions with no JWT (migrations, server jobs).
create or replace function public.is_trusted_caller() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.role(), '') not in ('anon', 'authenticated') or public.is_admin()
$$;

-- Profile + role on signup. Signup metadata may only request owner or provider.
create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  requested text := new.raw_user_meta_data ->> 'role';
  granted public.app_role := case when requested in ('owner', 'provider') then requested::public.app_role else 'owner' end;
begin
  insert into public.users (id, full_name, phone, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), coalesce(new.phone, new.raw_user_meta_data ->> 'phone'), new.email);
  insert into public.user_roles (user_id, role_id) select new.id, id from public.roles where key = granted;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Only admins may change account status.
create or replace function public.guard_user_status() returns trigger language plpgsql as $$
begin
  if new.status is distinct from old.status and not public.is_trusted_caller() then
    raise exception 'STATUS_ADMIN_ONLY' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger users_guard_status before update on public.users
  for each row execute function public.guard_user_status();

alter table public.roles enable row level security;
alter table public.users enable row level security;
alter table public.user_roles enable row level security;

grant select, insert, update, delete on public.roles, public.users, public.user_roles to anon, authenticated, service_role;

create policy roles_read on public.roles for select to anon, authenticated using (true);
create policy roles_admin on public.roles for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy users_self_read on public.users for select to authenticated using (id = auth.uid() or public.is_admin());
create policy users_self_update on public.users for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
create policy users_admin_insert on public.users for insert to authenticated with check (public.is_admin());
create policy users_admin_delete on public.users for delete to authenticated using (public.is_admin());

create policy user_roles_self_read on public.user_roles for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy user_roles_admin_write on public.user_roles for all to authenticated using (public.is_admin()) with check (public.is_admin());
