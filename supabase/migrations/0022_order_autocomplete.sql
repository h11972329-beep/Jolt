-- Orders that are under way do not stay open forever: an order on the way or arrived is completed automatically
-- 2 hours after its due time (scheduled time + travel minutes + the service's rental duration), so the owner's and
-- the platform's shares cannot be dodged by never pressing «اكتمل». Accepted orders that never set out are not
-- completed automatically; they surface, with auto-completions, in the admin's stuck-orders list.

alter table public.service_orders add column auto_completed boolean not null default false;
grant select (auto_completed) on public.service_orders to authenticated;

-- 1. When an order is due: scheduled time + travel + rental duration.
create or replace function public.order_due_at(p_scheduled timestamptz, p_eta int, p_duration int) returns timestamptz
language sql immutable set search_path = public as $$
  select p_scheduled + make_interval(mins => coalesce(p_eta, 0) + coalesce(p_duration, 0))
$$;

-- 2. Completion, shared by the provider's «اكتمل» and the auto-complete. The caller holds the row lock and has
-- checked the status. Commission from the snapshot (base = price; owner and platform floored, the provider takes the
-- remainder); for cash the provider owes the owner and platform shares.
create or replace function public.finish_order(p_order uuid, p_auto boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  o record;
  owner_id uuid;
  provider_user uuid;
  snap jsonb;
  owner_amt bigint;
  platform_amt bigint;
  lines jsonb := '[]'::jsonb;
begin
  perform set_config('jolt.order_rpc', 'on', true);
  update public.service_orders set status = 'completed', completed_at = now(), auto_completed = p_auto
  where id = p_order returning * into o;
  insert into public.notifications (phone, type, channel, payload)
  values (o.guest_phone, 'service_order_completed', 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));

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
  if p_auto then
    select sp.user_id into provider_user from public.service_providers sp where sp.id = o.provider_id;
    insert into public.notifications (user_id, type, channel, payload)
    values (provider_user, 'service_order_auto_completed', 'in_app', jsonb_build_object('order_id', o.id, 'reference', o.reference));
  end if;
end $$;

-- 3. The provider's moves (as in 0020; «complete» now goes through finish_order).
create or replace function public.provider_order_action(p_order uuid, p_action text, p_note text default null) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  o record;
  note text := nullif(btrim(coalesce(p_note, '')), '');
  target public.order_status;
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
  if target = 'completed' then
    perform public.finish_order(o.id, false);
    return null;
  end if;

  perform set_config('jolt.order_rpc', 'on', true);
  update public.service_orders set
    status = target,
    accepted_at = case when target = 'accepted' then now() else accepted_at end,
    on_the_way_at = case when target = 'on_the_way' then now() else on_the_way_at end,
    arrived_at = case when target = 'arrived' then now() else arrived_at end
  where id = o.id;
  if target = 'rejected' and note is not null then
    insert into public.order_messages (order_id, sender, body) values (o.id, 'provider', note);
  end if;
  insert into public.notifications (phone, type, channel, payload)
  values (o.guest_phone, 'service_order_' || target::text, 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));
  return null;
end $$;

-- 4. The auto-complete, run by cron. Rows another transaction holds are left for the next run.
create or replace function public.auto_complete_orders() returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  n int := 0;
begin
  for r in
    select o.id from public.service_orders o join public.services s on s.id = o.service_id
    where o.status in ('on_the_way', 'arrived')
      and public.order_due_at(o.scheduled_at, o.eta_minutes, s.rental_duration_minutes) + interval '2 hours' < now()
    order by o.scheduled_at
    for update of o skip locked
  loop
    perform public.finish_order(r.id, true);
    n := n + 1;
  end loop;
  return n;
end $$;

-- 5. The admin's list: open orders past their due time, and auto-completions of the last 7 days.
create or replace function public.admin_stuck_orders() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  out jsonb;
begin
  if not public.is_admin() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(x order by x ->> 'scheduled_at'), '[]'::jsonb) into out from (
    select jsonb_build_object(
      'id', o.id, 'reference', o.reference, 'status', o.status, 'is_test', o.is_test,
      'reason', case when o.auto_completed then 'auto_completed' else 'overdue' end,
      'scheduled_at', o.scheduled_at, 'due_at', public.order_due_at(o.scheduled_at, o.eta_minutes, s.rental_duration_minutes),
      'completed_at', o.completed_at, 'total', o.total, 'service_name', s.name, 'property_name', p.name,
      'business_name', sp.business_name, 'provider_phone', sp.contact_phone, 'guest_name', o.guest_name, 'guest_phone', o.guest_phone) x
    from public.service_orders o
    join public.services s on s.id = o.service_id
    join public.properties p on p.id = o.property_id
    join public.service_providers sp on sp.id = o.provider_id
    where (o.status in ('accepted', 'on_the_way', 'arrived')
           and public.order_due_at(o.scheduled_at, o.eta_minutes, s.rental_duration_minutes) < now())
       or (o.auto_completed and o.completed_at > now() - interval '7 days')
    order by o.scheduled_at
    limit 200
  ) t;
  return out;
end $$;

revoke execute on function public.finish_order(uuid, boolean) from public, anon, authenticated;
revoke execute on function public.auto_complete_orders() from public, anon, authenticated;
revoke execute on function public.admin_stuck_orders() from public, anon;
grant execute on function public.finish_order(uuid, boolean) to service_role;
grant execute on function public.auto_complete_orders() to service_role;
grant execute on function public.admin_stuck_orders() to authenticated, service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('jolt-autocomplete-orders', '*/5 * * * *', 'select public.auto_complete_orders()');
  end if;
end $$;
