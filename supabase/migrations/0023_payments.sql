-- 0023 payments core (Phase 9A): online booking and order holds, payment attempts, verified confirmation and the
-- late-payment refund. The database never calls the gateway: the server opens an attempt here, creates the hosted
-- invoice, attaches its id, and reports the gateway's own answer (fetched by id) to confirm_payment, the only path to
-- `paid`. With the online_payments flag off every flow behaves as before.
--
-- Ledger (sign convention as 0020: positive = owed to the holder or income, negative = asset or expense):
--   paid A with fee F:  gateway −(A−F), fees −F, guest_funds +A   (ref_type 'payment', ref_id = payment id)

-- 1. Orders paid online wait for payment until pay_by.
alter table public.service_orders add column pay_by timestamptz;
grant select (pay_by) on public.service_orders to authenticated;
create index service_orders_pay_by_idx on public.service_orders (pay_by) where status = 'pending_payment';
create index payments_initiated_idx on public.payments (booking_id, service_order_id) where status = 'initiated';

-- 2. The guest's booking request, now online (pending_payment, 15-minute hold, nobody notified until paid) or as
--    before (pending_approval, 24-hour hold). The server passes p_online = paymentsAvailable(); the flag is checked here.
drop function public.create_booking_request(uuid, date, date, uuid, text, text, text, int, text);
create function public.create_booking_request(
  p_property uuid, p_check_in date, p_check_out date, p_period uuid,
  p_name text, p_phone text, p_code text, p_guests int, p_notes text, p_online boolean default false)
returns table (reference text, tracking_token text, error text, payment_required boolean)
language plpgsql volatile security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  prop record;
  q record;
  verdict text;
  b record;
  online boolean := coalesce(p_online, false);
