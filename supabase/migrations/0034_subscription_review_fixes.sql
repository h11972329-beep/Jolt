-- Review fixes for 0033.
-- 1. The admin reads payments with their own session, which has column-level grants (0005): grant the new plan_id,
--    or the subscription receipts queue reads nothing.
grant select (plan_id) on public.payments to authenticated;

-- 2. A period that has ended reads as expired at once, not only after the daily sweep.
create or replace function public.my_subscription() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  s record;
  pend record;
  last record;
begin
  if uid is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select sb.*, pl.key as plan_key, pl.name as plan_name, (pl.features ->> 'services_marketplace' = 'true') as has_services
    into s from public.subscriptions sb join public.plans pl on pl.id = sb.plan_id where sb.user_id = uid;
  select py.id, pl.key as plan_key, py.amount, py.reference, py.status::text as status into pend
    from public.payments py left join public.plans pl on pl.id = py.plan_id
    where py.payer_user_id = uid and py.purpose = 'subscription' and py.status in ('initiated', 'receipt_review')
    order by py.created_at desc limit 1;
  select py.status::text as status, py.raw ->> 'rejection' as rejection into last
    from public.payments py where py.payer_user_id = uid and py.purpose = 'subscription'
    order by py.created_at desc limit 1;
  if s.user_id is null and last.status is null then
    return null;
  end if;
  return jsonb_build_object(
    'plan_key', s.plan_key,
    'plan_name', s.plan_name,
    'status', case when s.status in ('trialing', 'active') and s.current_period_end <= now() then 'expired' else s.status::text end,
    'period_end', s.current_period_end,
    'days_left', case when s.user_id is null then null
                      else greatest(0, ceil(extract(epoch from s.current_period_end - now()) / 86400))::int end,
    'premium', coalesce(s.status in ('trialing', 'active') and s.current_period_end > now() and s.has_services, false),
    'pending', case when pend.id is null then null else jsonb_build_object(
      'payment_id', pend.id, 'plan_key', pend.plan_key, 'amount', pend.amount, 'reference', pend.reference, 'status', pend.status) end,
    'last_rejection', case when last.status = 'failed' then last.rejection end);
end $$;
