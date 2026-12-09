-- 0024 refunds and earning (Phase 9A). Refunds are written here as `pending` rows; the server executes them through
-- the gateway and reports back with mark_refund (it re-reads the gateway's refunded total first, so a retry never
-- refunds twice). Paid money is earned at order completion and at stay check-out: allocations per beneficiary and the
-- «earned» ledger transaction, with the gateway fee split per the snapshot's fee bearer (stays: the owner bears it).
--
-- Ledger (as 0023):
--   earned:    guest_funds −E, fees +F', each beneficiary +net          (E = paid − refunds requested; F' = fee borne)
--   refund R:  guest_funds −R, gateway +R                               (the gateway fee is not returned)

alter table public.refunds
  add column raw jsonb,               -- the gateway's last answer; not granted to clients (0005 column grants)
  add column claimed_at timestamptz;  -- a runner is sending it (pending_refunds); stale after 2 minutes

-- 1. The paid payment of a booking or order, if any.
create or replace function public.paid_payment_of(p_purpose text, p_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select py.id from public.payments py
  where py.status in ('paid', 'partially_refunded')
    and (case when p_purpose = 'booking' then py.booking_id else py.service_order_id end) = p_id
  order by py.verified_at desc nulls last limit 1
$$;

-- 2. A refund request. Every refund row counts against the amount paid (pending and failed ones are still to be sent).
create or replace function public.request_refund(p_payment uuid, p_amount bigint, p_reason text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  taken bigint;
  rid uuid;
begin
  select * into py from public.payments where id = p_payment for update;
  if not found or py.status not in ('paid', 'partially_refunded') then
    raise exception 'NOT_REFUNDABLE' using errcode = '23514';
  end if;
  select coalesce(sum(amount), 0) into taken from public.refunds where payment_id = py.id;
  if p_amount is null or p_amount <= 0 or taken + p_amount > py.amount then
    raise exception 'REFUND_TOO_LARGE' using errcode = '23514';
  end if;
  insert into public.refunds (payment_id, amount, reason) values (py.id, p_amount, p_reason) returning id into rid;
  return rid;
end $$;

-- Refunds whatever of a paid payment is not yet refunded or requested (a no-op for unpaid targets).
create or replace function public.refund_remaining(p_payment uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  left_over bigint;
begin
  if p_payment is null then
    return;
  end if;
  select py.amount - coalesce((select sum(r.amount) from public.refunds r where r.payment_id = py.id), 0) into left_over
  from public.payments py where py.id = p_payment;
  if left_over > 0 then
    perform public.request_refund(p_payment, left_over, p_reason);
  end if;
end $$;

-- 3. What the server must send: pending and failed gateway refunds, with the card payment id (R1) and what the
--    gateway has already refunded by our records. Returned rows are claimed for 2 minutes, so two runners (a page load
--    and the admin's retry) never send the same refund; a failure report releases the claim.
create or replace function public.pending_refunds(p_payment uuid default null)
returns table (refund_id uuid, payment_id uuid, gateway text, gateway_payment_id text, card_payment_id text,
               amount bigint, payment_amount bigint, already_refunded bigint)
language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
begin
  return query
  with claimed as (
    update public.refunds r set claimed_at = now()
    where r.id in (
      select x.id from public.refunds x join public.payments py on py.id = x.payment_id
      where x.status in ('pending', 'failed') and py.gateway = 'moyasar' and (p_payment is null or py.id = p_payment)
        and (x.claimed_at is null or x.claimed_at < now() - interval '2 minutes')
      order by x.created_at
      for update of x skip locked)
    returning r.id, r.payment_id, r.amount, r.created_at
  )
  select cl.id, py.id, py.gateway::text, py.gateway_payment_id, py.raw ->> 'card_payment_id', cl.amount, py.amount,
         (select coalesce(sum(x.amount), 0)::bigint from public.refunds x where x.payment_id = py.id and x.status = 'sent')
  from claimed cl join public.payments py on py.id = cl.payment_id
  order by cl.created_at;
end $$;

-- 4. The server's report on one refund. Idempotent: a refund already sent is left alone.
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
    update public.bookings set payment_status = new_status::text where id = py.booking_id
    returning reference, tracking_token into target_ref, target_token;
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

-- 5. Earning. Idempotent (allocations exist → done). E = paid − refunds requested.
--    Stays: the owner earns E and bears the fee (up to E).
--    Orders: owner = floor(price · owner_pct), platform = floor(price · platform_pct), provider = the rest (incl. the
--    delivery fee); the fee is split between owner and provider per fee_bearer (proportional by default, or fixed
--    owner_pct in basis points), the owner's part floored; the platform bears none.
create or replace function public.earn_payment(p_payment uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  o record;
  e bigint;
  f bigint;
  owner_id uuid;
  owner_amt bigint;
  platform_amt bigint;
  provider_amt bigint;
  owner_fee bigint;
  provider_fee bigint;
  fb jsonb;
  lines jsonb;
  memo text;
begin
  select * into py from public.payments where id = p_payment for update;
  if not found or py.status not in ('paid', 'partially_refunded')
     or exists (select 1 from public.payment_allocations a where a.payment_id = py.id) then
    return;
  end if;
  e := py.amount - coalesce((select sum(r.amount) from public.refunds r where r.payment_id = py.id), 0);
  if e <= 0 then
    return;
  end if;
  f := least(py.fee_amount, e);
  memo := 'earned ' || py.reference;
  lines := jsonb_build_array(jsonb_build_object('account', 'guest_funds', 'amount', -e, 'ref_type', 'payment', 'ref_id', py.id, 'memo', memo));
  if f > 0 then
    lines := lines || jsonb_build_object('account', 'fees', 'amount', f, 'ref_type', 'payment', 'ref_id', py.id, 'memo', memo);
  end if;

  if py.booking_id is not null then
    select p.owner_id into owner_id from public.bookings b join public.properties p on p.id = b.property_id where b.id = py.booking_id;
    insert into public.payment_allocations (payment_id, beneficiary_type, beneficiary_id, gross, fee_share, net)
    values (py.id, 'owner', owner_id, e, f, e - f);
    if e - f > 0 then
      lines := lines || jsonb_build_object('account', 'owner:' || owner_id, 'amount', e - f, 'ref_type', 'payment', 'ref_id', py.id, 'memo', memo);
    end if;
  else
    select so.*, p.owner_id as prop_owner into o
    from public.service_orders so join public.properties p on p.id = so.property_id where so.id = py.service_order_id;
    owner_id := o.prop_owner;
    owner_amt := least(e, (o.price * (o.commission_snapshot ->> 'owner_pct')::bigint) / 10000);
    platform_amt := least(e - owner_amt, (o.price * (o.commission_snapshot ->> 'platform_pct')::bigint) / 10000);
    provider_amt := e - owner_amt - platform_amt;
    fb := coalesce(o.commission_snapshot -> 'fee_bearer', '{"mode": "proportional"}'::jsonb);
    if fb ->> 'mode' = 'fixed' then
      owner_fee := (f * coalesce((fb ->> 'owner_pct')::bigint, 0)) / 10000;
    elsif owner_amt + provider_amt > 0 then
      owner_fee := (f * owner_amt) / (owner_amt + provider_amt);
    else
      owner_fee := 0;
    end if;
    owner_fee := least(owner_fee, owner_amt);
    provider_fee := f - owner_fee;
    if owner_amt > 0 then
      insert into public.payment_allocations (payment_id, beneficiary_type, beneficiary_id, gross, fee_share, net)
      values (py.id, 'owner', owner_id, owner_amt, owner_fee, owner_amt - owner_fee);
      if owner_amt - owner_fee <> 0 then
        lines := lines || jsonb_build_object('account', 'owner:' || owner_id, 'amount', owner_amt - owner_fee, 'ref_type', 'payment', 'ref_id', py.id, 'memo', memo);
      end if;
    end if;
    insert into public.payment_allocations (payment_id, beneficiary_type, beneficiary_id, gross, fee_share, net)
    values (py.id, 'provider', o.provider_id, provider_amt, provider_fee, provider_amt - provider_fee);
    if provider_amt - provider_fee <> 0 then
      lines := lines || jsonb_build_object('account', 'provider:' || o.provider_id, 'amount', provider_amt - provider_fee, 'ref_type', 'payment', 'ref_id', py.id, 'memo', memo);
    end if;
    if platform_amt > 0 then
      insert into public.payment_allocations (payment_id, beneficiary_type, beneficiary_id, gross, fee_share, net)
      values (py.id, 'platform', null, platform_amt, 0, platform_amt);
      lines := lines || jsonb_build_object('account', 'platform', 'amount', platform_amt, 'ref_type', 'payment', 'ref_id', py.id, 'memo', memo);
    end if;
  end if;
  perform public.post_ledger(jsonb_build_object('entries', lines, 'is_test', py.is_test));
end $$;

-- 6. Stays end: confirmed bookings past check-out complete, and their paid money is earned. Run by cron and by
--    expire_stale_bookings.
create or replace function public.complete_finished_stays() returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in update public.bookings set status = 'completed' where status = 'confirmed' and upper(stay) < now() returning id loop
    perform public.earn_payment(public.paid_payment_of('booking', r.id));
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('jolt-complete-stays', '*/15 * * * *', 'select public.complete_finished_stays()');
  end if;
end $$;

-- 7. Expiry (as 0015): a paid request the owner never answered is refunded in full; finished stays go through
--    complete_finished_stays so they are earned.
create or replace function public.expire_stale_bookings() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  r record;
  n int := 0;
begin
  for r in update public.bookings set status = 'expired'
           where status in ('pending_payment', 'pending_approval') and hold_expires_at < now()
           returning id, reference, tracking_token loop
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'booking_expired', 'sms', jsonb_build_object('reference', r.reference, 'token', r.tracking_token)
    from public.booking_guests g where g.booking_id = r.id;
    perform public.refund_remaining(public.paid_payment_of('booking', r.id), 'approval_expired');
    n := n + 1;
  end loop;
  return n + public.complete_finished_stays();
end $$;

-- 8. Owner decisions (as 0015): rejecting or cancelling a paid booking refunds it in full.
create or replace function public.owner_decide_booking(p_booking uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  target public.booking_status;
begin
  perform public.expire_stale_bookings();
  select b.id, b.status, b.reference, b.tracking_token, p.owner_id into r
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
  update public.bookings set status = target, owner_note = coalesce(nullif(btrim(p_note), ''), owner_note) where id = r.id;
  insert into public.notifications (phone, type, channel, payload)
  select g.phone, 'booking_' || target::text, 'sms', jsonb_build_object('reference', r.reference, 'token', r.tracking_token)
  from public.booking_guests g where g.booking_id = r.id;
  if target in ('rejected', 'cancelled') then
    perform public.refund_remaining(public.paid_payment_of('booking', r.id),
                                    case when target = 'rejected' then 'owner_rejected' else 'owner_cancelled' end);
  end if;
end $$;

-- 9. Guest cancellation of a paid, confirmed booking before check-in (R6). The refund follows the policy snapshot: the
--    first rule, by descending days_before, whose days_before ≤ the Riyadh days left before check-in; its percentage
--    of the amount paid is refunded and the rest is earned by the owner at once. p_confirm false is a preview.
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
begin
  select bk.*, p.owner_id into b from public.bookings bk join public.properties p on p.id = bk.property_id
  where p_token ~ '^[0-9a-f]{48}$' and bk.tracking_token = p_token for update of bk;
  if not found or b.status <> 'confirmed' or lower(b.stay) <= now() then
    raise exception 'NOT_CANCELLABLE' using errcode = '23514';
  end if;
  pid := public.paid_payment_of('booking', b.id);
  if pid is null then
    raise exception 'NOT_CANCELLABLE' using errcode = '23514';
  end if;
  select py.amount, py.amount - coalesce((select sum(r.amount) from public.refunds r where r.payment_id = py.id), 0)
  into paid, left_over from public.payments py where py.id = pid;
  days := (lower(b.stay) at time zone 'Asia/Riyadh')::date - public.riyadh_today();
  select coalesce((
    select (x ->> 'refund_pct')::int from jsonb_array_elements(coalesce(b.cancellation_policy_snapshot, '[]'::jsonb)) x
    where (x ->> 'days_before')::int <= days order by (x ->> 'days_before')::int desc limit 1), 0) into pct;
  pct := greatest(0, least(100, pct));
  refund := least(left_over, (paid * pct) / 100);
  if coalesce(p_confirm, false) then
    update public.bookings set status = 'cancelled' where id = b.id;
    if refund > 0 then
      perform public.request_refund(pid, refund, 'guest_cancelled');
    end if;
    perform public.earn_payment(pid);
    insert into public.notifications (user_id, type, channel, payload)
    values (b.owner_id, 'booking_cancelled_by_guest', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'booking_cancelled', 'sms', jsonb_build_object('reference', b.reference, 'token', b.tracking_token)
    from public.booking_guests g where g.booking_id = b.id;
  end if;
  return jsonb_build_object('pct', pct, 'refund', refund, 'paid', paid);
end $$;

-- 10. Orders: completion earns paid online orders (the commission row as before; no cash-receivable lines).
create or replace function public.finish_order(p_order uuid, p_auto boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o record;
  owner_id uuid;
  provider_user uuid;
  snap jsonb;
  owner_amt bigint;
  platform_amt bigint;
  lines jsonb := '[]'::jsonb;
begin
  perform set_config('jolt.order_rpc', 'on', true);
  update public.service_orders set status = 'completed', completed_at = now(), auto_completed = p_auto
  where id = p_order returning * into o;
  insert into public.notifications (phone, type, channel, payload)
  values (o.guest_phone, 'service_order_completed', 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));

  snap := o.commission_snapshot;
  owner_amt := (o.price * (snap ->> 'owner_pct')::bigint) / 10000;
  platform_amt := (o.price * (snap ->> 'platform_pct')::bigint) / 10000;
  select p.owner_id into owner_id from public.properties p where p.id = o.property_id;
  insert into public.commissions (service_order_id, property_id, provider_id, rule_snapshot, base_amount, provider_amount,
                                  owner_amount, platform_amount, is_test)
  values (o.id, o.property_id, o.provider_id, snap, o.price, o.price - owner_amt - platform_amt, owner_amt, platform_amt, o.is_test);
  if o.payment_method = 'online' then
    perform public.earn_payment(public.paid_payment_of('service_order', o.id));
  elsif owner_amt + platform_amt > 0 then
    lines := lines || jsonb_build_object('account', 'cash_receivable:' || o.provider_id, 'amount', -(owner_amt + platform_amt),
                                         'ref_type', 'service_order', 'ref_id', o.id, 'memo', 'cash order ' || o.reference);
    if owner_amt > 0 then
      lines := lines || jsonb_build_object('account', 'owner:' || owner_id, 'amount', owner_amt,
                                           'ref_type', 'service_order', 'ref_id', o.id, 'memo', 'owner share ' || o.reference);
    end if;
    if platform_amt > 0 then
      lines := lines || jsonb_build_object('account', 'platform', 'amount', platform_amt,
                                           'ref_type', 'service_order', 'ref_id', o.id, 'memo', 'platform share ' || o.reference);
    end if;
    perform public.post_ledger(jsonb_build_object('entries', lines, 'is_test', o.is_test));
  end if;
  insert into public.notifications (user_id, type, channel, payload)
  values (owner_id, 'service_order_completed', 'in_app', jsonb_build_object('order_id', o.id, 'reference', o.reference));
  if p_auto then
    select sp.user_id into provider_user from public.service_providers sp where sp.id = o.provider_id;
    insert into public.notifications (user_id, type, channel, payload)
    values (provider_user, 'service_order_auto_completed', 'in_app', jsonb_build_object('order_id', o.id, 'reference', o.reference));
  end if;
end $$;

-- 11. The provider's moves (as 0022): rejecting a paid order refunds it in full.
create or replace function public.provider_order_action(p_order uuid, p_action text, p_note text default null) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  o record;
  note text := nullif(btrim(coalesce(p_note, '')), '');
  target public.order_status;
begin
  select * into o from public.service_orders where id = p_order for update;
  if not found or not public.is_provider_user(o.provider_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if char_length(coalesce(note, '')) > 300 then
    raise exception 'NOTE_TOO_LONG' using errcode = '22023';
  end if;
  target := case
    when p_action = 'accept' and o.status = 'awaiting_provider' then 'accepted'
    when p_action = 'reject' and o.status = 'awaiting_provider' then 'rejected'
    when p_action = 'on_the_way' and o.status = 'accepted' then 'on_the_way'
    when p_action = 'arrived' and o.status = 'on_the_way' then 'arrived'
    when p_action = 'complete' and o.status = 'arrived' then 'completed'
  end::public.order_status;
  if target is null then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  if o.status = 'awaiting_provider' and o.respond_by < now() then
    perform public.expire_stale_orders();
    return 'EXPIRED';
  end if;
  if target = 'completed' then
    perform public.finish_order(o.id, false);
    return null;
  end if;

  perform set_config('jolt.order_rpc', 'on', true);
  update public.service_orders set
    status = target,
    accepted_at = case when target = 'accepted' then now() else accepted_at end,
    on_the_way_at = case when target = 'on_the_way' then now() else on_the_way_at end,
    arrived_at = case when target = 'arrived' then now() else arrived_at end
  where id = o.id;
  if target = 'rejected' then
    if note is not null then
      insert into public.order_messages (order_id, sender, body) values (o.id, 'provider', note);
    end if;
    perform public.refund_remaining(public.paid_payment_of('service_order', o.id), 'provider_rejected');
  end if;
  insert into public.notifications (phone, type, channel, payload)
  values (o.guest_phone, 'service_order_' || target::text, 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));
  return null;
end $$;

-- 12. Order expiry (as 0023): a paid order the provider never answered is refunded in full.
create or replace function public.expire_stale_orders() returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  n int := 0;
  unpaid int;
begin
  perform set_config('jolt.order_rpc', 'on', true);
  update public.service_orders set status = 'expired' where status = 'pending_payment' and pay_by < now();
  get diagnostics unpaid = row_count;
  for r in update public.service_orders set status = 'expired'
           where status = 'awaiting_provider' and respond_by < now()
           returning id, reference, tracking_token, guest_phone, provider_id loop
    insert into public.notifications (phone, type, channel, payload)
    values (r.guest_phone, 'service_order_expired', 'sms', jsonb_build_object('reference', r.reference, 'token', r.tracking_token));
    insert into public.notifications (user_id, type, channel, payload)
    select sp.user_id, 'service_order_expired', 'in_app', jsonb_build_object('order_id', r.id, 'reference', r.reference)
    from public.service_providers sp where sp.id = r.provider_id;
    perform public.refund_remaining(public.paid_payment_of('service_order', r.id), 'provider_no_answer');
    n := n + 1;
  end loop;
  return n + unpaid;
end $$;

-- 13. Grants.
do $$
declare f text;
begin
  foreach f in array array[
    'public.paid_payment_of(text, uuid)', 'public.request_refund(uuid, bigint, text)', 'public.refund_remaining(uuid, text)',
    'public.pending_refunds(uuid)', 'public.mark_refund(uuid, boolean, text, bigint, jsonb)', 'public.earn_payment(uuid)',
    'public.complete_finished_stays()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  execute 'revoke execute on function public.guest_cancel_booking(text, boolean) from public';
  execute 'grant execute on function public.guest_cancel_booking(text, boolean) to anon, authenticated, service_role';
end $$;
