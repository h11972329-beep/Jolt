-- 0014 phase 5 review fixes.
-- 1. A day is booked when an active stay overlaps it (from check-in for nightly properties, the whole day for
--    period properties), not only when it contains the current check-in instant: period bookings and a later
--    check-in change still count, and the checkout morning stays free.
create or replace function public.price_calendar(p_property uuid, p_from date, p_to date)
returns table (day date, price bigint, source text, closed boolean, booked boolean, min_nights int)
language plpgsql stable security invoker set search_path = public as $$
declare
  prop record;
begin
  if p_to - p_from > 400 then
    raise exception 'RANGE_TOO_LONG' using errcode = '22023';
  end if;
  select id, working_days, booking_unit, coalesce(check_in_time, time '16:00') as check_in, properties.min_nights as min_n
    into prop from public.properties where id = p_property;
  if not found then
    return;
  end if;
  return query
  select d::date,
         w.price,
         w.kind,
         (exists (select 1 from public.availability a where a.property_id = p_property and a.date = d::date)
           or not (extract(dow from d)::int = any (prop.working_days))),
         exists (select 1 from public.bookings b
                 where b.property_id = p_property
                   and b.status in ('pending_payment', 'pending_approval', 'confirmed')
                   and b.stay && tstzrange(
                         (d::date + case when prop.booking_unit = 'period' then time '00:00' else prop.check_in end) at time zone 'Asia/Riyadh',
                         (d::date + 1)::timestamp at time zone 'Asia/Riyadh', '[)')),
         coalesce(case when w.kind in ('season', 'date') then w.min_nights end, prop.min_n)
  from generate_series(p_from, p_to, interval '1 day') d
  left join lateral (
    select r.price, r.kind, r.min_nights
    from public.pricing_rules r
    where r.property_id = p_property
      and (r.kind = 'base'
        or (r.kind = 'weekday' and extract(dow from d)::int = any (r.weekdays))
        or (r.kind in ('season', 'date') and d::date between r.date_from and r.date_to))
    order by case r.kind when 'date' then 4 when 'season' then 3 when 'weekday' then 2 else 1 end desc,
             r.priority desc, r.created_at desc
    limit 1
  ) w on true
  order by d;
end $$;

-- 2. A submitted property keeps a complete price, whatever path writes the rows (checked at commit, so
--    save_property_pricing may delete and re-insert inside one transaction).
create or replace function public.guard_pricing_complete() returns trigger
language plpgsql set search_path = public as $$
declare
  pid uuid;
  prop record;
begin
  if tg_table_name = 'properties' then
    pid := new.id;
  else
    pid := old.property_id;
  end if;
  select status, booking_unit into prop from public.properties where id = pid;
  if prop.status is null or prop.status = 'draft' or public.is_trusted_caller() then
    return null;
  end if;
  if (prop.booking_unit = 'night' and not exists (
        select 1 from public.pricing_rules where property_id = pid and kind = 'base'))
     or (prop.booking_unit = 'period' and not exists (
        select 1 from public.property_periods where property_id = pid)) then
    raise exception 'INCOMPLETE_PRICING' using errcode = '23514';
  end if;
  return null;
end $$;
create constraint trigger pricing_rules_guard_complete after delete or update on public.pricing_rules
  deferrable initially deferred for each row execute function public.guard_pricing_complete();
create constraint trigger property_periods_guard_complete after delete or update on public.property_periods
  deferrable initially deferred for each row execute function public.guard_pricing_complete();
create constraint trigger properties_guard_pricing after update of booking_unit on public.properties
  deferrable initially deferred for each row execute function public.guard_pricing_complete();
revoke execute on function public.guard_pricing_complete() from public, anon, authenticated;
