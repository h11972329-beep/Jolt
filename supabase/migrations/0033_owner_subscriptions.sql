-- Owner subscriptions: a 14-day premium trial on the first approved chalet, monthly renewal by bank
-- transfer confirmed by an admin, and a daily sweep that reminds and expires. Premium now follows the
-- subscription, not users.selected_plan_id. Expiry closes the services marketplace only.

-- 1. Schema.
create unique index subscriptions_user_uidx on public.subscriptions (user_id);
alter table public.subscriptions add column reminded_at timestamptz;
alter table public.payments add column plan_id uuid references public.plans (id);
create index payments_sub_payer_idx on public.payments (payer_user_id, created_at desc) where purpose = 'subscription';

-- 2. Premium = a live trial or paid period on a plan that includes the marketplace.
create or replace function public.owner_is_premium_internal(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.subscriptions s join public.plans pl on pl.id = s.plan_id
                 where s.user_id = p_owner and s.status in ('trialing', 'active')
                   and s.current_period_end > now() and pl.features ->> 'services_marketplace' = 'true')
$$;
revoke execute on function public.owner_is_premium_internal(uuid) from public, anon, authenticated;

-- 3. Notifications to the owner: in the app and by email when we have an address.
create or replace function public.notify_subscription(p_user uuid, p_type text, p_payload jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  mail text;
begin
  insert into public.notifications (user_id, type, channel, payload) values (p_user, p_type, 'in_app', p_payload);
  select email into mail from public.users where id = p_user;
  if mail is not null then
    insert into public.notifications (user_id, email, type, channel, payload) values (p_user, mail, p_type, 'email', p_payload);
  end if;
end $$;
revoke execute on function public.notify_subscription(uuid, text, jsonb) from public, anon, authenticated;

-- 4. The trial starts once, when the owner's first chalet becomes active.
create or replace function public.properties_start_trial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
  select new.owner_id, pl.id, 'trialing', now(), now() + interval '14 days'
  from public.plans pl where pl.key = 'premium'
  on conflict (user_id) do nothing;
  return null;
end $$;
revoke execute on function public.properties_start_trial() from public, anon, authenticated;
create trigger properties_start_trial after insert or update of status on public.properties
  for each row when (new.status = 'active') execute function public.properties_start_trial();

-- 5. Owner: what am I on?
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
    'status', s.status,
    'period_end', s.current_period_end,
    'days_left', case when s.user_id is null then null
                      else greatest(0, ceil(extract(epoch from s.current_period_end - now()) / 86400))::int end,
    'premium', coalesce(s.status in ('trialing', 'active') and s.current_period_end > now() and s.has_services, false),
    'pending', case when pend.id is null then null else jsonb_build_object(
      'payment_id', pend.id, 'plan_key', pend.plan_key, 'amount', pend.amount, 'reference', pend.reference, 'status', pend.status) end,
    'last_rejection', case when last.status = 'failed' then last.rejection end);
end $$;
revoke execute on function public.my_subscription() from public, anon;
grant execute on function public.my_subscription() to authenticated;

-- 6. Owner: get transfer details for a plan (reuses an unpaid one).
create or replace function public.open_subscription_transfer(p_plan_key text)
returns table (payment_id uuid, amount bigint, reference text)
language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  pl record;
  py record;
begin
  if uid is null or not public.has_role('owner') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select * into pl from public.plans where key = p_plan_key and audience = 'owner' and active and price_monthly > 0;
  if not found then
    raise exception 'PLAN_INVALID' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('subscription:' || uid::text));
  if exists (select 1 from public.payments where payer_user_id = uid and purpose = 'subscription' and status = 'receipt_review') then
    raise exception 'IN_REVIEW' using errcode = '23514';
  end if;
  select * into py from public.payments
    where payer_user_id = uid and purpose = 'subscription' and status = 'initiated'
    order by created_at desc limit 1 for update;
  if found then
    if py.plan_id is distinct from pl.id or py.amount <> pl.price_monthly then
      update public.payments set plan_id = pl.id, amount = pl.price_monthly where id = py.id;
    end if;
    return query select py.id, pl.price_monthly, py.reference;
    return;
  end if;
  return query
    insert into public.payments (gateway, purpose, payer_user_id, amount, reference, plan_id)
    values ('bank_transfer', 'subscription', uid, pl.price_monthly, public.gen_reference('SUB'), pl.id)
    returning id, payments.amount, payments.reference;
end $$;
revoke execute on function public.open_subscription_transfer(text) from public, anon;
grant execute on function public.open_subscription_transfer(text) to authenticated;