begin
  perform public.expire_stale_bookings();
  select * into prop from public.properties where id = p_property;
  if not found or prop.status <> 'active' or not prop.bookings_enabled or not public.flag('stay_bookings') then
    raise exception 'BOOKINGS_CLOSED' using errcode = '23514';
  end if;
  if online and not public.flag('online_payments') then
    raise exception 'PAYMENTS_CLOSED' using errcode = '23514';
  end if;
  perform public.check_guest(p_name, p_phone, p_guests, p_notes, prop.max_guests);
  if (select count(*) from public.bookings bk join public.booking_guests g on g.booking_id = bk.id
      where g.phone = p_phone and bk.status in ('pending_payment', 'pending_approval')) >= 3 then
    raise exception 'TOO_MANY_REQUESTS' using errcode = '23514';
  end if;
  verdict := public.check_otp(p_phone, p_code);
  if verdict <> 'ok' then
    return query select null::text, null::text, 'OTP_' || upper(verdict), false;
    return;
  end if;
  select * into q from public.quote_stay_internal(p_property, p_check_in, p_check_out, p_period, false);
  begin
    insert into public.bookings (property_id, stay, period_id, nights, subtotal, total, status, payment_status,
                                 hold_expires_at, source, cancellation_policy_snapshot)
    values (p_property, q.stay, case when prop.booking_unit = 'period' then p_period end, q.nights, q.subtotal, q.subtotal,
            case when online then 'pending_payment' else 'pending_approval' end::public.booking_status, 'unpaid',
            now() + case when online then interval '15 minutes' else interval '24 hours' end, 'web',
            (select rules from public.cancellation_policies where id = prop.cancellation_policy_id))
    returning id, reference, tracking_token into b;
  exception when exclusion_violation then
    raise exception 'DATES_TAKEN' using errcode = '23514';
  end;
  insert into public.booking_guests (booking_id, name, phone, guests_count, notes)
  values (b.id, btrim(p_name), p_phone, p_guests, nullif(btrim(coalesce(p_notes, '')), ''));
  if not online then
    insert into public.notifications (user_id, type, channel, payload)
    values (prop.owner_id, 'booking_request', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
    insert into public.notifications (phone, type, channel, payload)
    values (p_phone, 'booking_received', 'sms', jsonb_build_object('reference', b.reference, 'token', b.tracking_token));
  end if;
  return query select b.reference, b.tracking_token, null::text, online;
end $$;

-- 3. Order context: `online` is allowed when the server says payments are available (p_online_ok), the flag is on and
--    the provider accepts online payment. The method travels in the context to insert_order.
drop function public.order_context(uuid, uuid, timestamptz, text, text, text);
create function public.order_context(p_property uuid, p_service uuid, p_at timestamptz, p_method text,
                                     p_phone text, p_notes text, p_online_ok boolean) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g record;
  r public.commission_rules;
begin
  if not public.services_open_at(p_property) then
    raise exception 'SERVICES_CLOSED' using errcode = '23514';
  end if;
  select s.price, pc.delivery_fee, pc.travel_minutes, sp.accepts_cash, sp.accepts_online, s.provider_id into g
  from public.properties p
  join public.property_services ps on ps.property_id = p.id and ps.service_id = p_service and ps.enabled
  join public.services s on s.id = ps.service_id and s.status = 'active' and s.active
  join public.service_providers sp on sp.id = s.provider_id and sp.status = 'approved'
  join public.provider_coverage pc on pc.provider_id = sp.id and pc.city_id = p.city_id
  where p.id = p_property;
  if not found then
    raise exception 'SERVICE_UNAVAILABLE' using errcode = '23514';
  end if;
  r := public.commission_rule_for(p_service);
  if r.id is null or r.needs_review then
    raise exception 'NO_COMMISSION_RULE' using errcode = '23514';
  end if;
  if p_method = 'online' then
    if not (coalesce(p_online_ok, false) and public.flag('online_payments') and g.accepts_online) then
      raise exception 'ONLINE_UNAVAILABLE' using errcode = '23514';
    end if;
  elsif p_method is distinct from 'cash' then
    raise exception 'METHOD_INVALID' using errcode = '22023';
  elsif not g.accepts_cash then
    raise exception 'CASH_NOT_ACCEPTED' using errcode = '23514';
  end if;
  if p_at is null or p_at < now() - interval '5 minutes' or p_at > now() + interval '14 days' then
    raise exception 'TIME_INVALID' using errcode = '22023';
  end if;
  if not public.service_available_at(p_service, p_at) then
    raise exception 'NOT_AVAILABLE_AT_TIME' using errcode = '23514';
  end if;
  if (select count(*) from public.service_orders where guest_phone = p_phone and status in ('pending_payment', 'awaiting_provider')) >= 3 then
    raise exception 'TOO_MANY_ORDERS' using errcode = '23514';
  end if;
  if char_length(coalesce(p_notes, '')) > 300 then
    raise exception 'NOTES_TOO_LONG' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'provider_id', g.provider_id, 'method', p_method,
    'price', g.price, 'delivery_fee', g.delivery_fee, 'travel_minutes', g.travel_minutes,
    'snapshot', jsonb_build_object('rule_id', r.id, 'scope', r.scope, 'scope_id', r.scope_id, 'provider_pct', r.provider_pct,
                                   'owner_pct', r.owner_pct, 'platform_pct', r.platform_pct, 'fee_bearer', r.fee_bearer));
end $$;

-- 4. Inserts the order. Cash: awaiting the provider at once (as 0020). Online: pending_payment until pay_by, and the
--    provider and guest are notified only once it is paid (order_paid below).
create or replace function public.insert_order(ctx jsonb, p_property uuid, p_service uuid, p_booking uuid, p_at timestamptz,
                                               p_name text, p_phone text, p_notes text)
returns table (id uuid, reference text, tracking_token text)
language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare
  o record;
  note text := nullif(btrim(coalesce(p_notes, '')), '');
  online boolean := (ctx ->> 'method') = 'online';
