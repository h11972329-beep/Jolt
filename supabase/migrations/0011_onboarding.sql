-- 0011 onboarding: the owner's plan choice, a database gate on submitting a property for review,
-- a one-step cover switch, and two more platform cancellation policies.

-- 1. Plan choice (payment and activation come later; this records what the owner picked).
alter table public.users add column selected_plan_id uuid references public.plans (id);
create index users_selected_plan_idx on public.users (selected_plan_id);

create or replace function public.guard_selected_plan() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.selected_plan_id is not null and not exists (
    select 1 from public.plans where id = new.selected_plan_id and active and audience = 'owner'
  ) then
    raise exception 'INVALID_PLAN' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger users_guard_plan before insert or update of selected_plan_id on public.users
  for each row execute function public.guard_selected_plan();

-- 2. Submit gate: a property reaches pending_review only with everything Jolt needs to review it.
create or replace function public.guard_property_submit() returns trigger
language plpgsql set search_path = public as $$
declare
  blank constant text := '^\s*$';
begin
  if new.status <> 'pending_review' or old.status = 'pending_review' or public.is_trusted_caller() then
    return new;
  end if;
  if coalesce(new.name, '') ~ blank or new.city_id is null
     or coalesce(new.address, '') ~ blank or coalesce(new.description, '') ~ blank then
    raise exception 'INCOMPLETE_DETAILS' using errcode = '23514';
  end if;
  if new.max_guests is null then
    raise exception 'INCOMPLETE_FACILITIES' using errcode = '23514';
  end if;
  if (select count(*) from public.property_images where property_id = new.id) < 3
     or not exists (select 1 from public.property_images where property_id = new.id and is_cover) then
    raise exception 'INCOMPLETE_PHOTOS' using errcode = '23514';
  end if;
  if (new.booking_unit = 'night' and not exists (select 1 from public.pricing_rules where property_id = new.id and kind = 'base'))
     or (new.booking_unit = 'period' and not exists (select 1 from public.property_periods where property_id = new.id)) then
    raise exception 'INCOMPLETE_PRICING' using errcode = '23514';
  end if;
  if new.cancellation_policy_id is null or coalesce(new.license_number, '') ~ blank then
    raise exception 'INCOMPLETE_POLICIES' using errcode = '23514';
  end if;
  if not exists (select 1 from public.users where id = new.owner_id and selected_plan_id is not null) then
    raise exception 'INCOMPLETE_PLAN' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger properties_guard_submit before update of status on public.properties
  for each row execute function public.guard_property_submit();

revoke execute on function public.guard_selected_plan() from public, anon, authenticated;
revoke execute on function public.guard_property_submit() from public, anon, authenticated;

-- 3. Switch the cover photo. Runs with the caller's rights, so RLS limits it to the owner's own images.
create or replace function public.set_property_cover(p_image uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare
  p uuid;
begin
  select property_id into p from public.property_images where id = p_image;
  if p is null then
    return;
  end if;
  update public.property_images set is_cover = false where property_id = p and is_cover and id <> p_image;
  update public.property_images set is_cover = true where id = p_image and not is_cover;
end $$;
revoke execute on function public.set_property_cover(uuid) from public, anon;
grant execute on function public.set_property_cover(uuid) to authenticated, service_role;

-- 4. Platform cancellation policies.
insert into public.cancellation_policies (name, description, rules) values
  ('متوسطة', 'استرداد كامل قبل 14 يوماً، 50٪ قبل 7 أيام، لا استرداد بعدها',
   '[{"days_before": 14, "refund_pct": 100}, {"days_before": 7, "refund_pct": 50}, {"days_before": 0, "refund_pct": 0}]'),
  ('صارمة', 'استرداد 50٪ قبل 14 يوماً، لا استرداد بعدها',
   '[{"days_before": 14, "refund_pct": 50}, {"days_before": 0, "refund_pct": 0}]');
