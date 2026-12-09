-- 0026 payment fixes (Phase 9A final review).
--   * A late payment (paid after its target stopped waiting, or a charge inside a dead invoice) is flagged `late` and
--     never stands for its booking or order: paid_payment_of, the guest view and the booking's payment_status follow
--     the payment that confirmed it, so a guest who pays twice is refunded once and the real payment is still earned.
--   * A gateway answer that does not match (amount, currency, fee) is kept with a note for the admin instead of
--     raising, so a charged guest is not lost; the payment stays initiated and nothing advances.
--   * Owners cannot move a paid booking's status by a direct update; owner_decide_booking (which refunds) is the way.
--   * open_payment also returns the end of the hold, which the invoice's expiry follows.

alter table public.payments
  add column late boolean not null default false,
  add column gateway_note text;
grant select (late, gateway_note) on public.payments to authenticated;

create or replace function public.guard_booking_owner_fields() returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_trusted_caller() or current_user not in ('anon', 'authenticated') then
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
  if new.status is distinct from old.status and old.payment_status <> 'unpaid' then
    raise exception 'PAID_BOOKING_USE_RPC' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'pending_approval' and new.status in ('confirmed', 'rejected'))
    or (old.status = 'confirmed' and new.status = 'cancelled')) then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  return new;
end $$;

