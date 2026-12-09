-- 0020 service orders: guests order a chalet's extra services (in-chalet QR with OTP, or from their booking link),
-- the provider answers within 15 minutes and walks the order to completion; completion writes the commission
-- from the snapshot taken at creation and posts the ledger. Cash only until online payments (Phase 9).
-- Every write goes through the SECURITY DEFINER functions below: providers lose direct UPDATE on orders and
-- direct INSERT on messages, so a status can never move without its side effects.

-- 1. Providers no longer write orders or messages directly; the RPCs below replace the field guard.
drop policy orders_provider_update on public.service_orders;
drop policy messages_provider_insert on public.order_messages;
drop trigger service_orders_guard on public.service_orders;
drop function public.guard_order_provider_fields();

-- Defence in depth: only the order RPCs below (which set jolt.order_rpc for their transaction) and trusted callers
-- (service role, admins) change an order, so a future SECURITY DEFINER function cannot move one by accident.
create or replace function public.guard_service_orders() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_trusted_caller() or current_setting('jolt.order_rpc', true) = 'on' then
    return new;
  end if;
  raise exception 'ORDER_RPC_ONLY' using errcode = '42501';
end $$;
create trigger service_orders_guard before update on public.service_orders
  for each row execute function public.guard_service_orders();
revoke execute on function public.guard_service_orders() from public, anon, authenticated;

-- 2. Is the service available at this moment (Riyadh time)? A closed exception date wins, an open one covering the
-- time allows, no weekly rows means always available, otherwise a weekly row must cover the weekday and time.
create or replace function public.service_available_at(p_service uuid, p_at timestamptz) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  d date := (p_at at time zone 'Asia/Riyadh')::date;
  t time := (p_at at time zone 'Asia/Riyadh')::time;
  wd int := extract(dow from (p_at at time zone 'Asia/Riyadh'))::int;
begin
  if exists (select 1 from public.service_availability where service_id = p_service and exception_date = d and not available) then
    return false;
  end if;
  if exists (select 1 from public.service_availability where service_id = p_service and exception_date = d and available
             and t between start_time and end_time) then
    return true;
  end if;
  if not exists (select 1 from public.service_availability where service_id = p_service and exception_date is null) then
    return true;
  end if;
  return exists (select 1 from public.service_availability where service_id = p_service and exception_date is null and available
                 and wd = any (weekdays) and t between start_time and end_time);
end $$;

-- 3. The rule that applies to a service: the most specific active one in effect, then the latest.
create or replace function public.commission_rule_for(p_service uuid) returns public.commission_rules
language sql stable security definer set search_path = public as $$
  select r.*
  from public.services s
  join public.commission_rules r on r.active and r.effective_from <= now()
   and (r.scope = 'global'
        or (r.scope = 'provider' and r.scope_id = s.provider_id::text)
        or (r.scope = 'service' and r.scope_id = s.id::text)
        or (r.scope = 'category' and r.scope_id = s.category_id::text))
  where s.id = p_service
  order by case r.scope when 'provider' then 1 when 'service' then 2 when 'category' then 3 else 4 end, r.effective_from desc
  limit 1
$$;

