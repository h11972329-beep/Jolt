-- Owner payments, second step. A chalet may also take the whole amount by transfer to the owner's account, and a
-- transfer receipt (whole amount or deposit) now confirms the booking at once: the owner is told, checks the money
-- arrived and marks it checked, or cancels and talks to the guest on WhatsApp. A receipt is not proof of payment, so
-- the booking says «not checked yet» until the owner marks it. Cash on arrival stays a request the owner approves.

alter table public.property_payment_settings add column accept_transfer boolean not null default false;
alter table public.property_payment_settings drop constraint property_payment_settings_check;
alter table public.property_payment_settings add constraint property_payment_settings_account_check
  check (not (accept_deposit or accept_transfer) or (iban is not null and beneficiary is not null and bank_name is not null));

alter table public.bookings drop constraint bookings_pay_method_check;
alter table public.bookings add constraint bookings_pay_method_check check (pay_method in ('cash', 'deposit', 'transfer', 'platform'));
alter table public.bookings add column deposit_verified_at timestamptz;

create or replace function public.property_pay_options(p_property uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'cash', coalesce(s.accept_cash, true),
    'deposit', coalesce(s.accept_deposit, false),
    'transfer', coalesce(s.accept_transfer, false),
    'deposit_percent', coalesce(s.deposit_percent, 30),
    'platform', coalesce(s.accept_platform, false) and p.license_approved_at is not null,
    'configured', s.property_id is not null)
  from public.properties p left join public.property_payment_settings s on s.property_id = p.id
  where p.id = p_property and (p.status = 'active' or public.owns_property(p.id) or public.is_admin())
$$;

