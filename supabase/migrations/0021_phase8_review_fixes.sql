-- Phase 8 final-review fixes.

-- 1. Guest tracking tokens are bearer secrets: a provider (or anyone signed in) must not read them over REST.
--    Signed-in users get every column of service_orders except tracking_token; RLS still limits the rows.
revoke select on public.service_orders from anon, authenticated;
grant select (id, reference, booking_id, property_id, service_id, provider_id, guest_name, guest_phone, scheduled_at,
              price, delivery_fee, total, payment_method, status, respond_by, eta_minutes, accepted_at, on_the_way_at,
              arrived_at, completed_at, commission_snapshot, is_test, created_at, updated_at)
  on public.service_orders to authenticated;

-- 2. The most specific rule applies (spec §6): a service belongs to one provider, so service beats provider.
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
  order by case r.scope when 'service' then 1 when 'provider' then 2 when 'category' then 3 else 4 end, r.effective_from desc
  limit 1
$$;
revoke execute on function public.commission_rule_for(uuid) from public, anon, authenticated;
grant execute on function public.commission_rule_for(uuid) to service_role;
