-- 0027 bank transfer (Phase 9B): the guest transfers to Jolt's IBAN and uploads the receipt within a 10-minute hold.
-- The upload moves the booking to the owner's 25-minute window (pending_approval with owner_respond_by); the owner is
-- reminded at 15 minutes and the booking confirms itself at 25. No money moves here: the payment waits in
-- receipt_review until an admin confirms it (0028). A receipt that arrives after the hold, within 24 hours, is kept
-- as a late payment and never revives the booking.

-- 1. Columns.
alter table public.bookings
  add column owner_respond_by timestamptz,
  add column owner_reminded_at timestamptz,
  add column cancel_refund_pct int check (cancel_refund_pct is null or cancel_refund_pct between 0 and 100);
grant select (owner_respond_by, owner_reminded_at, cancel_refund_pct) on public.bookings to authenticated;
create index bookings_owner_window_idx on public.bookings (owner_respond_by) where status = 'pending_approval';

alter table public.refunds add column customer_name text check (customer_name is null or char_length(customer_name) between 2 and 120);
alter table public.transfer_receipts add column superseded boolean not null default false;

-- 2. Receipts bucket: private, written and read by the server only (signed URLs after an ownership check).
do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('transfer-receipts', 'transfer-receipts', false, 5 * 1024 * 1024,
          array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
end $$;

-- 3. Open (or reuse) the booking's bank-transfer payment; the hold becomes 10 minutes from the booking's creation.
create or replace function public.open_bank_transfer(p_token text)
returns table (payment_id uuid, amount bigint, reference text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare
  b record;
  pid uuid;
  hold timestamptz;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then
    raise exception 'NOT_PAYABLE' using errcode = '23514';
  end if;
  perform public.expire_stale_bookings();
  select * into b from public.bookings where tracking_token = p_token for update;
  if not found or b.status <> 'pending_payment' or b.hold_expires_at is null or b.hold_expires_at <= now() or b.total <= 0 then
    raise exception 'NOT_PAYABLE' using errcode = '23514';
  end if;
  hold := least(b.hold_expires_at, b.created_at + interval '10 minutes');
  if hold <= now() then
    raise exception 'NOT_PAYABLE' using errcode = '23514';
  end if;
  update public.bookings set hold_expires_at = hold where id = b.id;
  select py.id into pid from public.payments py
  where py.booking_id = b.id and py.gateway = 'bank_transfer' and py.status = 'initiated'
  order by py.created_at desc limit 1;
  if pid is null then
    insert into public.payments (gateway, purpose, booking_id, property_id, amount)
    values ('bank_transfer', 'booking', b.id, b.property_id, b.total)
    returning id into pid;
  end if;
  return query select pid, b.total::bigint, b.reference, hold;
end $$;

-- 4. The guest's receipt.
create or replace function public.submit_transfer_receipt(p_token text, p_path text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  b record;
  py record;
  g record;
  owner uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' or coalesce(btrim(p_path), '') = '' then
    raise exception 'NOT_ACCEPTING_RECEIPTS' using errcode = '23514';
  end if;
  perform public.expire_stale_bookings();
  select * into b from public.bookings where tracking_token = p_token for update;
  if not found then
    raise exception 'NOT_ACCEPTING_RECEIPTS' using errcode = '23514';
  end if;
  select * into py from public.payments
  where booking_id = b.id and gateway = 'bank_transfer' and status in ('initiated', 'receipt_review')
  order by created_at desc limit 1 for update;
  if not found then
    raise exception 'NOT_ACCEPTING_RECEIPTS' using errcode = '23514';
  end if;

  -- A second receipt for a payment already under review replaces the first, quietly.
  if py.status = 'receipt_review' then
    update public.transfer_receipts set superseded = true where payment_id = py.id and not superseded;
    insert into public.transfer_receipts (payment_id, file_path) values (py.id, p_path);
    return jsonb_build_object('result', 'replaced');
  end if;

  if b.status = 'pending_payment' and b.hold_expires_at > now() then
    update public.payments set status = 'receipt_review' where id = py.id;
    insert into public.transfer_receipts (payment_id, file_path) values (py.id, p_path);
    update public.bookings
      set status = 'pending_approval', payment_status = 'receipt_review', hold_expires_at = null,
          owner_respond_by = now() + interval '25 minutes'
      where id = b.id;
    select * into g from public.booking_guests where booking_id = b.id;
    select owner_id into owner from public.properties where id = b.property_id;
    insert into public.notifications (phone, type, channel, payload)
    values (g.phone, 'booking_received', 'sms', jsonb_build_object('reference', b.reference, 'token', b.tracking_token));
    insert into public.notifications (user_id, type, channel, payload)
    values (owner, 'booking_transfer_received', 'in_app', jsonb_build_object(
      'booking_id', b.id, 'reference', b.reference, 'guest_name', g.name, 'guest_phone', g.phone,
      'guests_count', g.guests_count,
      'check_in', to_char(lower(b.stay) at time zone 'Asia/Riyadh', 'YYYY-MM-DD"T"HH24:MI'),
      'check_out', to_char(upper(b.stay) at time zone 'Asia/Riyadh', 'YYYY-MM-DD"T"HH24:MI'),
      'total', b.total, 'respond_by', now() + interval '25 minutes'));
    return jsonb_build_object('result', 'received');
  end if;

  -- Transferred after the hold: kept for the admin to confirm and refund; the booking stays expired.
  if b.status = 'expired' and b.hold_expires_at > now() - interval '24 hours' then
    update public.payments set status = 'receipt_review', late = true where id = py.id;
    insert into public.transfer_receipts (payment_id, file_path) values (py.id, p_path);
    return jsonb_build_object('result', 'late');
  end if;

  raise exception 'NOT_ACCEPTING_RECEIPTS' using errcode = '23514';
end $$;

-- 5. The owner's window: a reminder 10 minutes before the end (15 minutes in), then the booking confirms itself.
create or replace function public.process_transfer_windows() returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  perform public.expire_stale_bookings();
  for r in select b.id, b.reference, b.tracking_token, b.owner_respond_by, p.owner_id
           from public.bookings b join public.properties p on p.id = b.property_id
           where b.status = 'pending_approval' and b.owner_respond_by is not null and b.owner_reminded_at is null
             and b.owner_respond_by > now() and b.owner_respond_by - interval '10 minutes' <= now()
           for update of b skip locked loop
    update public.bookings set owner_reminded_at = now() where id = r.id;
    insert into public.notifications (user_id, type, channel, payload)
    values (r.owner_id, 'booking_owner_reminder', 'in_app',
            jsonb_build_object('booking_id', r.id, 'reference', r.reference, 'respond_by', r.owner_respond_by));
    n := n + 1;
  end loop;
  for r in select b.id, b.reference, b.tracking_token, p.owner_id
           from public.bookings b join public.properties p on p.id = b.property_id
           where b.status = 'pending_approval' and b.owner_respond_by is not null and b.owner_respond_by <= now()
             -- only while the transfer is still live (a rejected receipt never confirms a booking)
             and exists (select 1 from public.payments py where py.booking_id = b.id and py.gateway = 'bank_transfer'
                                                          and py.status in ('receipt_review', 'paid', 'partially_refunded') and not py.late)
           for update of b skip locked loop
    update public.bookings set status = 'confirmed' where id = r.id;
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'booking_confirmed', 'sms', jsonb_build_object('reference', r.reference, 'token', r.tracking_token)
    from public.booking_guests g where g.booking_id = r.id;
    insert into public.notifications (user_id, type, channel, payload)
    values (r.owner_id, 'booking_auto_confirmed', 'in_app', jsonb_build_object('booking_id', r.id, 'reference', r.reference));
    n := n + 1;
  end loop;
  return n;
end $$;

-- 6. Grants: server only.
do $$
begin
  revoke execute on function public.open_bank_transfer(text) from public, anon, authenticated;
  revoke execute on function public.submit_transfer_receipt(text, text) from public, anon, authenticated;
  revoke execute on function public.process_transfer_windows() from public, anon, authenticated;
  grant execute on function public.open_bank_transfer(text) to service_role;
  grant execute on function public.submit_transfer_receipt(text, text) to service_role;
  grant execute on function public.process_transfer_windows() to service_role;
end $$;

-- 7. Every minute.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('jolt-transfer-windows', '* * * * *', 'select public.process_transfer_windows()');
  end if;
end $$;
