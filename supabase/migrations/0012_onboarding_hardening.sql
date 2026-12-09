-- 0012 onboarding hardening: a property cannot be created already submitted for review (it could never
-- have the photos and prices the submit gate requires), and an image path is registered once per property.

create or replace function public.guard_property_insert_submit() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'pending_review' and not public.is_trusted_caller() then
    raise exception 'INCOMPLETE_PHOTOS' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger properties_guard_insert_submit before insert on public.properties
  for each row execute function public.guard_property_insert_submit();
revoke execute on function public.guard_property_insert_submit() from public, anon, authenticated;

create unique index property_images_path_unique on public.property_images (property_id, path);
