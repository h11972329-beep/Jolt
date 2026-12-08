-- 0003 bookings: stays with DB-level overlap protection, guests, OTP.

create or replace function public.gen_reference(prefix text) returns text
language sql volatile as $$
  select prefix || '-' || string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 32), 1), '')
  from gen_random_bytes(6) b, generate_series(0, 5) i
$$;

create type public.booking_status as enum (
  'pending_payment', 'pending_approval', 'confirmed', 'rejected', 'cancelled', 'completed', 'expired'
);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default public.gen_reference('JLT'),
  property_id uuid not null references public.properties (id) on delete restrict,
  stay tstzrange not null check (not isempty(stay) and lower(stay) is not null and upper(stay) is not null),
  period_id uuid references public.property_periods (id),
  nights int not null default 0 check (nights >= 0),
  subtotal bigint not null check (subtotal >= 0),
  services_total bigint not null default 0 check (services_total >= 0),
  total bigint not null check (total >= 0),
  status public.booking_status not null default 'pending_payment',
  payment_status text not null default 'unpaid',
  hold_expires_at timestamptz,
  tracking_token text not null unique default encode(gen_random_bytes(24), 'hex'),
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

-- Owners may change status and their note; money, dates and payment fields are server-only.
create or replace function public.guard_booking_owner_fields() returns trigger language plpgsql as $$
begin
  if public.is_admin() or current_user in ('postgres', 'service_role') then
    return new;
  end if;
  if new.property_id is distinct from old.property_id
     or new.stay is distinct from old.stay
     or new.nights is distinct from old.nights
     or new.subtotal is distinct from old.subtotal
     or new.services_total is distinct from old.services_total
     or new.total is distinct from old.total
     or new.payment_status is distinct from old.payment_status
     or new.reference is distinct from old.reference
     or new.tracking_token is distinct from old.tracking_token
     or new.source is distinct from old.source
     or new.is_test is distinct from old.is_test
     or new.cancellation_policy_snapshot is distinct from old.cancellation_policy_snapshot then
    raise exception 'OWNER_FORBIDDEN_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger bookings_guard before update on public.bookings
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
