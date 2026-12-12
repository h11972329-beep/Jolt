-- Where a provider's services are shown: each chalet that offers one of their services, or ordered one, with the
-- order counts. Only what is already public about a chalet (name, city, public link); nothing about its owner or guests.
create or replace function public.my_service_reach()
returns table (service_id uuid, property_id uuid, property_name text, city text, slug text, shown boolean, orders int, completed int)
language sql stable security definer set search_path = public as $$
  with me as (select public.my_provider_id() as id),
  links as (
    select ps.service_id, ps.property_id from public.property_services ps
      join public.services s on s.id = ps.service_id
      join public.properties p on p.id = ps.property_id
    where s.provider_id = (select id from me) and ps.enabled and p.status = 'active'
    union
    select o.service_id, o.property_id from public.service_orders o
    where o.provider_id = (select id from me) and o.status not in ('pending_payment', 'expired')
  )
  select l.service_id, l.property_id, p.name, ci.name_ar,
         case when p.status = 'active' then p.slug::text end,
         coalesce(ps.enabled, false) and public.services_open_at(p.id),
         (select count(*)::int from public.service_orders o where o.service_id = l.service_id and o.property_id = l.property_id
            and o.status not in ('pending_payment', 'expired')),
         (select count(*)::int from public.service_orders o where o.service_id = l.service_id and o.property_id = l.property_id
            and o.status = 'completed')
  from links l
  join public.properties p on p.id = l.property_id
  join public.cities ci on ci.id = p.city_id
  left join public.property_services ps on ps.property_id = l.property_id and ps.service_id = l.service_id
  where (select id from me) is not null
  order by 7 desc, 3
$$;
revoke execute on function public.my_service_reach() from public, anon;
grant execute on function public.my_service_reach() to authenticated;