begin
  insert into public.service_orders (booking_id, property_id, service_id, provider_id, guest_name, guest_phone, scheduled_at,
                                     price, delivery_fee, total, payment_method, status, respond_by, pay_by, eta_minutes,
                                     commission_snapshot)
  values (p_booking, p_property, p_service, (ctx ->> 'provider_id')::uuid, btrim(p_name), p_phone, p_at,
          (ctx ->> 'price')::bigint, (ctx ->> 'delivery_fee')::bigint, (ctx ->> 'price')::bigint + (ctx ->> 'delivery_fee')::bigint,
          case when online then 'online' else 'cash' end::public.payment_method,
          case when online then 'pending_payment' else 'awaiting_provider' end::public.order_status,
          case when online then null else now() + interval '15 minutes' end,
          case when online then now() + interval '15 minutes' end,
          (ctx ->> 'travel_minutes')::int, ctx -> 'snapshot')
  returning service_orders.id, service_orders.reference, service_orders.tracking_token into o;
  if note is not null then
    insert into public.order_messages (order_id, sender, body) values (o.id, 'guest', note);
  end if;
  if not online then
    insert into public.notifications (user_id, type, channel, payload)
    select sp.user_id, 'service_order_new', 'in_app', jsonb_build_object('order_id', o.id, 'reference', o.reference)
    from public.service_providers sp where sp.id = (ctx ->> 'provider_id')::uuid;
    insert into public.notifications (phone, type, channel, payload)
    values (p_phone, 'service_order_received', 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));
  end if;
  return query select o.id, o.reference, o.tracking_token;
end $$;

drop function public.create_service_order_qr(uuid, uuid, timestamptz, text, text, text, text, text);
create function public.create_service_order_qr(p_property uuid, p_service uuid, p_at timestamptz, p_method text,
                                               p_name text, p_phone text, p_code text, p_notes text,
                                               p_online_ok boolean default false)
returns table (reference text, tracking_token text, error text, payment_required boolean)
language plpgsql volatile security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  ctx jsonb;
  verdict text;
  o record;
begin
  perform public.check_guest(p_name, p_phone, 1, null, null);
  ctx := public.order_context(p_property, p_service, p_at, p_method, p_phone, p_notes, p_online_ok);
  verdict := public.check_otp(p_phone, p_code);
  if verdict <> 'ok' then
    return query select null::text, null::text, 'OTP_' || upper(verdict), false;
    return;
  end if;
  select * into o from public.insert_order(ctx, p_property, p_service, null, p_at, p_name, p_phone, p_notes);
  return query select o.reference, o.tracking_token, null::text, (ctx ->> 'method') = 'online';
end $$;

drop function public.create_service_order_booking(text, uuid, timestamptz, text, text);
create function public.create_service_order_booking(p_booking_token text, p_service uuid, p_at timestamptz,
                                                    p_method text, p_notes text, p_online_ok boolean default false)
returns table (reference text, tracking_token text, payment_required boolean)
language plpgsql volatile security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  b record;
  ctx jsonb;
  o record;
begin
  select bk.id, bk.property_id, bk.stay, g.name, g.phone into b
  from public.bookings bk join public.booking_guests g on g.booking_id = bk.id
  where p_booking_token ~ '^[0-9a-f]{48}$' and bk.tracking_token = p_booking_token and bk.status = 'confirmed';
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  ctx := public.order_context(b.property_id, p_service, p_at, p_method, b.phone, p_notes, p_online_ok);
  if not (p_at <@ b.stay) then
    raise exception 'TIME_INVALID' using errcode = '22023';
  end if;
  select * into o from public.insert_order(ctx, b.property_id, p_service, b.id, p_at, b.name, b.phone, p_notes);
  return query select o.reference, o.tracking_token, (ctx ->> 'method') = 'online';
end $$;