-- 4. Is the marketplace open on this chalet (flag, active chalet, premium owner)?
create or replace function public.services_open_at(p_property uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.flag('services_marketplace') and exists (
    select 1 from public.properties p
    where p.id = p_property and p.status = 'active' and public.owner_is_premium_internal(p.owner_id))
$$;

-- 5. What a guest may order on a chalet: enabled by the owner, active, from an approved provider covering the
-- chalet's city, under a reviewed commission rule. No provider identity.
create or replace function public.guest_services(p_property uuid)
returns table (service_id uuid, category_id int, category_name text, name text, description text, price bigint,
               rental_duration_minutes int, delivery_fee bigint, travel_minutes int, images text[],
               accepts_cash boolean, accepts_online boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.category_id, cat.name_ar, s.name, s.description, s.price, s.rental_duration_minutes, pc.delivery_fee,
         pc.travel_minutes,
         coalesce((select array_agg(i.path order by i.sort_order, i.id) from public.service_images i where i.service_id = s.id), '{}'),
         sp.accepts_cash, sp.accepts_online
  from public.properties p
  join public.property_services ps on ps.property_id = p.id and ps.enabled
  join public.services s on s.id = ps.service_id and s.status = 'active' and s.active
  join public.service_providers sp on sp.id = s.provider_id and sp.status = 'approved'
  join public.provider_coverage pc on pc.provider_id = sp.id and pc.city_id = p.city_id
  join public.service_categories cat on cat.id = s.category_id
  where p.id = p_property and public.services_open_at(p.id)
    and coalesce((public.commission_rule_for(s.id)).needs_review, true) = false
  order by cat.sort_order, s.name
$$;

-- 6. Everything an order needs, checked in order; raises the first broken rule.
create or replace function public.order_context(p_property uuid, p_service uuid, p_at timestamptz, p_method text,
                                                p_phone text, p_notes text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g record;
  r public.commission_rules;
begin
  if not public.services_open_at(p_property) then
    raise exception 'SERVICES_CLOSED' using errcode = '23514';
  end if;
  select s.price, pc.delivery_fee, pc.travel_minutes, sp.accepts_cash, s.provider_id into g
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
    raise exception 'ONLINE_UNAVAILABLE' using errcode = '23514';
  end if;
  if p_method is distinct from 'cash' then
    raise exception 'METHOD_INVALID' using errcode = '22023';
  end if;
  if not g.accepts_cash then
    raise exception 'CASH_NOT_ACCEPTED' using errcode = '23514';
  end if;
  if p_at is null or p_at < now() - interval '5 minutes' or p_at > now() + interval '14 days' then
    raise exception 'TIME_INVALID' using errcode = '22023';
  end if;
  if not public.service_available_at(p_service, p_at) then
    raise exception 'NOT_AVAILABLE_AT_TIME' using errcode = '23514';
  end if;
  if (select count(*) from public.service_orders where guest_phone = p_phone and status = 'awaiting_provider') >= 3 then
    raise exception 'TOO_MANY_ORDERS' using errcode = '23514';
  end if;
  if char_length(coalesce(p_notes, '')) > 300 then
    raise exception 'NOTES_TOO_LONG' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'provider_id', g.provider_id,
    'price', g.price, 'delivery_fee', g.delivery_fee, 'travel_minutes', g.travel_minutes,
    'snapshot', jsonb_build_object('rule_id', r.id, 'scope', r.scope, 'scope_id', r.scope_id, 'provider_pct', r.provider_pct,
                                   'owner_pct', r.owner_pct, 'platform_pct', r.platform_pct, 'fee_bearer', r.fee_bearer));
end $$;

-- 7. Inserts the order from a checked context, the guest's note as the first message, and the notifications.
create or replace function public.insert_order(ctx jsonb, p_property uuid, p_service uuid, p_booking uuid, p_at timestamptz,
                                               p_name text, p_phone text, p_notes text)
returns table (id uuid, reference text, tracking_token text)
language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare
  o record;
  note text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  insert into public.service_orders (booking_id, property_id, service_id, provider_id, guest_name, guest_phone, scheduled_at,
                                     price, delivery_fee, total, payment_method, status, respond_by, eta_minutes, commission_snapshot)
  values (p_booking, p_property, p_service, (ctx ->> 'provider_id')::uuid, btrim(p_name), p_phone, p_at,
          (ctx ->> 'price')::bigint, (ctx ->> 'delivery_fee')::bigint, (ctx ->> 'price')::bigint + (ctx ->> 'delivery_fee')::bigint,
          'cash', 'awaiting_provider', now() + interval '15 minutes', (ctx ->> 'travel_minutes')::int, ctx -> 'snapshot')
  returning service_orders.id, service_orders.reference, service_orders.tracking_token into o;
  if note is not null then
    insert into public.order_messages (order_id, sender, body) values (o.id, 'guest', note);
  end if;
  insert into public.notifications (user_id, type, channel, payload)
  select sp.user_id, 'service_order_new', 'in_app', jsonb_build_object('order_id', o.id, 'reference', o.reference)
  from public.service_providers sp where sp.id = (ctx ->> 'provider_id')::uuid;
  insert into public.notifications (phone, type, channel, payload)
  values (p_phone, 'service_order_received', 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));
  return query select o.id, o.reference, o.tracking_token;
end $$;

-- 8. The in-chalet QR path: any guest, with name, phone and OTP. OTP failures are returned so attempts are kept.
create or replace function public.create_service_order_qr(p_property uuid, p_service uuid, p_at timestamptz, p_method text,
                                                          p_name text, p_phone text, p_code text, p_notes text)
returns table (reference text, tracking_token text, error text)
language plpgsql volatile security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  ctx jsonb;
  verdict text;
  o record;
begin
  perform public.check_guest(p_name, p_phone, 1, null, null);
  ctx := public.order_context(p_property, p_service, p_at, p_method, p_phone, p_notes);
  verdict := public.check_otp(p_phone, p_code);
  if verdict <> 'ok' then
    return query select null::text, null::text, 'OTP_' || upper(verdict);
    return;
  end if;
  select * into o from public.insert_order(ctx, p_property, p_service, null, p_at, p_name, p_phone, p_notes);
  return query select o.reference, o.tracking_token, null::text;
end $$;

-- 9. From the booking link: the token proves the guest; the booking must be confirmed and the time within the stay.
create or replace function public.create_service_order_booking(p_booking_token text, p_service uuid, p_at timestamptz,
                                                               p_method text, p_notes text)
returns table (reference text, tracking_token text)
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
  ctx := public.order_context(b.property_id, p_service, p_at, p_method, b.phone, p_notes);
  if not (p_at <@ b.stay) then
    raise exception 'TIME_INVALID' using errcode = '22023';
  end if;
  select * into o from public.insert_order(ctx, b.property_id, p_service, b.id, p_at, b.name, b.phone, p_notes);
  return query select o.reference, o.tracking_token;
end $$;

-- 10. Expiry: unanswered orders past respond_by. Notifies the guest (sms) and the provider (in-app) once.
create or replace function public.expire_stale_orders() returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  n int;
begin
  perform set_config('jolt.order_rpc', 'on', true);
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
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('jolt-expire-orders', '* * * * *', 'select public.expire_stale_orders()');
  end if;
end $$;

-- Lazy expiry for signed-in pages (the provider inbox), in case the cron job is late or absent.
create or replace function public.expire_my_orders() returns int
language sql volatile security definer set search_path = public as $$
  select public.expire_stale_orders()
$$;

-- 11. The guest's view of one order by its token. The provider's phone appears only while the order is under way.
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
    'respond_by', o.respond_by, 'accepted_at', o.accepted_at, 'on_the_way_at', o.on_the_way_at, 'arrived_at', o.arrived_at,
    'completed_at', o.completed_at, 'eta_minutes', o.eta_minutes, 'price', o.price, 'delivery_fee', o.delivery_fee,
    'total', o.total, 'payment_method', o.payment_method, 'guest_name', o.guest_name,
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

-- 12. A booking's orders, for its tracking page.
create or replace function public.booking_orders(p_booking_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('reference', o.reference, 'tracking_token', o.tracking_token, 'service_name', s.name,
                                               'status', o.status, 'scheduled_at', o.scheduled_at, 'total', o.total)
                            order by o.scheduled_at), '[]'::jsonb)
  from public.bookings b
  join public.service_orders o on o.booking_id = b.id
  join public.services s on s.id = o.service_id
  where p_booking_token ~ '^[0-9a-f]{48}$' and b.tracking_token = p_booking_token
