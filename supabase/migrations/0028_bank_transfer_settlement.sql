-- 0028 bank-transfer settlement (Phase 9B). A bank-transfer booking (owner_respond_by set) needs a reason to be
-- rejected or cancelled, and cannot be cancelled by the owner within 2 hours of check-in. Money enters the ledger only
-- when an admin confirms the transfer with the amount received; that confirmation also settles whatever the booking
-- already owes by then (a refund for a rejected, cancelled, expired or underpaid booking; the guest's share and the
-- owner's earning for a guest cancellation; the owner's earning for a stay already completed). «رفض» means no money
-- arrived: no ledger line and no refund. Refunds are sent by hand to the IBAN the guest gives on the tracking page.

-- 1. Owner decisions (as 0024), with the bank-transfer rules.
create or replace function public.owner_decide_booking(p_booking uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  target public.booking_status;
  transfer boolean;
  reason text := nullif(btrim(coalesce(p_note, '')), '');
begin
  -- Expiry, then the owners' windows: a decision after the 25 minutes finds the booking already confirmed.
  perform public.process_transfer_windows();
  select b.id, b.status, b.reference, b.tracking_token, b.stay, b.owner_respond_by, p.owner_id into r
  from public.bookings b join public.properties p on p.id = b.property_id
  where b.id = p_booking for update of b;
  if not found or not (r.owner_id = auth.uid() or public.is_admin()) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then
    raise exception 'NOTES_TOO_LONG' using errcode = '22023';
  end if;
  target := case
    when p_decision = 'confirm' and r.status = 'pending_approval' then 'confirmed'
    when p_decision = 'reject' and r.status = 'pending_approval' then 'rejected'
    when p_decision = 'cancel' and r.status = 'confirmed' then 'cancelled'
  end;
  if target is null then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  transfer := r.owner_respond_by is not null;
  if transfer and target in ('rejected', 'cancelled') and reason is null then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  if transfer and target = 'cancelled' and now() > lower(r.stay) - interval '2 hours' then
    raise exception 'TOO_LATE_TO_CANCEL' using errcode = '23514';
  end if;
  update public.bookings set status = target, owner_note = coalesce(reason, owner_note) where id = r.id;
  insert into public.notifications (phone, type, channel, payload)
  select g.phone, 'booking_' || target::text, 'sms',
         jsonb_build_object('reference', r.reference, 'token', r.tracking_token)
         || case when transfer and reason is not null and target <> 'confirmed' then jsonb_build_object('reason', reason) else '{}'::jsonb end
  from public.booking_guests g where g.booking_id = r.id;
  if target in ('rejected', 'cancelled') then
    -- A transfer still under review is refunded when the admin confirms it (admin_confirm_transfer).
    perform public.refund_remaining(public.paid_payment_of('booking', r.id),
                                    case when target = 'rejected' then 'owner_rejected' else 'owner_cancelled' end);
  end if;
end $$;

-- 2. Guest cancellation (as 0024). A confirmed bank-transfer booking whose transfer is still under review can be
--    cancelled too: the percentage is kept, and the refund and the owner's share wait for the admin.
create or replace function public.guest_cancel_booking(p_token text, p_confirm boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  b record;
  pid uuid;
  paid bigint;
  left_over bigint;
  days int;
  pct int;
  refund bigint;
  in_review boolean := false;
begin
  perform public.process_transfer_windows();
  select bk.*, p.owner_id into b from public.bookings bk join public.properties p on p.id = bk.property_id
  where p_token ~ '^[0-9a-f]{48}$' and bk.tracking_token = p_token for update of bk;
  if not found or b.status <> 'confirmed' or lower(b.stay) <= now() then
    raise exception 'NOT_CANCELLABLE' using errcode = '23514';
  end if;
  pid := public.paid_payment_of('booking', b.id);
  if pid is null then
    in_review := exists (select 1 from public.payments py where py.booking_id = b.id and py.gateway = 'bank_transfer'
                                                           and py.status = 'receipt_review' and not py.late);
    if not in_review then
      raise exception 'NOT_CANCELLABLE' using errcode = '23514';
    end if;
    paid := b.total;
    left_over := b.total;
  else
    select py.amount, py.amount - coalesce((select sum(r.amount) from public.refunds r where r.payment_id = py.id), 0)
    into paid, left_over from public.payments py where py.id = pid;
  end if;
  days := (lower(b.stay) at time zone 'Asia/Riyadh')::date - public.riyadh_today();
  select coalesce((
    select (x ->> 'refund_pct')::int from jsonb_array_elements(coalesce(b.cancellation_policy_snapshot, '[]'::jsonb)) x
    where (x ->> 'days_before')::int <= days order by (x ->> 'days_before')::int desc limit 1), 0) into pct;
  pct := greatest(0, least(100, pct));
  refund := least(left_over, (paid * pct) / 100);
  if coalesce(p_confirm, false) then
    update public.bookings set status = 'cancelled', cancel_refund_pct = pct where id = b.id;
    if not in_review then
      if refund > 0 then
        perform public.request_refund(pid, refund, 'guest_cancelled');
      end if;
      perform public.earn_payment(pid);
    end if;
    insert into public.notifications (user_id, type, channel, payload)
    values (b.owner_id, 'booking_cancelled_by_guest', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'booking_cancelled', 'sms', jsonb_build_object('reference', b.reference, 'token', b.tracking_token)
    from public.booking_guests g where g.booking_id = b.id;
  end if;
  return jsonb_build_object('pct', pct, 'refund', refund, 'paid', paid);
end $$;

-- 3. The admin confirms the money that arrived.
create or replace function public.admin_confirm_transfer(p_payment uuid, p_received bigint, p_reference text default null)
returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  b record;
  excess bigint;
  share bigint;
  before_check_in boolean;
  result text;
begin
  perform public.require_admin();
  select * into py from public.payments where id = p_payment for update;
  if not found or py.gateway <> 'bank_transfer' or py.status <> 'receipt_review' then
    raise exception 'NOT_IN_REVIEW' using errcode = '23514';
  end if;
  if p_received is null or p_received <= 0 then
    raise exception 'AMOUNT_INVALID' using errcode = '22023';
  end if;
  if char_length(coalesce(p_reference, '')) > 100 then
    raise exception 'REFERENCE_TOO_LONG' using errcode = '22023';
  end if;
  select bk.*, p.owner_id into b from public.bookings bk join public.properties p on p.id = bk.property_id
  where bk.id = py.booking_id for update of bk;

  begin
    update public.payments
      set amount = p_received, status = 'paid', verified_at = now(), verified_by = auth.uid(),
          gateway_payment_id = nullif(btrim(coalesce(p_reference, '')), '')
      where id = py.id;
  exception when unique_violation then
    raise exception 'REFERENCE_USED' using errcode = '23505';
  end;
  perform public.post_ledger(jsonb_build_object('is_test', py.is_test, 'entries', jsonb_build_array(
    jsonb_build_object('account', 'gateway', 'amount', -p_received, 'ref_type', 'payment', 'ref_id', py.id,
                       'memo', 'paid ' || py.reference),
    jsonb_build_object('account', 'guest_funds', 'amount', p_received, 'ref_type', 'payment', 'ref_id', py.id,
                       'memo', 'guest funds ' || py.reference))));
  update public.transfer_receipts set match_status = 'matched', reviewed_by = auth.uid(), reviewed_at = now()
  where payment_id = py.id and not superseded;
  if not py.late then
    update public.bookings set payment_status = 'paid' where id = b.id;
  end if;
  before_check_in := lower(b.stay) > now();

  <<settle>>
  begin
    -- a. Less than the booking's total: everything received goes back; a live booking is cancelled before check-in.
    if p_received < b.total then
      perform public.refund_remaining(py.id, 'underpaid');
      if not py.late and b.status in ('pending_approval', 'confirmed') and before_check_in then
        update public.bookings set status = 'cancelled' where id = b.id;
        insert into public.notifications (phone, type, channel, payload)
        select g.phone, 'booking_cancelled', 'sms',
               jsonb_build_object('reference', b.reference, 'token', b.tracking_token, 'reason', 'underpaid')
        from public.booking_guests g where g.booking_id = b.id;
        insert into public.notifications (user_id, type, channel, payload)
        values (b.owner_id, 'booking_cancelled_underpaid', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
      end if;
      result := 'underpaid';
      exit settle;
    end if;

    -- b. Nothing is owed to the owner: refund all of it.
    if py.late or b.status in ('expired', 'rejected') or (b.status = 'cancelled' and b.cancel_refund_pct is null) then
      perform public.refund_remaining(py.id, case
        when py.late or b.status = 'expired' then 'late_payment'
        when b.status = 'rejected' then 'owner_rejected'
        else 'owner_cancelled' end);
      result := 'refunded';
      exit settle;
    end if;

    excess := p_received - b.total;

    -- c. The guest cancelled while the transfer was under review.
    if b.status = 'cancelled' then
      share := (b.total * b.cancel_refund_pct) / 100;
      if share > 0 then
        perform public.request_refund(py.id, share, 'guest_cancelled');
      end if;
      if excess > 0 then
        perform public.request_refund(py.id, excess, 'overpaid');
      end if;
      perform public.earn_payment(py.id);
      result := 'guest_cancelled';
      exit settle;
    end if;

    -- d. Paid.
    if excess > 0 then
      perform public.request_refund(py.id, excess, 'overpaid');
    end if;
    if b.status = 'completed' then
      perform public.earn_payment(py.id);
    end if;
    insert into public.notifications (user_id, type, channel, payload)
    values (b.owner_id, 'booking_payment_confirmed', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
    result := 'paid';
  end settle;

  -- A refund is sent by hand to the guest's own account: ask for it once.
  if exists (select 1 from public.refunds rf where rf.payment_id = py.id and rf.status <> 'sent' and rf.customer_iban is null) then
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'refund_iban_needed', 'sms', jsonb_build_object('reference', b.reference, 'token', b.tracking_token)
    from public.booking_guests g where g.booking_id = b.id;
  end if;
  return result;
end $$;

-- 4. The admin rejects a receipt: no money arrived.
create or replace function public.admin_reject_transfer(p_payment uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  b record;
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.require_admin();
  if reason is null or char_length(reason) > 500 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  select * into py from public.payments where id = p_payment for update;
  if not found or py.gateway <> 'bank_transfer' or py.status <> 'receipt_review' then
    raise exception 'NOT_IN_REVIEW' using errcode = '23514';
  end if;
  select bk.*, p.owner_id into b from public.bookings bk join public.properties p on p.id = bk.property_id
  where bk.id = py.booking_id for update of bk;
  update public.payments set status = 'failed', gateway_note = reason, verified_by = auth.uid() where id = py.id;
  update public.transfer_receipts set match_status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
  where payment_id = py.id and not superseded;
  if not py.late then
    update public.bookings set payment_status = 'unpaid' where id = b.id;
  end if;
  if not py.late and (b.status = 'pending_approval' or (b.status = 'confirmed' and lower(b.stay) > now())) then
    update public.bookings set status = 'cancelled' where id = b.id;
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'booking_payment_rejected', 'sms',
           jsonb_build_object('reference', b.reference, 'token', b.tracking_token, 'reason', reason)
    from public.booking_guests g where g.booking_id = b.id;
    insert into public.notifications (user_id, type, channel, payload)
    values (b.owner_id, 'booking_payment_rejected', 'in_app',
            jsonb_build_object('booking_id', b.id, 'reference', b.reference, 'reason', reason));
  end if;
end $$;

-- 5. Manual refunds (as 0025) also cover bank transfers, which need the guest's IBAN first.
create or replace function public.admin_mark_manual_refund(p_refund uuid, p_bank_reference text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  ref text;
  r record;
begin
  perform public.require_admin();
  ref := public.require_reference(p_bank_reference);
  select rf.customer_iban, py.gateway into r from public.refunds rf join public.payments py on py.id = rf.payment_id
  where rf.id = p_refund and py.gateway in ('manual', 'bank_transfer') and rf.status <> 'sent';
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.gateway = 'bank_transfer' and r.customer_iban is null then
    raise exception 'IBAN_REQUIRED' using errcode = '23514';
  end if;
  update public.refunds set bank_reference = ref, created_by = coalesce(created_by, auth.uid()) where id = p_refund;
  perform public.mark_refund(p_refund, true, null, null, jsonb_build_object('bank_reference', ref, 'recorded_by', auth.uid()));
end $$;

-- 6. The guest gives the IBAN their refund goes to (the server normalises it first).
create or replace function public.guest_set_refund_iban(p_token text, p_iban text, p_name text) returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  n int;
  nm text := btrim(coalesce(p_name, ''));
begin
  if p_iban is null or p_iban !~ '^SA[0-9]{22}$' then
    raise exception 'IBAN_INVALID' using errcode = '22023';
  end if;
  if char_length(nm) not between 2 and 120 then
    raise exception 'NAME_INVALID' using errcode = '22023';
  end if;
  update public.refunds rf set customer_iban = p_iban, customer_name = nm
  from public.payments py, public.bookings b
  where p_token ~ '^[0-9a-f]{48}$' and b.tracking_token = p_token and py.booking_id = b.id
    and py.gateway = 'bank_transfer' and rf.payment_id = py.id and rf.status <> 'sent';
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'NO_REFUND_DUE' using errcode = '23514';
  end if;
  return n;
end $$;

-- 7. The guest's tracking view (as 0023) also carries the owner's window, the gateway and whether an IBAN is needed.
create or replace function public.booking_by_token(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'reference', b.reference,
    'status', b.status,
    'payment_status', b.payment_status,
    'hold_expires_at', b.hold_expires_at,
    'owner_respond_by', b.owner_respond_by,
    'booking_mode', p.booking_mode,
    'created_at', b.created_at,
    'check_in', to_char(lower(b.stay) at time zone 'Asia/Riyadh', 'YYYY-MM-DD"T"HH24:MI'),
    'check_out', to_char(upper(b.stay) at time zone 'Asia/Riyadh', 'YYYY-MM-DD"T"HH24:MI'),
    'nights', b.nights,
    'total', b.total,
    'guests_count', g.guests_count,
    'guest_name', g.name,
    'owner_note', case when b.status in ('rejected', 'cancelled') then b.owner_note end,
    'owner_phone', case when b.status in ('pending_approval', 'confirmed') then u.phone end,
    'cancellation_rules', b.cancellation_policy_snapshot,
    'payment_gateway', lp.gateway,
    'transfer_late', coalesce(lp.late, false),
    'refund_iban_needed', exists (
      select 1 from public.refunds rf join public.payments py on py.id = rf.payment_id
      where py.booking_id = b.id and py.gateway = 'bank_transfer' and rf.status <> 'sent' and rf.customer_iban is null),
    'property', jsonb_build_object('name', p.name, 'slug', p.slug, 'address', p.address, 'lat', p.lat, 'lng', p.lng,
                                   'check_in_time', p.check_in_time, 'check_out_time', p.check_out_time))
  from public.bookings b
  join public.properties p on p.id = b.property_id
  left join public.booking_guests g on g.booking_id = b.id
  left join public.users u on u.id = p.owner_id
  left join lateral (
    select py.gateway, py.late from public.payments py where py.booking_id = b.id
    order by (py.status not in ('initiated', 'failed') and not py.late) desc, (py.status not in ('initiated', 'failed')) desc,
             py.created_at desc
    limit 1) lp on true
  where p_token ~ '^[0-9a-f]{48}$' and b.tracking_token = p_token
$$;

-- 8. Grants.
do $$
begin
  revoke execute on function public.admin_confirm_transfer(uuid, bigint, text) from public, anon;
  revoke execute on function public.admin_reject_transfer(uuid, text) from public, anon;
  grant execute on function public.admin_confirm_transfer(uuid, bigint, text) to authenticated, service_role;
  grant execute on function public.admin_reject_transfer(uuid, text) to authenticated, service_role;
  revoke execute on function public.guest_set_refund_iban(text, text, text) from public;
  grant execute on function public.guest_set_refund_iban(text, text, text) to anon, authenticated, service_role;
end $$;