-- 5. Expiry: also unpaid online orders past pay_by (the provider never heard of them, so only they expire).
create or replace function public.expire_stale_orders() returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  n int;
  unpaid int;
begin
  perform set_config('jolt.order_rpc', 'on', true);
  update public.service_orders set status = 'expired' where status = 'pending_payment' and pay_by < now();
  get diagnostics unpaid = row_count;
  with e as (
    update public.service_orders set status = 'expired'
    where status = 'awaiting_provider' and respond_by < now()
    returning id, reference, tracking_token, guest_phone, provider_id
  ), guest as (
    insert into public.notifications (phone, type, channel, payload)
    select e.guest_phone, 'service_order_expired', 'sms', jsonb_build_object('reference', e.reference, 'token', e.tracking_token) from e
    returning 1
  ), provider as (
    insert into public.notifications (user_id, type, channel, payload)
    select sp.user_id, 'service_order_expired', 'in_app', jsonb_build_object('order_id', e.id, 'reference', e.reference)
    from e join public.service_providers sp on sp.id = e.provider_id
    returning 1
  )
  select count(*) into n from e;
  return n + unpaid;
end $$;

-- 6. Opening a payment attempt for a target in pending_payment within its hold. An attempt not yet attached to a
--    gateway invoice is reused; once attached, a new attempt is opened (the old invoice may still be paid later, and
--    is then refunded as late by confirm_payment).
create or replace function public.open_payment(p_purpose text, p_token text)
returns table (payment_id uuid, amount bigint, description text, reference text)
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
    (case when p_purpose = 'booking' then 'حجز ' else 'طلب خدمة ' end) || t.name || ' — ' || t.reference, t.reference;
end $$;