drop function public.owner_save_payment_settings(uuid, boolean, boolean, int, text, text, text, boolean);
create function public.owner_save_payment_settings(p_property uuid, p_cash boolean, p_deposit boolean,
  p_percent int, p_iban text, p_beneficiary text, p_bank text, p_platform boolean, p_transfer boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  ib text := nullif(upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g')), '');
  ben text := nullif(btrim(coalesce(p_beneficiary, '')), '');
  bk text := nullif(btrim(coalesce(p_bank, '')), '');
  needs_account boolean := coalesce(p_deposit, false) or coalesce(p_transfer, false);
begin
  if not exists (select 1 from public.properties where id = p_property and owner_id = auth.uid()) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if not (coalesce(p_cash, false) or coalesce(p_deposit, false) or coalesce(p_platform, false) or coalesce(p_transfer, false)) then
    raise exception 'PAY_METHOD_REQUIRED' using errcode = '23514';
  end if;
  if coalesce(p_platform, false) and (select license_approved_at from public.properties where id = p_property) is null then
    raise exception 'LICENSE_REQUIRED' using errcode = '23514';
  end if;
  if needs_account and (ib is null or ib !~ '^SA[0-9]{22}$' or ben is null or bk is null) then
    raise exception 'DEPOSIT_ACCOUNT_REQUIRED' using errcode = '23514';
  end if;
  if p_percent is null or p_percent not between 10 and 100 then
    raise exception 'DEPOSIT_PERCENT_INVALID' using errcode = '23514';
  end if;
  insert into public.property_payment_settings as s (property_id, accept_cash, accept_deposit, accept_transfer, deposit_percent, iban,
    beneficiary, bank_name, accept_platform, updated_at)
  values (p_property, coalesce(p_cash, false), coalesce(p_deposit, false), coalesce(p_transfer, false), p_percent, ib, ben, bk,
    coalesce(p_platform, false), now())
  on conflict (property_id) do update set accept_cash = excluded.accept_cash, accept_deposit = excluded.accept_deposit,
    accept_transfer = excluded.accept_transfer, deposit_percent = excluded.deposit_percent, iban = excluded.iban,
    beneficiary = excluded.beneficiary, bank_name = excluded.bank_name, accept_platform = excluded.accept_platform, updated_at = now();
end $$;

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
  if p_method is null or p_method not in ('cash', 'deposit', 'transfer', 'platform')
     or not coalesce((opts ->> p_method)::boolean, false)
     or (p_method = 'platform') <> (b.status = 'pending_payment') then
    raise exception 'PAY_METHOD_INVALID' using errcode = '23514';
  end if;
  if p_method in ('deposit', 'transfer') then
    select * into s from public.property_payment_settings where property_id = b.property_id;
    update public.bookings set pay_method = p_method,
      deposit_amount = case when p_method = 'transfer' then b.total else greatest(100, round(b.total * s.deposit_percent / 100.0)::bigint) end,
      deposit_account = jsonb_build_object('iban', s.iban, 'beneficiary', s.beneficiary, 'bank', s.bank_name)
    where id = b.id;
  else
    update public.bookings set pay_method = p_method where id = b.id;
  end if;
  return public.booking_deposit(p_token);
end $$;

-- The account stays visible until the owner has checked the money (the guest may need to send a new receipt).
create or replace function public.booking_deposit(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('method', b.pay_method, 'amount', b.deposit_amount, 'total', b.total,
    'account', case when b.status = 'pending_approval' or (b.status = 'confirmed' and b.deposit_verified_at is null)
                    then b.deposit_account end,
    'receipt', b.deposit_receipt_at is not null, 'receipt_at', b.deposit_receipt_at,
    'verified', b.deposit_verified_at is not null,
    'receipt_due', case when b.pay_method in ('deposit', 'transfer') and b.status = 'pending_approval' then b.created_at + interval '2 hours' end,
    'status', b.status)
  from public.bookings b where b.tracking_token = p_token and p_token ~ '^[0-9a-f]{48}$'
$$;

-- The receipt confirms the booking (first receipt) or replaces the previous one until the owner has checked it.
create or replace function public.submit_deposit_receipt(p_token text, p_path text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  b record;
begin
  perform public.expire_stale_bookings();
  select bk.id, bk.status, bk.pay_method, bk.deposit_receipt_at, bk.deposit_verified_at, bk.reference, bk.tracking_token, p.owner_id into b
  from public.bookings bk join public.properties p on p.id = bk.property_id
  where bk.tracking_token = p_token for update of bk;
  if not found or b.pay_method is null or b.pay_method not in ('deposit', 'transfer') then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if b.deposit_verified_at is not null then
    raise exception 'RECEIPT_LOCKED' using errcode = '23514';
  end if;
  if b.status not in ('pending_approval', 'confirmed') then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  if p_path is null or p_path !~ ('^deposits/' || b.id::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'RECEIPT_INVALID' using errcode = '22023';
  end if;
  update public.bookings set deposit_receipt_path = p_path, deposit_receipt_at = now(),
    status = 'confirmed'
  where id = b.id;
  insert into public.notifications (user_id, type, channel, payload)
  values (b.owner_id, 'deposit_receipt', 'in_app',
          jsonb_build_object('booking_id', b.id, 'reference', b.reference, 'replaced', b.deposit_receipt_at is not null));
  if b.status = 'pending_approval' then
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'booking_confirmed', 'sms', jsonb_build_object('reference', b.reference, 'token', b.tracking_token)
    from public.booking_guests g where g.booking_id = b.id;
  end if;
  return case when b.deposit_receipt_at is null then 'received' else 'replaced' end;
end $$;

-- The owner saw the money in the account.
create or replace function public.owner_verify_deposit(p_booking uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.bookings b set deposit_verified_at = now()
  from public.properties p
  where b.id = p_booking and p.id = b.property_id and (p.owner_id = auth.uid() or public.is_admin())
    and b.pay_method in ('deposit', 'transfer') and b.deposit_receipt_at is not null and b.deposit_verified_at is null
    and b.status in ('confirmed', 'completed');
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
end $$;

-- Expiry as before; a transfer request (deposit or whole amount) without a receipt after 2 hours lets its dates go.
create or replace function public.expire_stale_bookings() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  r record;
  n int := 0;
begin
  for r in update public.bookings set status = 'expired'
           where status in ('pending_payment', 'pending_approval')
             and (hold_expires_at < now()
                  or (status = 'pending_approval' and pay_method in ('deposit', 'transfer') and deposit_receipt_at is null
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

revoke execute on function public.owner_save_payment_settings(uuid, boolean, boolean, int, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.owner_save_payment_settings(uuid, boolean, boolean, int, text, text, text, boolean, boolean) to authenticated;
revoke execute on function public.owner_verify_deposit(uuid) from public, anon;
grant execute on function public.owner_verify_deposit(uuid) to authenticated;
revoke execute on function public.set_booking_pay_method(text, text) from public, anon, authenticated;
revoke execute on function public.submit_deposit_receipt(text, text) from public, anon, authenticated;
