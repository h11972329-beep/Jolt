-- 0013 property management: one SQL source for the daily price (reused by the booking quote), transactional
-- multi-row edits for the owner, and gates that keep a submitted property complete.

-- 1. Rule shape and overlap.
alter table public.pricing_rules
  add constraint pricing_rules_dates_shape check (
    kind not in ('season', 'date') or (date_from is not null and date_to is not null and (kind <> 'date' or date_from = date_to))),
  add constraint pricing_rules_weekdays_shape check (
    kind <> 'weekday' or (cardinality(weekdays) > 0 and weekdays <@ array[0, 1, 2, 3, 4, 5, 6])),
  add constraint pricing_rules_no_overlap exclude using gist (
    property_id with =, kind with =, daterange(date_from, date_to, '[]') with &&) where (kind in ('season', 'date'));

alter table public.property_images add constraint property_images_caption_len check (char_length(caption) <= 140);

-- 2. Daily price, availability and minimum stay for a date range (caller's rights: RLS applies).
create or replace function public.price_calendar(p_property uuid, p_from date, p_to date)
returns table (day date, price bigint, source text, closed boolean, booked boolean, min_nights int)
language plpgsql stable security invoker set search_path = public as $$
declare
  prop record;
begin
  if p_to - p_from > 400 then
    raise exception 'RANGE_TOO_LONG' using errcode = '22023';
  end if;
  select id, working_days, coalesce(check_in_time, time '16:00') as check_in, properties.min_nights as min_n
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
                   and b.stay @> ((d::date + prop.check_in) at time zone 'Asia/Riyadh')),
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

-- 3. Close or reopen days; a night that is already booked cannot be closed.
create or replace function public.set_closed_days(p_property uuid, p_days date[], p_closed boolean)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if p_closed then
    if exists (select 1 from public.price_calendar(p_property, (select min(x) from unnest(p_days) x), (select max(x) from unnest(p_days) x)) c
               where c.booked and c.day = any (p_days)) then
      raise exception 'DAY_BOOKED' using errcode = '23514';
    end if;
    insert into public.availability (property_id, date)
    select p_property, x from unnest(p_days) x
    on conflict (property_id, date) do nothing;
  else
    delete from public.availability where property_id = p_property and date = any (p_days);
  end if;
end $$;

-- 4. Replace base/weekend prices and periods in one transaction.
create or replace function public.save_property_pricing(
  p_property uuid, p_unit text, p_base bigint, p_weekend bigint, p_periods jsonb)
returns void language plpgsql security invoker set search_path = public as $$
declare
  st public.property_status;
begin
  update public.properties set booking_unit = p_unit::public.booking_unit where id = p_property returning status into st;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  delete from public.pricing_rules where property_id = p_property
    and (kind = 'base' or (kind = 'weekday' and weekdays @> '{4,5}' and weekdays <@ '{4,5}'));
  if p_base is not null then
    insert into public.pricing_rules (property_id, kind, price) values (p_property, 'base', p_base);
  end if;
  if p_weekend is not null then
    insert into public.pricing_rules (property_id, kind, weekdays, price, priority) values (p_property, 'weekday', '{4,5}', p_weekend, 10);
  end if;
  delete from public.property_periods where property_id = p_property;
  if p_unit = 'period' then
    insert into public.property_periods (property_id, name, start_time, end_time, price, sort_order)
    select p_property, e ->> 'name', (e ->> 'start')::time, (e ->> 'end')::time, (e ->> 'price')::bigint, i - 1
    from jsonb_array_elements(coalesce(p_periods, '[]'::jsonb)) with ordinality as t(e, i);
  end if;
  if st <> 'draft' and (
       (p_unit = 'night' and p_base is null)
    or (p_unit = 'period' and jsonb_array_length(coalesce(p_periods, '[]'::jsonb)) = 0)) then
    raise exception 'INCOMPLETE_PRICING' using errcode = '23514';
  end if;
end $$;

create or replace function public.set_property_amenities(p_property uuid, p_ids int[])
returns void language plpgsql security invoker set search_path = public as $$
begin
  delete from public.property_amenities where property_id = p_property;
  insert into public.property_amenities (property_id, amenity_id)
  select p_property, x from unnest(coalesce(p_ids, '{}')) x group by x;
end $$;

-- 5. Photo order: the caller must send exactly the property's current images.
create or replace function public.reorder_property_images(p_property uuid, p_ids uuid[])
returns void language plpgsql security invoker set search_path = public as $$
begin
  if cardinality(p_ids) is distinct from (select count(distinct x) from unnest(p_ids) x)
     or array(select id from public.property_images where property_id = p_property order by id)
        is distinct from array(select x from unnest(p_ids) x order by x) then
    raise exception 'IMAGE_SET_MISMATCH' using errcode = '23514';
  end if;
  update public.property_images i set sort_order = o.n - 1
  from unnest(p_ids) with ordinality as o(id, n)
  where i.id = o.id and i.property_id = p_property;
end $$;

-- 6. Gates on a submitted (non-draft) property.
create or replace function public.guard_image_delete() returns trigger
language plpgsql set search_path = public as $$
declare
  st public.property_status;
begin
  select status into st from public.properties where id = old.property_id;
  if st is null or st = 'draft' or public.is_trusted_caller() then
    return old;
  end if;
  if (select count(*) from public.property_images where property_id = old.property_id and id <> old.id) < 3 then
    raise exception 'MIN_PHOTOS' using errcode = '23514';
  end if;
  return old;
end $$;
create trigger property_images_guard_delete before delete on public.property_images
  for each row execute function public.guard_image_delete();

create or replace function public.guard_slug_change() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.slug is distinct from old.slug and old.status <> 'draft' and not public.is_trusted_caller() then
    raise exception 'SLUG_LOCKED' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger properties_guard_slug before update of slug on public.properties
  for each row execute function public.guard_slug_change();

revoke execute on function public.guard_image_delete() from public, anon, authenticated;
revoke execute on function public.guard_slug_change() from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.price_calendar(uuid, date, date)', 'public.set_closed_days(uuid, date[], boolean)',
    'public.save_property_pricing(uuid, text, bigint, bigint, jsonb)', 'public.set_property_amenities(uuid, int[])',
    'public.reorder_property_images(uuid, uuid[])'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
