-- 0017 providers: draft → review → approved for providers, review of each service, the owner's service catalog
-- (premium, same city, no provider identity), and a bucket for service photos.

-- 1. Review fields. submitted_at null = the provider is still filling in their details.
alter table public.service_providers
  add column submitted_at timestamptz,
  add column review_note text check (char_length(review_note) <= 500),
  add column description text check (char_length(description) <= 500);

alter table public.services
  add column review_note text check (char_length(review_note) <= 500),
  add constraint services_name_len check (char_length(btrim(name)) between 2 and 80),
  add constraint services_description_len check (char_length(description) <= 1000),
  add constraint services_price_max check (price <= 10000000);

alter table public.provider_coverage
  add constraint provider_coverage_bounds check (delivery_fee <= 100000 and travel_minutes <= 600);

-- 2. Guards. DEFINER functions (current_user is their owner) are trusted, as in 0015.
create or replace function public.guard_provider_admin_fields() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_trusted_caller() or current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending' or new.submitted_at is not null or new.review_note is not null then
      raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
    end if;
  elsif new.status is distinct from old.status or new.user_id is distinct from old.user_id
     or new.submitted_at is distinct from old.submitted_at or new.review_note is distinct from old.review_note then
    raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.guard_service_admin_fields() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.is_trusted_caller() or current_user not in ('anon', 'authenticated') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status <> 'pending_review' or new.review_note is not null then
      raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.provider_id is distinct from old.provider_id or new.review_note is distinct from old.review_note
     or (new.status is distinct from old.status and new.status = 'active') then
    raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
  end if;
  if old.status = 'active' and (new.name is distinct from old.name or new.description is distinct from old.description
                                or new.category_id is distinct from old.category_id) then
    new.status := 'pending_review';
  end if;
  return new;
end $$;

-- 3. What a provider has filled in. Mirrored by providerCompleted() in src/lib/provider/steps.ts.
create or replace function public.provider_completion(p uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'business', char_length(btrim(sp.business_name)) between 2 and 80 and sp.contact_phone ~ '^05[0-9]{8}$' and sp.base_city_id is not null,
    'coverage', exists (select 1 from public.provider_coverage pc where pc.provider_id = sp.id),
    'payments', sp.accepts_cash or sp.accepts_online,
    'services', exists (select 1 from public.services s where s.provider_id = sp.id and s.status <> 'inactive'
                          and exists (select 1 from public.service_images i where i.service_id = s.id)),
    'bank', exists (select 1 from public.bank_accounts b where b.holder_type = 'provider' and b.holder_id = sp.id))
  from public.service_providers sp
  where sp.id = p and (sp.user_id = auth.uid() or public.is_admin())
$$;

create or replace function public.submit_provider() returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  pid uuid := public.my_provider_id();
  c jsonb;
begin
  if pid is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  c := public.provider_completion(pid);
  if not ((c ->> 'business')::boolean and (c ->> 'coverage')::boolean and (c ->> 'payments')::boolean and (c ->> 'services')::boolean) then
    raise exception 'INCOMPLETE' using errcode = '23514';
  end if;
  update public.service_providers set submitted_at = now(), review_note = null where id = pid;
  insert into public.notifications (user_id, type, channel, payload)
  values (auth.uid(), 'provider_submitted', 'in_app', jsonb_build_object('provider_id', pid));
end $$;