-- 7. Owner: attach the uploaded receipt (a new one replaces the one under review).
create or replace function public.submit_subscription_receipt(p_payment uuid, p_path text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  py record;
begin
  if uid is null or p_path is null
     or p_path !~ ('^sub/' || uid::text || '/[0-9a-f-]+\.(pdf|jpg|png|webp)$') then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select * into py from public.payments where id = p_payment for update;
  if not found or py.payer_user_id is distinct from uid or py.purpose <> 'subscription' then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if py.status not in ('initiated', 'receipt_review') then
    raise exception 'NOT_ACCEPTING_RECEIPTS' using errcode = '23514';
  end if;
  update public.transfer_receipts set superseded = true where payment_id = py.id and not superseded;
  insert into public.transfer_receipts (payment_id, file_path) values (py.id, p_path);
  update public.payments set status = 'receipt_review' where id = py.id;
end $$;
revoke execute on function public.submit_subscription_receipt(uuid, text) from public, anon;
grant execute on function public.submit_subscription_receipt(uuid, text) to authenticated;

-- 8. Admin: confirm a transfer — one month from the later of now and the current end.
create or replace function public.admin_confirm_subscription(p_payment uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  sub record;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  select * into py from public.payments where id = p_payment for update;
  if not found or py.purpose <> 'subscription' or py.status <> 'receipt_review' then
    raise exception 'NOT_IN_REVIEW' using errcode = '23514';
  end if;
  update public.payments set status = 'paid', verified_at = now(), verified_by = auth.uid() where id = py.id;
  update public.transfer_receipts set match_status = 'matched', reviewed_by = auth.uid(), reviewed_at = now()
    where payment_id = py.id and not superseded;
  insert into public.subscriptions as s (user_id, plan_id, status, current_period_start, current_period_end)
  values (py.payer_user_id, py.plan_id, 'active', now(), now() + interval '1 month')
  on conflict (user_id) do update set
    plan_id = excluded.plan_id,
    status = 'active',
    current_period_start = greatest(now(), s.current_period_end),
    current_period_end = greatest(now(), s.current_period_end) + interval '1 month',
    cancelled_at = null,
    reminded_at = null
  returning * into sub;
  insert into public.invoices (subscription_id, amount, status, payment_id, period_start, period_end)
  values (sub.id, py.amount, 'paid', py.id, sub.current_period_start, sub.current_period_end);
  perform public.notify_subscription(py.payer_user_id, 'subscription_confirmed',
    jsonb_build_object('period_end', sub.current_period_end, 'reference', py.reference,
                       'plan', (select name from public.plans where id = py.plan_id)));
end $$;
revoke execute on function public.admin_confirm_subscription(uuid) from public, anon;
grant execute on function public.admin_confirm_subscription(uuid) to authenticated;

-- 9. Admin: reject a transfer with a reason the owner sees.
create or replace function public.admin_reject_subscription(p_payment uuid, p_reason text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  reason text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if char_length(reason) < 3 or char_length(reason) > 300 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  select * into py from public.payments where id = p_payment for update;
  if not found or py.purpose <> 'subscription' or py.status <> 'receipt_review' then
    raise exception 'NOT_IN_REVIEW' using errcode = '23514';
  end if;
  update public.payments set status = 'failed', verified_at = now(), verified_by = auth.uid(),
    raw = coalesce(raw, '{}'::jsonb) || jsonb_build_object('rejection', reason) where id = py.id;
  update public.transfer_receipts set match_status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
    where payment_id = py.id and not superseded;
  perform public.notify_subscription(py.payer_user_id, 'subscription_rejected',
    jsonb_build_object('reason', reason, 'reference', py.reference));
end $$;
revoke execute on function public.admin_reject_subscription(uuid, text) from public, anon;
grant execute on function public.admin_reject_subscription(uuid, text) to authenticated;

-- 10. Daily sweep (server only): expire ended periods, remind once 3 days before the end.
create or replace function public.sweep_subscriptions() returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in update public.subscriptions set status = 'expired'
           where status in ('trialing', 'active') and current_period_end <= now()
           returning user_id loop
    perform public.notify_subscription(r.user_id, 'subscription_expired', '{}'::jsonb);
    n := n + 1;
  end loop;
  for r in update public.subscriptions set reminded_at = now()
           where status in ('trialing', 'active') and reminded_at is null
             and current_period_end > now() and current_period_end <= now() + interval '3 days'
           returning user_id, status, current_period_end loop
    perform public.notify_subscription(r.user_id, 'subscription_ending', jsonb_build_object(
      'days_left', greatest(1, ceil(extract(epoch from r.current_period_end - now()) / 86400))::int,
      'trial', r.status = 'trialing'));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.sweep_subscriptions() from public, anon, authenticated;
grant execute on function public.sweep_subscriptions() to service_role;

-- 11. Owners who already have an active chalet get their trial now.
insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
select distinct p.owner_id, pl.id, 'trialing'::public.subscription_status, now(), now() + interval '14 days'
from public.properties p cross join public.plans pl
where p.status = 'active' and pl.key = 'premium'
on conflict (user_id) do nothing;