$$;

-- 13. Messages. Open orders only, 1–1000 characters, at most 30 per side per hour.
create or replace function public.post_order_message(p_order uuid, p_sender text, p_body text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  body text := btrim(coalesce(p_body, ''));
  st public.order_status;
begin
  if char_length(body) not between 1 and 1000 then
    raise exception 'MESSAGE_INVALID' using errcode = '22023';
  end if;
  select status into st from public.service_orders where id = p_order;
  if st not in ('awaiting_provider', 'accepted', 'on_the_way', 'arrived') then
    raise exception 'ORDER_CLOSED' using errcode = '23514';
  end if;
  if (select count(*) from public.order_messages
      where order_id = p_order and sender = p_sender and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'MESSAGE_RATE_LIMIT' using errcode = '23514';
  end if;
  insert into public.order_messages (order_id, sender, body) values (p_order, p_sender, body);
end $$;

create or replace function public.guest_send_message(p_token text, p_body text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  oid uuid;
begin
  select id into oid from public.service_orders where p_token ~ '^[0-9a-f]{48}$' and tracking_token = p_token;
  if oid is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.post_order_message(oid, 'guest', p_body);
end $$;

create or replace function public.provider_send_message(p_order uuid, p_body text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not exists (select 1 from public.service_orders where id = p_order and public.is_provider_user(provider_id)) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.post_order_message(p_order, 'provider', p_body);
end $$;

-- 14. The provider's moves. Returns 'EXPIRED' (instead of raising, so the expiry is kept) when the 15 minutes ran out.
-- complete: commission from the snapshot (base = price; delivery fee stays with the provider; owner and platform
-- shares are floored, the provider takes the remainder) and, for cash, the provider owes the owner and platform shares.
create or replace function public.provider_order_action(p_order uuid, p_action text, p_note text default null) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  o record;
  owner_id uuid;
  note text := nullif(btrim(coalesce(p_note, '')), '');
  target public.order_status;
  snap jsonb;
  owner_amt bigint;
  platform_amt bigint;
  lines jsonb := '[]'::jsonb;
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

  perform set_config('jolt.order_rpc', 'on', true);

  update public.service_orders set
    status = target,
    accepted_at = case when target = 'accepted' then now() else accepted_at end,
    on_the_way_at = case when target = 'on_the_way' then now() else on_the_way_at end,
    arrived_at = case when target = 'arrived' then now() else arrived_at end,
    completed_at = case when target = 'completed' then now() else completed_at end
  where id = o.id;
  if target = 'rejected' and note is not null then
    insert into public.order_messages (order_id, sender, body) values (o.id, 'provider', note);
  end if;
  insert into public.notifications (phone, type, channel, payload)
  values (o.guest_phone, 'service_order_' || target::text, 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));

  if target = 'completed' then
    snap := o.commission_snapshot;
    owner_amt := (o.price * (snap ->> 'owner_pct')::bigint) / 10000;
    platform_amt := (o.price * (snap ->> 'platform_pct')::bigint) / 10000;
    select p.owner_id into owner_id from public.properties p where p.id = o.property_id;
    insert into public.commissions (service_order_id, property_id, provider_id, rule_snapshot, base_amount, provider_amount,
                                    owner_amount, platform_amount, is_test)
    values (o.id, o.property_id, o.provider_id, snap, o.price, o.price - owner_amt - platform_amt, owner_amt, platform_amt, o.is_test);
    if owner_amt + platform_amt > 0 then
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
  end if;
  return null;
end $$;

-- 15. The owner's view, now with the timings and their share once completed. Still no provider identity.
drop view public.owner_service_orders;
create view public.owner_service_orders as
select
  o.id, o.reference, o.booking_id, o.property_id, o.service_id, s.name as service_name, o.guest_name, o.guest_phone,
  o.scheduled_at, o.price, o.delivery_fee, o.total, o.payment_method, o.status, o.eta_minutes, o.respond_by,
  o.accepted_at, o.on_the_way_at, o.arrived_at, o.completed_at, o.commission_snapshot, cm.owner_amount, o.created_at
from public.service_orders o
join public.services s on s.id = o.service_id
left join public.commissions cm on cm.service_order_id = o.id
where public.owns_property(o.property_id) or public.is_admin();
revoke all on public.owner_service_orders from anon, authenticated;
grant select on public.owner_service_orders to authenticated, service_role;
comment on view public.owner_service_orders is
  'Intentionally runs with the owner''s rights: owners see orders on their properties without provider identity; filters by owns_property()/is_admin().';

-- 16. Grants.
do $$
declare f text;
begin
  foreach f in array array[
    'public.service_available_at(uuid, timestamptz)', 'public.commission_rule_for(uuid)', 'public.services_open_at(uuid)',
    'public.order_context(uuid, uuid, timestamptz, text, text, text)',
    'public.insert_order(jsonb, uuid, uuid, uuid, timestamptz, text, text, text)',
    'public.expire_stale_orders()', 'public.post_order_message(uuid, text, text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array[
    'public.guest_services(uuid)', 'public.create_service_order_qr(uuid, uuid, timestamptz, text, text, text, text, text)',
    'public.create_service_order_booking(text, uuid, timestamptz, text, text)', 'public.order_by_token(text)',
    'public.booking_orders(text)', 'public.guest_send_message(text, text)'] loop
    execute format('revoke execute on function %s from public', f);
    execute format('grant execute on function %s to anon, authenticated, service_role', f);
  end loop;
  foreach f in array array['public.provider_order_action(uuid, text, text)', 'public.provider_send_message(uuid, text)',
                           'public.expire_my_orders()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