-- 4. Admin review.
create or replace function public.admin_review_provider(p_provider uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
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

create or replace function public.admin_review_service(p_service uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  select s.id, s.status, s.name, sp.status as provider_status, sp.user_id into r
  from public.services s join public.service_providers sp on sp.id = s.provider_id
  where s.id = p_service for update of s;
  if not found or not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_decision = 'reject' and (note is null or char_length(note) not between 3 and 500) then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  if r.status <> 'pending_review' or p_decision not in ('approve', 'reject')
     or (p_decision = 'approve' and r.provider_status <> 'approved') then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  if p_decision = 'approve' then
    if not exists (select 1 from public.service_images where service_id = r.id) then
      raise exception 'NO_IMAGES' using errcode = '23514';
    end if;
    update public.services set status = 'active', review_note = null where id = r.id;
  else
    update public.services set status = 'inactive', review_note = note where id = r.id;
  end if;
  insert into public.notifications (user_id, type, channel, payload)
  values (r.user_id, case when p_decision = 'approve' then 'service_approved' else 'service_rejected' end, 'in_app',
          jsonb_build_object('service_id', r.id, 'name', r.name, 'note', note));
end $$;

-- 5. The owner's catalog. Subscriptions come in Phase 9; until then the plan chosen at onboarding decides.
create or replace function public.owner_is_premium(p_owner uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.users u join public.plans pl on pl.id = u.selected_plan_id
                 where u.id = p_owner and pl.features ->> 'services_marketplace' = 'true')
$$;

create or replace function public.services_for_property(p_property uuid)
returns table (service_id uuid, category_id int, name text, description text, price bigint, rental_duration_minutes int,
               delivery_fee bigint, travel_minutes int, images text[], accepts_cash boolean, accepts_online boolean, enabled boolean)
language sql stable security definer set search_path = public as $$
  select s.id, s.category_id, s.name, s.description, s.price, s.rental_duration_minutes, pc.delivery_fee, pc.travel_minutes,
         coalesce((select array_agg(i.path order by i.sort_order, i.id) from public.service_images i where i.service_id = s.id), '{}'),
         sp.accepts_cash, sp.accepts_online, coalesce(ps.enabled, false)
  from public.properties p
  join public.provider_coverage pc on pc.city_id = p.city_id
  join public.service_providers sp on sp.id = pc.provider_id and sp.status = 'approved'
  join public.services s on s.provider_id = sp.id and s.status = 'active' and s.active
  join public.service_categories cat on cat.id = s.category_id
  left join public.property_services ps on ps.property_id = p.id and ps.service_id = s.id
  where p.id = p_property and (p.owner_id = auth.uid() or public.is_admin())
  order by cat.sort_order, s.name
$$;

-- DEFINER so the checks can read services and coverage the owner cannot see; trust is decided by the JWT role alone.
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
  if not public.owner_is_premium(prop.owner_id) then
    raise exception 'PLAN_REQUIRED' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger property_services_guard before insert or update on public.property_services
  for each row execute function public.guard_property_service();

-- 6. Service photos: service-images/<service uuid>/<file>, only that service's provider (or an admin).
create or replace function public.can_write_service_object(name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  folder text := split_part(name, '/', 1);
begin
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or name !~ '^[^/]+/[^/]+$' then
    return false;
  end if;
  return public.is_admin()
      or exists (select 1 from public.services s where s.id = folder::uuid and s.provider_id = public.my_provider_id());
end $$;

do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('service-images', 'service-images', true, 5 * 1024 * 1024, array['image/webp', 'image/jpeg', 'image/png', 'image/avif'])
  on conflict (id) do nothing;
  create policy jolt_service_images_select on storage.objects for select to authenticated
    using (bucket_id = 'service-images' and public.can_write_service_object(name));
  create policy jolt_service_images_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'service-images' and public.can_write_service_object(name));
  create policy jolt_service_images_update on storage.objects for update to authenticated
    using (bucket_id = 'service-images' and public.can_write_service_object(name))
    with check (bucket_id = 'service-images' and public.can_write_service_object(name));
  create policy jolt_service_images_delete on storage.objects for delete to authenticated
    using (bucket_id = 'service-images' and public.can_write_service_object(name));
end $$;

-- 7. Grants.
do $$
declare f text;
begin
  foreach f in array array[
    'public.provider_completion(uuid)', 'public.submit_provider()', 'public.admin_review_provider(uuid, text, text)',
    'public.admin_review_service(uuid, text, text)', 'public.owner_is_premium(uuid)', 'public.services_for_property(uuid)',
    'public.can_write_service_object(text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  revoke execute on function public.guard_property_service() from public, anon, authenticated;
end $$;