-- 7. The gateway's invoice id for an attempt (and whether it is a sandbox payment, which marks the target is_test).
create or replace function public.attach_gateway_payment(p_payment uuid, p_gateway_id text, p_is_test boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
begin
  select * into py from public.payments where id = p_payment for update;
  if not found or py.status <> 'initiated' then
    raise exception 'NOT_PAYABLE' using errcode = '23514';
  end if;
  if p_gateway_id is null or btrim(p_gateway_id) = '' then
    raise exception 'GATEWAY_MISMATCH' using errcode = '22023';
  end if;
  if py.gateway_payment_id is not null and py.gateway_payment_id <> p_gateway_id then
    raise exception 'GATEWAY_MISMATCH' using errcode = '23514';
  end if;
  update public.payments set gateway_payment_id = p_gateway_id, is_test = coalesce(p_is_test, false) where id = py.id;
  if coalesce(p_is_test, false) then
    if py.booking_id is not null then
      update public.bookings set is_test = true where id = py.booking_id;
    else
      perform set_config('jolt.order_rpc', 'on', true);
      update public.service_orders set is_test = true where id = py.service_order_id;
    end if;
  end if;
end $$;

-- 8. The only path to `paid`: the server reports the gateway's own answer for the attached invoice. Serialised on the
--    payment row; anything but `initiated` is a no-op, so the redirect, the callback and a page load may all race.
--    A payment whose target is no longer awaiting it (hold expired, order expired) is kept and refunded in full (R14).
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
  st := case when p_status in ('paid', 'captured') then 'paid'
             when p_status in ('failed', 'voided', 'expired') then 'failed' end;
  if st is null then
    return 'noop';
  end if;
  if st = 'failed' then
    update public.payments set status = 'failed', raw = p_raw where id = py.id;
    return 'failed';
  end if;
  if p_amount is distinct from py.amount or p_currency is distinct from 'SAR' or fee < 0 or fee > py.amount then
    raise exception 'AMOUNT_MISMATCH' using errcode = '23514';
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

  if py.booking_id is not null then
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
  insert into public.refunds (payment_id, amount, reason) values (py.id, py.amount, 'late_payment');
  return 'late_refund';
end $$;

-- 9. The guest's view of the latest payment of their booking or order, by its tracking token.
create or replace function public.payment_for_target(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'status', py.status, 'reference', py.reference, 'amount', py.amount,
    'refund_status', (select r.status from public.refunds r where r.payment_id = py.id order by r.created_at desc limit 1),
    'refunded', (select coalesce(sum(r.amount), 0) from public.refunds r where r.payment_id = py.id and r.status = 'sent'))
  from public.payments py
  where p_token ~ '^[0-9a-f]{48}$'
    and (py.booking_id = (select id from public.bookings where tracking_token = p_token)
         or py.service_order_id = (select id from public.service_orders where tracking_token = p_token))
  order by (py.status <> 'initiated' and py.status <> 'failed') desc, py.created_at desc
  limit 1
$$;

-- 10. The guest's tracking views also carry what the payment card needs: the hold, the payment state, the mode.
create or replace function public.booking_by_token(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'reference', b.reference,
    'status', b.status,
    'payment_status', b.payment_status,
    'hold_expires_at', b.hold_expires_at,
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
    'property', jsonb_build_object('name', p.name, 'slug', p.slug, 'address', p.address, 'lat', p.lat, 'lng', p.lng,
                                   'check_in_time', p.check_in_time, 'check_out_time', p.check_out_time))
  from public.bookings b
  join public.properties p on p.id = b.property_id
  left join public.booking_guests g on g.booking_id = b.id
  left join public.users u on u.id = p.owner_id
  where p_token ~ '^[0-9a-f]{48}$' and b.tracking_token = p_token
$$;

create or replace function public.order_by_token(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  j jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then
    return null;
  end if;
  perform public.expire_stale_orders();
  select jsonb_build_object(
    'reference', o.reference, 'status', o.status, 'scheduled_at', o.scheduled_at, 'created_at', o.created_at,
    'respond_by', o.respond_by, 'pay_by', o.pay_by, 'accepted_at', o.accepted_at, 'on_the_way_at', o.on_the_way_at,
    'arrived_at', o.arrived_at, 'completed_at', o.completed_at, 'eta_minutes', o.eta_minutes, 'price', o.price,
    'delivery_fee', o.delivery_fee, 'total', o.total, 'payment_method', o.payment_method, 'guest_name', o.guest_name,
    'service', jsonb_build_object('name', s.name,
      'images', coalesce((select jsonb_agg(i.path order by i.sort_order, i.id) from public.service_images i where i.service_id = s.id), '[]'::jsonb)),
    'property', jsonb_build_object('name', p.name, 'slug', p.slug),
    'booking_token', b.tracking_token,
    'provider_phone', case when o.status in ('accepted', 'on_the_way', 'arrived') then sp.contact_phone end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('sender', m.sender, 'body', m.body, 'created_at', m.created_at)
                                           order by m.created_at, m.id)
                          from public.order_messages m where m.order_id = o.id), '[]'::jsonb))
  into j
  from public.service_orders o
  join public.services s on s.id = o.service_id
  join public.properties p on p.id = o.property_id
  join public.service_providers sp on sp.id = o.provider_id
  left join public.bookings b on b.id = o.booking_id
  where o.tracking_token = p_token;
  return j;
end $$;

-- 11. Grants.
do $$
declare f text;
begin
  foreach f in array array[
    'public.order_context(uuid, uuid, timestamptz, text, text, text, boolean)',
    'public.open_payment(text, text)', 'public.attach_gateway_payment(uuid, text, boolean)',
    'public.confirm_payment(uuid, text, text, bigint, text, bigint, jsonb)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array[
    'public.create_booking_request(uuid, date, date, uuid, text, text, text, int, text, boolean)',
    'public.create_service_order_qr(uuid, uuid, timestamptz, text, text, text, text, text, boolean)',
    'public.create_service_order_booking(text, uuid, timestamptz, text, text, boolean)',
    'public.payment_for_target(text)'] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
end $$;
