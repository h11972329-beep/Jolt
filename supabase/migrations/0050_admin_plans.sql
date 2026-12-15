-- Admins add and edit owner plans. A plan is never deleted: switching it off hides it from new owners,
-- and anyone already subscribed keeps it until their period ends.
create or replace function public.admin_save_plan(p_key text, p_name text, p_description text, p_price bigint,
  p_services boolean, p_partner boolean, p_active boolean) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  nm text := btrim(coalesce(p_name, ''));
  ds text := nullif(btrim(coalesce(p_description, '')), '');
  k text;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if char_length(nm) not between 2 and 40 or char_length(coalesce(ds, '')) > 200
     or p_price is null or p_price not between 100 and 9999900 then
    raise exception 'PLAN_INVALID' using errcode = '23514';
  end if;
  if exists (select 1 from public.plans where audience = 'owner' and name = nm and key is distinct from p_key) then
    raise exception 'PLAN_EXISTS' using errcode = '23505';
  end if;
  if p_key is null then
    k := 'plan-' || substr(md5(gen_random_uuid()::text), 1, 8);
    insert into public.plans (key, name, description, price_monthly, features, audience, active, sort_order)
    values (k, nm, ds, p_price,
            jsonb_build_object('services_marketplace', coalesce(p_services, false), 'partner_pricing', coalesce(p_partner, false)),
            'owner', coalesce(p_active, true),
            coalesce((select max(sort_order) + 1 from public.plans where audience = 'owner'), 1));
  else
    update public.plans set name = nm, description = ds, price_monthly = p_price, active = coalesce(p_active, false),
      features = features || jsonb_build_object('services_marketplace', coalesce(p_services, false), 'partner_pricing', coalesce(p_partner, false))
    where key = p_key and audience = 'owner' returning key into k;
    if k is null then
      raise exception 'NOT_FOUND' using errcode = 'P0002';
    end if;
  end if;
  return k;
end $$;

-- Every owner plan with how many owners hold it now (trial, active or in grace).
create or replace function public.admin_plans() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('key', pl.key, 'name', pl.name, 'description', pl.description, 'price', pl.price_monthly,
    'services', coalesce(pl.features ->> 'services_marketplace', 'false') = 'true',
    'partner', coalesce(pl.features ->> 'partner_pricing', 'false') = 'true', 'active', pl.active,
    'subscribers', (select count(*) from public.subscriptions s where s.plan_id = pl.id
                    and s.status in ('trialing', 'active', 'past_due', 'grace') and s.current_period_end > now()))
  from public.plans pl
  where pl.audience = 'owner' and public.is_admin()
  order by pl.sort_order, pl.created_at;
$$;

revoke execute on function public.admin_save_plan(text, text, text, bigint, boolean, boolean, boolean) from public, anon;
grant execute on function public.admin_save_plan(text, text, text, bigint, boolean, boolean, boolean) to authenticated;
revoke execute on function public.admin_plans() from public, anon;
grant execute on function public.admin_plans() to authenticated;
