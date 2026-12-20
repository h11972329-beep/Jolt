-- Each chalet chooses how guests pay. Cash on arrival (as before), a deposit transferred straight to the owner's own
-- IBAN (the guest uploads the receipt; the owner checks it when deciding the request; Jolt never holds that money),
-- and payment through the platform (licensed chalets only, and only while Jolt's online payments are on).

create table public.property_payment_settings (
  property_id uuid primary key references public.properties (id) on delete cascade,
  accept_cash boolean not null default true,
  accept_deposit boolean not null default false,
  deposit_percent int not null default 30 check (deposit_percent between 10 and 100),
  iban text check (iban is null or iban ~ '^SA[0-9]{22}$'),
  beneficiary text check (beneficiary is null or char_length(beneficiary) between 2 and 80),
  bank_name text check (bank_name is null or char_length(bank_name) between 2 and 60),
  accept_platform boolean not null default false,
  updated_at timestamptz not null default now(),
  check (not accept_deposit or (iban is not null and beneficiary is not null and bank_name is not null))
);
alter table public.property_payment_settings enable row level security;
create policy property_payment_settings_owner on public.property_payment_settings for select to authenticated
  using (public.owns_property(property_id) or public.is_admin());
revoke all on public.property_payment_settings from anon;
create trigger property_payment_settings_audit after insert or update or delete on public.property_payment_settings
  for each row execute function public.audit_row();

-- The guest's choice and, for a deposit, the owner's account as it was when the guest booked.
alter table public.bookings add column pay_method text check (pay_method in ('cash', 'deposit', 'platform'));
alter table public.bookings add column deposit_amount bigint check (deposit_amount is null or deposit_amount > 0);
alter table public.bookings add column deposit_account jsonb;
alter table public.bookings add column deposit_receipt_path text;
alter table public.bookings add column deposit_receipt_at timestamptz;

-- What a chalet accepts. Without a settings row: cash only, as before.
create or replace function public.property_pay_options(p_property uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'cash', coalesce(s.accept_cash, true),
    'deposit', coalesce(s.accept_deposit, false),
    'deposit_percent', coalesce(s.deposit_percent, 30),
    'platform', coalesce(s.accept_platform, false) and p.license_approved_at is not null)
  from public.properties p left join public.property_payment_settings s on s.property_id = p.id
  where p.id = p_property and (p.status = 'active' or public.owns_property(p.id) or public.is_admin())
$$;

create or replace function public.owner_save_payment_settings(p_property uuid, p_cash boolean, p_deposit boolean,
  p_percent int, p_iban text, p_beneficiary text, p_bank text, p_platform boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  ib text := nullif(upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g')), '');
  ben text := nullif(btrim(coalesce(p_beneficiary, '')), '');
  bk text := nullif(btrim(coalesce(p_bank, '')), '');
begin
  if not exists (select 1 from public.properties where id = p_property and owner_id = auth.uid()) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if not (coalesce(p_cash, false) or coalesce(p_deposit, false) or coalesce(p_platform, false)) then
    raise exception 'PAY_METHOD_REQUIRED' using errcode = '23514';
  end if;
  if coalesce(p_platform, false) and (select license_approved_at from public.properties where id = p_property) is null then
    raise exception 'LICENSE_REQUIRED' using errcode = '23514';
  end if;
  if coalesce(p_deposit, false) and (ib is null or ib !~ '^SA[0-9]{22}$' or ben is null or bk is null) then
    raise exception 'DEPOSIT_ACCOUNT_REQUIRED' using errcode = '23514';
  end if;
  if p_percent is null or p_percent not between 10 and 100 then
    raise exception 'DEPOSIT_PERCENT_INVALID' using errcode = '23514';
  end if;
  insert into public.property_payment_settings as s (property_id, accept_cash, accept_deposit, deposit_percent, iban, beneficiary, bank_name, accept_platform, updated_at)
  values (p_property, coalesce(p_cash, false), coalesce(p_deposit, false), p_percent, ib, ben, bk, coalesce(p_platform, false), now())
  on conflict (property_id) do update set accept_cash = excluded.accept_cash, accept_deposit = excluded.accept_deposit,
    deposit_percent = excluded.deposit_percent, iban = excluded.iban, beneficiary = excluded.beneficiary,
    bank_name = excluded.bank_name, accept_platform = excluded.accept_platform, updated_at = now();
end $$;

-- Called by the server right after create_booking_request, with the guest's choice. Only on a fresh request.
create or replace function public.set_booking_pay_method(p_token text, p_method text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  b record;
  s public.property_payment_settings;
  opts jsonb;
begin
  select bk.* into b from public.bookings bk where bk.tracking_token = p_token for update;
  if not found or b.pay_method is not null or b.created_at < now() - interval '10 minutes' then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  opts := public.property_pay_options(b.property_id);
  if p_method is null or not coalesce((opts ->> p_method)::boolean, false)
     or (p_method = 'platform') <> (b.status = 'pending_payment') then
    raise exception 'PAY_METHOD_INVALID' using errcode = '23514';
  end if;
  if p_method = 'deposit' then
    select * into s from public.property_payment_settings where property_id = b.property_id;
    update public.bookings set pay_method = 'deposit',
      deposit_amount = greatest(100, round(b.total * s.deposit_percent / 100.0)::bigint),
      deposit_account = jsonb_build_object('iban', s.iban, 'beneficiary', s.beneficiary, 'bank', s.bank_name)
    where id = b.id;
  else
    update public.bookings set pay_method = p_method where id = b.id;
  end if;
  return public.booking_deposit(p_token);
end $$;

-- The deposit part of the tracking page (the token is the guest's secret).
create or replace function public.booking_deposit(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('method', b.pay_method, 'amount', b.deposit_amount, 'total', b.total,
    'account', case when b.status = 'pending_approval' then b.deposit_account end,
    'receipt', b.deposit_receipt_at is not null, 'receipt_at', b.deposit_receipt_at,
    'receipt_due', case when b.pay_method = 'deposit' and b.status = 'pending_approval' then b.created_at + interval '2 hours' end,
    'status', b.status)
  from public.bookings b where b.tracking_token = p_token and p_token ~ '^[0-9a-f]{48}$'
$$;

-- The server stores the file in the private receipts bucket, then records it here.
create or replace function public.submit_deposit_receipt(p_token text, p_path text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  b record;
begin
  perform public.expire_stale_bookings();
  select bk.id, bk.status, bk.pay_method, bk.deposit_receipt_at, bk.reference, p.owner_id into b
  from public.bookings bk join public.properties p on p.id = bk.property_id
  where bk.tracking_token = p_token for update of bk;
  if not found or b.pay_method is distinct from 'deposit' then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if b.status <> 'pending_approval' then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  if p_path is null or p_path !~ ('^deposits/' || b.id::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'RECEIPT_INVALID' using errcode = '22023';
  end if;
  update public.bookings set deposit_receipt_path = p_path, deposit_receipt_at = now() where id = b.id;
  insert into public.notifications (user_id, type, channel, payload)
  values (b.owner_id, 'deposit_receipt', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
  return case when b.deposit_receipt_at is null then 'received' else 'replaced' end;
end $$;

-- Expiry as before, plus: a deposit request without a receipt 2 hours after it was made lets its dates go.
create or replace function public.expire_stale_bookings() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  r record;
  n int := 0;
begin
  for r in update public.bookings set status = 'expired'
           where status in ('pending_payment', 'pending_approval')
             and (hold_expires_at < now()
                  or (status = 'pending_approval' and pay_method = 'deposit' and deposit_receipt_at is null
                      and created_at < now() - interval '2 hours'))
           returning id, reference, tracking_token loop
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'booking_expired', 'sms', jsonb_build_object('reference', r.reference, 'token', r.tracking_token)
    from public.booking_guests g where g.booking_id = r.id;
    perform public.refund_remaining(public.paid_payment_of('booking', r.id), 'approval_expired');
    n := n + 1;
  end loop;
  return n + public.complete_finished_stays();
end $$;

revoke execute on function public.owner_save_payment_settings(uuid, boolean, boolean, int, text, text, text, boolean) from public, anon;
grant execute on function public.owner_save_payment_settings(uuid, boolean, boolean, int, text, text, text, boolean) to authenticated;
revoke execute on function public.property_pay_options(uuid) from public;
grant execute on function public.property_pay_options(uuid) to anon, authenticated;
revoke execute on function public.booking_deposit(text) from public;
grant execute on function public.booking_deposit(text) to anon, authenticated;
revoke execute on function public.set_booking_pay_method(text, text) from public, anon, authenticated;
grant execute on function public.set_booking_pay_method(text, text) to service_role;
revoke execute on function public.submit_deposit_receipt(text, text) from public, anon, authenticated;
grant execute on function public.submit_deposit_receipt(text, text) to service_role;
