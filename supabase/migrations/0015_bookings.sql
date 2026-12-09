-- 0015 bookings: the guest booking request (no online payment yet), phone OTP, the public calendar, tracking by
-- token, owner decisions and manual entry, and expiry of stale holds.
--
-- Guests have no account. Every guest action is a SECURITY DEFINER function that checks everything itself and is
-- safe to call directly over REST as anon. Prices are always computed here from price_calendar; the client only
-- sends dates. OTP codes are made and hashed here; the plain code goes only to the notifications outbox, which only
-- admins and the service role can read.

-- 1. Owners: only status and note may change, and only along the allowed moves. DEFINER functions (current_user is
--    the function owner) are trusted, like the service role.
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
  if new.status is distinct from old.status and not (
       (old.status = 'pending_approval' and new.status in ('confirmed', 'rejected'))
    or (old.status = 'confirmed' and new.status = 'cancelled')) then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  return new;
end $$;

-- 2. Expiry: unanswered requests and unpaid holds expire; finished stays complete.
create or replace function public.expire_stale_bookings() returns int
language plpgsql security definer set search_path = public, extensions as $$
declare
  n int;
begin
  with e as (
    update public.bookings set status = 'expired'
    where status in ('pending_payment', 'pending_approval') and hold_expires_at < now()
    returning id, reference, tracking_token
  ), notify as (
    insert into public.notifications (phone, type, channel, payload)
    select g.phone, 'booking_expired', 'sms', jsonb_build_object('reference', e.reference, 'token', e.tracking_token)
    from e join public.booking_guests g on g.booking_id = e.id
    returning 1
  ), done as (
    update public.bookings set status = 'completed'
    where status = 'confirmed' and upper(stay) < now()
    returning 1
  )
  select (select count(*) from e) + (select count(*) from done) into n;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('jolt-expire-bookings', '*/5 * * * *', 'select public.expire_stale_bookings()');
  end if;
end $$;

-- 3. Which properties a caller may see here: active ones for everyone, their own for owners (preview).
create or replace function public.property_visible(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.properties where id = p and (status = 'active' or owner_id = auth.uid()))
$$;

create or replace function public.riyadh_today() returns date
language sql stable set search_path = public as $$
  select (now() at time zone 'Asia/Riyadh')::date
$$;

