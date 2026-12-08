-- 0003 bookings: stays with DB-level overlap protection, guests, OTP.

create or replace function public.gen_reference(prefix text) returns text
language sql volatile set search_path = public, extensions as $$
  select prefix || '-' || string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '')
  from extensions.gen_random_bytes(6) b, generate_series(0, 5) i
$$;

create type public.booking_status as enum (
  'pending_payment', 'pending_approval', 'confirmed', 'rejected', 'cancelled', 'completed', 'expired'
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default public.gen_reference('JLT'),
  property_id uuid not null references public.properties (id) on delete restrict,
  stay tstzrange not null check (not isempty(stay) and lower(stay) is not null and upper(stay) is not null
    and lower_inc(stay) and not upper_inc(stay)),
  period_id uuid references public.property_periods (id),
  nights int not null default 0 check (nights >= 0),
  subtotal bigint not null check (subtotal >= 0),
  services_total bigint not null default 0 check (services_total >= 0),
  total bigint not null check (total >= 0),
  status public.booking_status not null default 'pending_payment',
  payment_status text not null default 'unpaid',
  hold_expires_at timestamptz,
  tracking_token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  source text not null default 'web' check (source in ('web', 'owner_manual')),
  is_test boolean not null default false,
  cancellation_policy_snapshot jsonb,
  owner_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bookings_no_overlap exclude using gist (property_id with =, stay with &&)
    where (status in ('pending_payment', 'pending_approval', 'confirmed'))
);
create index bookings_property_idx on public.bookings (property_id, status);
create index bookings_hold_idx on public.bookings (hold_expires_at) where status = 'pending_payment';
create trigger bookings_touch before update on public.bookings
  for each row execute function public.touch_updated_at();

-- Owners may change only status and their note; everything else is server-only.
create or replace function public.guard_booking_owner_fields() returns trigger language plpgsql as $$
begin
  if public.is_trusted_caller() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.payment_status <> 'unpaid' or new.is_test or new.source <> 'owner_manual' then
      raise exception 'OWNER_FORBIDDEN_FIELD' using errcode = '42501';
    end if;
    return new;
  end if;
  if (to_jsonb(new) - array['status', 'owner_note', 'updated_at']) is distinct from (to_jsonb(old) - array['status', 'owner_note', 'updated_at']) then
    raise exception 'OWNER_FORBIDDEN_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger bookings_guard before insert or update on public.bookings
  for each row execute function public.guard_booking_owner_fields();

create table public.booking_guests (
  booking_id uuid primary key references public.bookings (id) on delete cascade,
  name text not null,
  phone text not null,
  email text,
  guests_count int check (guests_count > 0),
  notes text
);
create index booking_guests_phone_idx on public.booking_guests (phone);

create table public.otp_verifications (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  code_hash text not null,
  purpose text not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index otp_phone_idx on public.otp_verifications (phone, created_at desc);

alter table public.bookings enable row level security;
alter table public.booking_guests enable row level security;
alter table public.otp_verifications enable row level security;

grant select, insert, update, delete on public.bookings, public.booking_guests to anon, authenticated, service_role;
grant select, insert, update, delete on public.otp_verifications to service_role;
revoke all on public.otp_verifications from anon, authenticated;

create policy bookings_owner_read on public.bookings for select to authenticated
  using (public.owns_property(property_id) or public.is_admin());
create policy bookings_owner_update on public.bookings for update to authenticated
  using (public.owns_property(property_id) or public.is_admin())
  with check (public.owns_property(property_id) or public.is_admin());
create policy bookings_owner_manual_insert on public.bookings for insert to authenticated
  with check ((public.owns_property(property_id) and source = 'owner_manual') or public.is_admin());
create policy bookings_admin_delete on public.bookings for delete to authenticated using (public.is_admin());

create policy guests_owner_read on public.booking_guests for select to authenticated
  using (public.is_admin() or exists (select 1 from public.bookings b where b.id = booking_id and public.owns_property(b.property_id)));
create policy guests_owner_write on public.booking_guests for all to authenticated
  using (public.is_admin() or exists (select 1 from public.bookings b where b.id = booking_id and public.owns_property(b.property_id)))
  with check (public.is_admin() or exists (select 1 from public.bookings b where b.id = booking_id and public.owns_property(b.property_id)));
