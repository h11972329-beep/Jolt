-- 0016 phase 6 review fixes.

-- 1. Period chalets: a day stays bookable for guests while at least one of its periods is free (price_calendar marks
--    the whole day booked as soon as any period on it is taken, which is right for the owner's calendar only).
create or replace function public.public_calendar(p_property uuid, p_from date, p_to date)
returns table (day date, price bigint, available boolean, min_nights int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  by_period boolean;
begin
  if not public.property_visible(p_property) then
    return;
  end if;
  select booking_unit = 'period' into by_period from public.properties where id = p_property;
  return query
  select c.day, c.price,
         not c.closed and c.day >= public.riyadh_today() and case
           when not by_period then not c.booked
           else exists (
             select 1 from public.property_periods per
             where per.property_id = p_property
               and not exists (
                 select 1 from public.bookings b
                 where b.property_id = p_property
                   and b.status in ('pending_payment', 'pending_approval', 'confirmed')
                   and b.stay && tstzrange((c.day + per.start_time) at time zone 'Asia/Riyadh',
                                           ((c.day + case when per.end_time <= per.start_time then 1 else 0 end) + per.end_time)
                                             at time zone 'Asia/Riyadh', '[)')))
         end,
         c.min_nights
  from public.price_calendar(p_property, p_from, p_to) c;
end $$;

-- 2. OTP sends for one phone are serialized, so parallel calls cannot all pass the 3-per-15-minutes check.
create or replace function public.request_otp(p_phone text) returns void
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  b bytea := extensions.gen_random_bytes(4);
  code text;
begin
  if p_phone is null or p_phone !~ '^05[0-9]{8}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('jolt.otp:' || p_phone));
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
