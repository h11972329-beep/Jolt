-- 0019 Phase 7 review minors: submit only from a fresh draft, approval re-checks completion, the premium check
-- answers only for the caller, and a provider can no longer delete (and recreate) their own row.

-- 1. A suspended or already-submitted provider cannot submit again (it would clear the admin's note).
create or replace function public.submit_provider() returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  pid uuid := public.my_provider_id();
  r record;
  c jsonb;
begin
  if pid is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select status, submitted_at into r from public.service_providers where id = pid for update;
  if r.status <> 'pending' or r.submitted_at is not null then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  c := public.provider_completion(pid);
  if not ((c ->> 'business')::boolean and (c ->> 'coverage')::boolean and (c ->> 'payments')::boolean and (c ->> 'services')::boolean) then
    raise exception 'INCOMPLETE' using errcode = '23514';
  end if;
  update public.service_providers set submitted_at = now(), review_note = null where id = pid;
  insert into public.notifications (user_id, type, channel, payload)
  values (auth.uid(), 'provider_submitted', 'in_app', jsonb_build_object('provider_id', pid));
end $$;

-- 2. Approval re-checks completion: the in-review lock is only in the app, so the data may have changed since submit.
create or replace function public.admin_review_provider(p_provider uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  c jsonb;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select * into r from public.service_providers where id = p_provider for update;
  if not found or not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_decision in ('return', 'suspend') and (note is null or char_length(note) not between 3 and 500) then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  if p_decision = 'approve' and r.status = 'pending' and r.submitted_at is not null then
    c := public.provider_completion(r.id);
    if not ((c ->> 'business')::boolean and (c ->> 'coverage')::boolean and (c ->> 'payments')::boolean and (c ->> 'services')::boolean) then
      raise exception 'INCOMPLETE' using errcode = '23514';
    end if;
    update public.service_providers set status = 'approved', review_note = null where id = r.id;
  elsif p_decision = 'return' and r.status = 'pending' then
    update public.service_providers set submitted_at = null, review_note = note where id = r.id;
  elsif p_decision = 'suspend' and r.status = 'approved' then
    update public.service_providers set status = 'suspended', review_note = note where id = r.id;
  elsif p_decision = 'reinstate' and r.status = 'suspended' then
    update public.service_providers set status = 'approved', review_note = null where id = r.id;
  else
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  insert into public.notifications (user_id, type, channel, payload)
  values (r.user_id, 'provider_' || p_decision, 'in_app', jsonb_build_object('provider_id', r.id, 'note', note));
end $$;

-- 3. The plan check: an internal function for server-side callers, and a public one that answers only for yourself.
create or replace function public.owner_is_premium_internal(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u join public.plans pl on pl.id = u.selected_plan_id
                 where u.id = p_owner and pl.features ->> 'services_marketplace' = 'true')
$$;
revoke execute on function public.owner_is_premium_internal(uuid) from public, anon, authenticated;

create or replace function public.owner_is_premium(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (p_owner = auth.uid() or public.is_admin()) and public.owner_is_premium_internal(p_owner)
$$;

create or replace function public.guard_property_service() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  prop record;
begin
  if public.is_trusted_caller() or not new.enabled or not public.owns_property(new.property_id) then
    return new; -- someone else's chalet is refused by RLS, without revealing anything here
  end if;
  select owner_id, city_id into prop from public.properties where id = new.property_id;
  if not exists (select 1 from public.services s join public.service_providers sp on sp.id = s.provider_id
                 where s.id = new.service_id and s.status = 'active' and s.active and sp.status = 'approved') then
    raise exception 'SERVICE_UNAVAILABLE' using errcode = '23514';
  end if;
  if not exists (select 1 from public.services s join public.provider_coverage pc on pc.provider_id = s.provider_id
                 where s.id = new.service_id and pc.city_id = prop.city_id) then
    raise exception 'NOT_IN_CITY' using errcode = '23514';
  end if;
  if not public.owner_is_premium_internal(prop.owner_id) then
    raise exception 'PLAN_REQUIRED' using errcode = '23514';
  end if;
  return new;
end $$;

-- 4. Providers keep read/insert/update on their own row; only admins delete.
drop policy providers_self on public.service_providers;
create policy providers_self_read on public.service_providers for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy providers_self_insert on public.service_providers for insert to authenticated
  with check ((user_id = auth.uid() and public.has_role('provider')) or public.is_admin());
create policy providers_self_update on public.service_providers for update to authenticated
  using (user_id = auth.uid() or public.is_admin())
  with check ((user_id = auth.uid() and public.has_role('provider')) or public.is_admin());
create policy providers_admin_delete on public.service_providers for delete to authenticated
  using (public.is_admin());