create or replace function public.paid_payment_of(p_purpose text, p_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select py.id from public.payments py
  where py.status in ('paid', 'partially_refunded') and not py.late
    and (case when p_purpose = 'booking' then py.booking_id else py.service_order_id end) = p_id
  order by py.verified_at desc nulls last limit 1
$$;

create or replace function public.mark_refund(p_refund uuid, p_ok boolean, p_gateway_refund_id text,
                                              p_refunded_total bigint, p_raw jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  py record;
  sent bigint;
  new_status public.payment_state;
  target_ref text;
  target_token text;
  guest_phone text;
begin
  select * into r from public.refunds where id = p_refund;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into py from public.payments where id = r.payment_id for update;
  select * into r from public.refunds where id = p_refund for update;
  if r.status = 'sent' then
    return;
  end if;
  if not coalesce(p_ok, false) then
    update public.refunds set status = 'failed', raw = p_raw, claimed_at = null where id = r.id;
    return;
  end if;
  update public.refunds set status = 'sent', gateway_refund_id = coalesce(p_gateway_refund_id, gateway_refund_id), raw = p_raw
  where id = r.id;
  perform public.post_ledger(jsonb_build_object('is_test', py.is_test, 'entries', jsonb_build_array(
    jsonb_build_object('account', 'guest_funds', 'amount', -r.amount, 'ref_type', 'payment', 'ref_id', py.id,
                       'memo', 'refund ' || r.reason || ' ' || py.reference),
    jsonb_build_object('account', 'gateway', 'amount', r.amount, 'ref_type', 'payment', 'ref_id', py.id,
                       'memo', 'refund ' || r.reason || ' ' || py.reference))));
  select coalesce(sum(amount), 0) into sent from public.refunds where payment_id = py.id and status = 'sent';
  new_status := case when sent >= py.amount then 'refunded' else 'partially_refunded' end;
  if py.status <> 'disputed' then
    update public.payments set status = new_status where id = py.id;
  end if;
  if py.booking_id is not null then
    if not py.late then
      update public.bookings set payment_status = new_status::text where id = py.booking_id;
    end if;
    select reference, tracking_token into target_ref, target_token from public.bookings where id = py.booking_id;
    select g.phone into guest_phone from public.booking_guests g where g.booking_id = py.booking_id;
  else
    select o.reference, o.tracking_token, o.guest_phone into target_ref, target_token, guest_phone
    from public.service_orders o where o.id = py.service_order_id;
  end if;
  if guest_phone is not null then
    insert into public.notifications (phone, type, channel, payload)
    values (guest_phone, 'refund_sent', 'sms', jsonb_build_object('reference', target_ref, 'token', target_token, 'amount', r.amount));
  end if;
end $$;

create or replace function public.confirm_payment(p_payment uuid, p_gateway_id text, p_status text, p_amount bigint,
                                                  p_currency text, p_fee bigint, p_raw jsonb) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  st text;
  b record;
  o record;
  fee bigint := coalesce(p_fee, 0);
  lines jsonb;
begin
  select * into py from public.payments where id = p_payment for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if py.status <> 'initiated' then
    return 'noop';
  end if;
  if py.gateway_payment_id is null or py.gateway_payment_id is distinct from p_gateway_id then
    raise exception 'GATEWAY_MISMATCH' using errcode = '23514';
  end if;
  st := case when p_status in ('paid', 'captured', 'paid_dead_invoice') then 'paid'
             when p_status in ('failed', 'voided', 'expired') then 'failed' end;
  if st is null then
    return 'noop';
  end if;
  if st = 'failed' then
    update public.payments set status = 'failed', raw = p_raw where id = py.id;
    return 'failed';
  end if;
  if p_amount is distinct from py.amount or p_currency is distinct from 'SAR' or fee < 0 or fee > py.amount then
    -- Kept for the admin (finance page) and never advanced; the payment stays initiated.
    update public.payments set raw = p_raw, gateway_note = 'AMOUNT_MISMATCH' where id = py.id;
    return 'mismatch';
  end if;

  update public.payments set status = 'paid', fee_amount = fee, raw = p_raw, verified_at = now() where id = py.id;
  lines := jsonb_build_array(
    jsonb_build_object('account', 'gateway', 'amount', -(py.amount - fee), 'ref_type', 'payment', 'ref_id', py.id,
                       'memo', 'paid ' || py.reference));
  if fee > 0 then
    lines := lines || jsonb_build_object('account', 'fees', 'amount', -fee, 'ref_type', 'payment', 'ref_id', py.id,
                                         'memo', 'gateway fee ' || py.reference);
  end if;
  lines := lines || jsonb_build_object('account', 'guest_funds', 'amount', py.amount, 'ref_type', 'payment', 'ref_id', py.id,
                                       'memo', 'guest funds ' || py.reference);
  perform public.post_ledger(jsonb_build_object('entries', lines, 'is_test', py.is_test));

  if p_status = 'paid_dead_invoice' then
    null; -- a charge inside an invoice the gateway calls dead: recorded, never used to confirm, refunded below
  elsif py.booking_id is not null then
    select bk.*, p.owner_id, p.booking_mode into b
    from public.bookings bk join public.properties p on p.id = bk.property_id
    where bk.id = py.booking_id for update of bk;
    if b.status = 'pending_payment' then
      update public.bookings set
        status = case when b.booking_mode = 'instant' then 'confirmed' else 'pending_approval' end::public.booking_status,
        hold_expires_at = case when b.booking_mode = 'instant' then null else now() + interval '24 hours' end,
        payment_status = 'paid'
      where id = b.id;
      insert into public.notifications (user_id, type, channel, payload)
      values (b.owner_id, 'booking_paid', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
      insert into public.notifications (phone, type, channel, payload)
      select g.phone, case when b.booking_mode = 'instant' then 'booking_confirmed' else 'booking_received' end, 'sms',
             jsonb_build_object('reference', b.reference, 'token', b.tracking_token)
      from public.booking_guests g where g.booking_id = b.id;
      return 'paid';
    elsif b.status = 'pending_approval' and b.payment_status = 'unpaid' then
      update public.bookings set payment_status = 'paid' where id = b.id;
      insert into public.notifications (user_id, type, channel, payload)
      values (b.owner_id, 'booking_paid', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
      return 'paid';
    end if;
  else
    select * into o from public.service_orders where id = py.service_order_id for update;
    if o.status = 'pending_payment' then
      perform set_config('jolt.order_rpc', 'on', true);
      update public.service_orders set status = 'awaiting_provider', respond_by = now() + interval '15 minutes' where id = o.id;
      insert into public.notifications (user_id, type, channel, payload)
      select sp.user_id, 'service_order_new', 'in_app', jsonb_build_object('order_id', o.id, 'reference', o.reference)
      from public.service_providers sp where sp.id = o.provider_id;
      insert into public.notifications (phone, type, channel, payload)
      values (o.guest_phone, 'service_order_received', 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));
      return 'paid';
    end if;
  end if;

  -- Late: the target stopped waiting for this payment. Keep it and refund it in full (executed by the server).
  update public.payments set late = true where id = py.id;
  insert into public.refunds (payment_id, amount, reason) values (py.id, py.amount, 'late_payment');
  return 'late_refund';
end $$;

drop function public.open_payment(text, text);
create or replace function public.open_payment(p_purpose text, p_token text)
returns table (payment_id uuid, amount bigint, description text, reference text, expires_at timestamptz)
language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare
  t record;
  pid uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then
    raise exception 'NOT_PAYABLE' using errcode = '23514';
  end if;
  if p_purpose = 'booking' then
    perform public.expire_stale_bookings();
    select b.id, b.total as amount, b.reference, b.property_id, p.name, b.status::text as status,
           b.hold_expires_at as hold
    into t from public.bookings b join public.properties p on p.id = b.property_id
    where b.tracking_token = p_token for update of b;
  elsif p_purpose = 'service_order' then
    perform public.expire_stale_orders();
    select o.id, o.total as amount, o.reference, o.property_id, s.name, o.status::text as status, o.pay_by as hold
    into t from public.service_orders o join public.services s on s.id = o.service_id
    where o.tracking_token = p_token for update of o;
  else
    raise exception 'NOT_PAYABLE' using errcode = '23514';
  end if;
  if not found or t.status <> 'pending_payment' or t.hold is null or t.hold <= now() or t.amount <= 0 then
    raise exception 'NOT_PAYABLE' using errcode = '23514';
  end if;
  select py.id into pid from public.payments py
  where py.status = 'initiated' and py.gateway_payment_id is null
    and (case when p_purpose = 'booking' then py.booking_id else py.service_order_id end) = t.id
  order by py.created_at desc limit 1;
  if pid is null then
    insert into public.payments (gateway, purpose, booking_id, service_order_id, property_id, amount)
    values ('moyasar', p_purpose, case when p_purpose = 'booking' then t.id end,
            case when p_purpose = 'service_order' then t.id end, t.property_id, t.amount)
    returning id into pid;
  end if;
  return query select pid, t.amount::bigint,
    (case when p_purpose = 'booking' then 'حجز ' else 'طلب خدمة ' end) || t.name || ' — ' || t.reference, t.reference, t.hold;
end $$;

create or replace function public.payment_for_target(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'status', py.status, 'reference', py.reference, 'amount', py.amount, 'late', py.late,
    'refund_status', (select r.status from public.refunds r where r.payment_id = py.id order by r.created_at desc limit 1),
    'refunded', (select coalesce(sum(r.amount), 0) from public.refunds r where r.payment_id = py.id and r.status = 'sent'))
  from public.payments py
  where p_token ~ '^[0-9a-f]{48}$'
    and (py.booking_id = (select id from public.bookings where tracking_token = p_token)
         or py.service_order_id = (select id from public.service_orders where tracking_token = p_token))
  order by (py.status <> 'initiated' and py.status <> 'failed' and not py.late) desc,
           (py.status <> 'initiated' and py.status <> 'failed') desc, py.created_at desc
  limit 1
$$;

do $$
begin
  revoke execute on function public.open_payment(text, text) from public, anon, authenticated;
  grant execute on function public.open_payment(text, text) to service_role;
end $$;
