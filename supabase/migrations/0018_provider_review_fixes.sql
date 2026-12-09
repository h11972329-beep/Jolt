-- 0018 (Phase 7 review): photos are part of what admins approve, so changing them on a published service
-- sends it back to review; and an image row may only point inside its own service's folder.

alter table public.service_images
  add constraint service_images_path check (path ~ ('^' || service_id::text || '/[^/]+$'));

create or replace function public.service_images_need_review() returns trigger
language plpgsql set search_path = public as $$
declare
  sid uuid := coalesce(new.service_id, old.service_id);
begin
  if public.is_trusted_caller() or current_user not in ('anon', 'authenticated') or public.is_admin() then
    return null;
  end if;
  update public.services set status = 'pending_review' where id = sid and status = 'active';
  return null;
end $$;
revoke execute on function public.service_images_need_review() from public, anon, authenticated;

create trigger service_images_review after insert or delete on public.service_images
  for each row execute function public.service_images_need_review();