-- 4. Public calendar: price and availability only (never closed vs booked).
create or replace function public.public_calendar(p_property uuid, p_from date, p_to date)
returns table (day date, price bigint, available boolean, min_nights int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.property_visible(p_property) then
    return;
  end if;
  return query
  select c.day, c.price, not c.closed and not c.booked and c.day >= public.riyadh_today(), c.min_nights
  from public.price_calendar(p_property, p_from, p_to) c;
end $$;

-- 5. Quote: nights, server price and the stay range. Owners (manual entry) may book over their own closed days.
create or replace function public.quote_stay_internal(
  p_property uuid, p_check_in date, p_check_out date, p_period uuid, p_ignore_closed boolean)
returns table (nights int, subtotal bigint, stay tstzrange)
language plpgsql stable security definer set search_path = public as $$
declare
  prop record;
  per record;
  s tstzrange;
  n int;
  agg record;
begin
  select * into prop from public.properties where id = p_property;
  if not found or not public.property_visible(p_property) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_check_in is null or p_check_in < public.riyadh_today() then
    raise exception 'DATES_INVALID' using errcode = '23514';
  end if;

  if prop.booking_unit = 'period' then
    select * into per from public.property_periods where id = p_period and property_id = p_property;
    if not found then
      raise exception 'PERIOD_INVALID' using errcode = '23514';
    end if;
    s := tstzrange((p_check_in + per.start_time) at time zone 'Asia/Riyadh',
                   ((p_check_in + case when per.end_time <= per.start_time then 1 else 0 end) + per.end_time) at time zone 'Asia/Riyadh', '[)');
    if exists (select 1 from public.bookings b where b.property_id = p_property
                 and b.status in ('pending_payment', 'pending_approval', 'confirmed') and b.stay && s) then
      raise exception '%', case when p_ignore_closed then 'DATES_TAKEN' else 'UNAVAILABLE' end using errcode = '23514';
    end if;
    if not p_ignore_closed and (select c.closed from public.price_calendar(p_property, p_check_in, p_check_in) c) then
      raise exception 'UNAVAILABLE' using errcode = '23514';
    end if;
    return query select 0, per.price, s;
    return;
  end if;

  if p_check_out is null or p_check_out <= p_check_in then
    raise exception 'DATES_INVALID' using errcode = '23514';
  end if;
  n := p_check_out - p_check_in;
  if n > 30 then
    raise exception 'TOO_LONG' using errcode = '23514';
  end if;
  select bool_or(c.booked) as booked, bool_or(c.closed) as closed, bool_or(c.price is null) as no_price,
         sum(c.price)::bigint as total, max(c.min_nights) as min_n
    into agg from public.price_calendar(p_property, p_check_in, p_check_out - 1) c;
  if agg.booked then
    raise exception '%', case when p_ignore_closed then 'DATES_TAKEN' else 'UNAVAILABLE' end using errcode = '23514';
  end if;
  if agg.closed and not p_ignore_closed then
    raise exception 'UNAVAILABLE' using errcode = '23514';
  end if;
  if agg.no_price then
    raise exception 'NO_PRICE' using errcode = '23514';
  end if;
  if n < coalesce(agg.min_n, 1) then
    raise exception 'MIN_NIGHTS' using errcode = '23514';
  end if;
  return query select n, agg.total,
    tstzrange((p_check_in + coalesce(prop.check_in_time, time '16:00')) at time zone 'Asia/Riyadh',
              (p_check_out + coalesce(prop.check_out_time, time '12:00')) at time zone 'Asia/Riyadh', '[)');
end $$;

create or replace function public.quote_stay(p_property uuid, p_check_in date, p_check_out date, p_period uuid)
returns table (nights int, subtotal bigint, stay tstzrange)
language sql stable security definer set search_path = public as $$
  select * from public.quote_stay_internal(p_property, p_check_in, p_check_out, p_period, false)
$$;

-- 6. Phone OTP. The code never leaves the database except through the outbox.
create or replace function public.request_otp(p_phone text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  b bytea := extensions.gen_random_bytes(4);
  code text;
begin
  if p_phone is null or p_phone !~ '^05[0-9]{8}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;
  if (select count(*) from public.otp_verifications
      where phone = p_phone and created_at > now() - interval '15 minutes') >= 3 then
    raise exception 'OTP_RATE_LIMIT' using errcode = '23514';
  end if;
  code := lpad((((get_byte(b, 0)::bigint << 24) | (get_byte(b, 1) << 16) | (get_byte(b, 2) << 8) | get_byte(b, 3)) % 1000000)::text, 6, '0');
  insert into public.otp_verifications (phone, code_hash, purpose, expires_at)
  values (p_phone, extensions.crypt(code, extensions.gen_salt('bf')), 'booking', now() + interval '10 minutes');
  insert into public.notifications (phone, type, channel, payload)
  values (p_phone, 'otp', 'sms', jsonb_build_object('code', code));
end $$;

create or replace function public.check_otp(p_phone text, p_code text) returns text
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  o record;
begin
  select * into o from public.otp_verifications
  where phone = p_phone and consumed_at is null order by created_at desc limit 1 for update;
  if not found or o.expires_at < now() then
    return 'expired';
  end if;
  if o.attempts >= 5 then
    return 'locked';
  end if;
  if o.code_hash <> extensions.crypt(coalesce(p_code, ''), o.code_hash) then
    update public.otp_verifications set attempts = attempts + 1 where id = o.id;
    return 'invalid';
  end if;
  update public.otp_verifications set consumed_at = now() where id = o.id;
  return 'ok';
end $$;

-- 7. Guest details shared by the public request and owner manual entry.
create or replace function public.check_guest(p_name text, p_phone text, p_guests int, p_notes text, p_max int)
returns void language plpgsql immutable set search_path = public as $$
begin
  if p_name is null or char_length(btrim(p_name)) not between 2 and 80 then
    raise exception 'NAME_INVALID' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^05[0-9]{8}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;
  if p_guests is null or p_guests < 1 or (p_max is not null and p_guests > p_max) then
    raise exception 'GUESTS_INVALID' using errcode = '22023';
  end if;
  if char_length(coalesce(p_notes, '')) > 500 then
    raise exception 'NOTES_TOO_LONG' using errcode = '22023';
  end if;
end $$;

-- 8. The guest's booking request. OTP failures are returned (not raised) so the attempt count is kept.
create or replace function public.create_booking_request(
  p_property uuid, p_check_in date, p_check_out date, p_period uuid,
  p_name text, p_phone text, p_code text, p_guests int, p_notes text)
returns table (reference text, tracking_token text, error text)
language plpgsql volatile security definer set search_path = public, extensions as $$
#variable_conflict use_column
declare
  prop record;
  q record;
  verdict text;
  b record;
begin
  perform public.expire_stale_bookings();
  select * into prop from public.properties where id = p_property;
  if not found or prop.status <> 'active' or not prop.bookings_enabled or not public.flag('stay_bookings') then
    raise exception 'BOOKINGS_CLOSED' using errcode = '23514';
  end if;
  perform public.check_guest(p_name, p_phone, p_guests, p_notes, prop.max_guests);
  if (select count(*) from public.bookings bk join public.booking_guests g on g.booking_id = bk.id
      where g.phone = p_phone and bk.status = 'pending_approval') >= 3 then
    raise exception 'TOO_MANY_REQUESTS' using errcode = '23514';
  end if;
  verdict := public.check_otp(p_phone, p_code);
  if verdict <> 'ok' then
    return query select null::text, null::text, 'OTP_' || upper(verdict);
    return;
  end if;
  select * into q from public.quote_stay_internal(p_property, p_check_in, p_check_out, p_period, false);
  begin
    insert into public.bookings (property_id, stay, period_id, nights, subtotal, total, status, payment_status,
                                 hold_expires_at, source, cancellation_policy_snapshot)
    values (p_property, q.stay, case when prop.booking_unit = 'period' then p_period end, q.nights, q.subtotal, q.subtotal,
            'pending_approval', 'unpaid', now() + interval '24 hours', 'web',
            (select rules from public.cancellation_policies where id = prop.cancellation_policy_id))
    returning id, reference, tracking_token into b;
  exception when exclusion_violation then
    raise exception 'DATES_TAKEN' using errcode = '23514';
  end;
  insert into public.booking_guests (booking_id, name, phone, guests_count, notes)
  values (b.id, btrim(p_name), p_phone, p_guests, nullif(btrim(coalesce(p_notes, '')), ''));
  insert into public.notifications (user_id, type, channel, payload)
  values (prop.owner_id, 'booking_request', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
  insert into public.notifications (phone, type, channel, payload)
  values (p_phone, 'booking_received', 'sms', jsonb_build_object('reference', b.reference, 'token', b.tracking_token));
  return query select b.reference, b.tracking_token, null::text;
end $$;

-- 9. Tracking by token: one booking, only what the guest needs.
create or replace function public.booking_by_token(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'reference', b.reference,
    'status', b.status,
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

-- 10. Owner decisions (DEFINER because they also write the guest's notification).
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
end $$;

-- 11. Owner manual entry: confirmed at once, works in preview mode and over the owner's own closed days.
create or replace function public.owner_create_booking(
  p_property uuid, p_check_in date, p_check_out date, p_period uuid,
  p_name text, p_phone text, p_guests int, p_notes text)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare
  prop record;
  q record;
  bid uuid;
begin
  select * into prop from public.properties where id = p_property;
  if not found or not (prop.owner_id = auth.uid() or public.is_admin()) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.check_guest(p_name, p_phone, p_guests, p_notes, prop.max_guests);
  select * into q from public.quote_stay_internal(p_property, p_check_in, p_check_out, p_period, true);
  begin
    insert into public.bookings (property_id, stay, period_id, nights, subtotal, total, status, payment_status, source,
                                 cancellation_policy_snapshot)
    values (p_property, q.stay, case when prop.booking_unit = 'period' then p_period end, q.nights, q.subtotal, q.subtotal,
            'confirmed', 'unpaid', 'owner_manual',
            (select rules from public.cancellation_policies where id = prop.cancellation_policy_id))
    returning id into bid;
  exception when exclusion_violation then
    raise exception 'DATES_TAKEN' using errcode = '23514';
  end;
  insert into public.booking_guests (booking_id, name, phone, guests_count, notes)
  values (bid, btrim(p_name), p_phone, p_guests, nullif(btrim(coalesce(p_notes, '')), ''));
  return bid;
end $$;

-- 12. Grants.
do $$
declare f text;
begin
  foreach f in array array[
    'public.expire_stale_bookings()', 'public.property_visible(uuid)', 'public.riyadh_today()',
    'public.public_calendar(uuid, date, date)', 'public.quote_stay_internal(uuid, date, date, uuid, boolean)',
    'public.quote_stay(uuid, date, date, uuid)', 'public.request_otp(text)', 'public.check_otp(text, text)',
    'public.check_guest(text, text, int, text, int)',
    'public.create_booking_request(uuid, date, date, uuid, text, text, text, int, text)',
    'public.booking_by_token(text)', 'public.owner_decide_booking(uuid, text, text)',
    'public.owner_create_booking(uuid, date, date, uuid, text, text, int, text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array[
    'public.public_calendar(uuid, date, date)', 'public.quote_stay(uuid, date, date, uuid)', 'public.request_otp(text)',
    'public.create_booking_request(uuid, date, date, uuid, text, text, text, int, text)', 'public.booking_by_token(text)',
    'public.riyadh_today()'] loop
    execute format('grant execute on function %s to anon, authenticated', f);
  end loop;
  foreach f in array array['public.owner_decide_booking(uuid, text, text)',
    'public.owner_create_booking(uuid, date, date, uuid, text, text, int, text)'] loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
