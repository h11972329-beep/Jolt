-- 0008 site media: named image slots for marketing pages (replaceable by Jolt admins) and Storage buckets
-- for site images (admin) and property images (each owner, inside their property's folder).
-- A slot with a null path uses the photo bundled with the app.

create table public.site_media (
  slot text primary key check (slot ~ '^[a-z0-9_.-]+$'),
  path text check (path is null or (path ~ '^[a-z0-9][a-z0-9/_.-]*\.(webp|jpe?g|png|avif)$' and path !~ '\.\.')),
  alt text not null default '',
  updated_by uuid references public.users (id),
  updated_at timestamptz not null default now()
);
create trigger site_media_touch before update on public.site_media
  for each row execute function public.touch_updated_at();
create trigger site_media_audit after insert or update or delete on public.site_media
  for each row execute function public.audit_row();

-- audit_row keys entities by id/key/user_id; site_media's key column is `slot`.
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_logs (actor_id, action, entity, entity_id, before, after)
  values (
    auth.uid(),
    tg_op,
    tg_table_name,
    coalesce(rec ->> 'id', rec ->> 'key', rec ->> 'slot', rec ->> 'user_id'),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;

insert into public.site_media (slot, alt) values
  ('home.hero', 'فيلا حديثة بمسبح خاص وإضاءة مسائية'),
  ('home.gallery.1', 'فيلا بمسبح وحديقة'),
  ('home.gallery.2', 'مسبح مضاء في المساء'),
  ('home.gallery.3', 'جلسة خارجية على سطح خشبي'),
  ('home.income', 'منزل عطلات بمسبح'),
  ('home.steps', 'مسبح منتجع واسع'),
  ('home.cta', 'مسبح بمياه صافية'),
  ('providers.hero', 'مسبح بمياه صافية'),
  ('category.entertainment', 'بالونات ملونة للترفيه'),
  ('category.events', 'طاولة مجهزة لحفلة'),
  ('category.beverage_carts', 'قهوة مختصة'),
  ('category.sweets_machines', 'آيسكريم ملون');

alter table public.site_media enable row level security;
grant select on public.site_media to anon, authenticated, service_role;
grant insert, update, delete on public.site_media to authenticated, service_role;
create policy site_media_read on public.site_media for select to anon, authenticated using (true);
create policy site_media_admin on public.site_media for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Can the caller write the property-images object at `name` (<property uuid>/<file>)?
create or replace function public.can_write_property_object(name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  folder text := split_part(name, '/', 1);
begin
  if public.is_admin() then
    return true;
  end if;
  if folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or name !~ '^[^/]+/[^/]+$' then
    return false;
  end if;
  return public.owns_property(folder::uuid);
end $$;
revoke execute on function public.can_write_property_object(text) from public, anon;
grant execute on function public.can_write_property_object(text) to authenticated, service_role;

-- Storage (skipped where no storage schema exists).
do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;

  insert into storage.buckets (id, name, public) values
    ('site-media', 'site-media', true),
    ('property-images', 'property-images', true)
  on conflict (id) do nothing;

  create policy jolt_media_public_read on storage.objects for select to anon, authenticated
    using (bucket_id in ('site-media', 'property-images'));

  create policy jolt_site_media_admin_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'site-media' and public.is_admin());
  create policy jolt_site_media_admin_update on storage.objects for update to authenticated
    using (bucket_id = 'site-media' and public.is_admin()) with check (bucket_id = 'site-media' and public.is_admin());
  create policy jolt_site_media_admin_delete on storage.objects for delete to authenticated
    using (bucket_id = 'site-media' and public.is_admin());

  -- property-images/<property uuid>/<file>: only that property's owner (or an admin).
  create policy jolt_property_images_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'property-images' and public.can_write_property_object(name));
  create policy jolt_property_images_update on storage.objects for update to authenticated
    using (bucket_id = 'property-images' and public.can_write_property_object(name))
    with check (bucket_id = 'property-images' and public.can_write_property_object(name));
  create policy jolt_property_images_delete on storage.objects for delete to authenticated
    using (bucket_id = 'property-images' and public.can_write_property_object(name));
end $$;
