-- Phase 10: admin controls — property review and licence approval, booking enablement, user suspension, feature flags.
-- Every function answers NOT_FOUND to a non-admin so it never reveals what exists.

alter table public.properties add column review_note text check (review_note is null or char_length(review_note) <= 500);

-- review_note joins the fields only Jolt admins may change.
create or replace function public.guard_property_admin_fields() returns trigger language plpgsql set search_path = public as $$
begin
  if public.is_trusted_caller() then
    return new;
  end if;
  if new.bookings_enabled is distinct from old.bookings_enabled
     or new.license_approved_at is distinct from old.license_approved_at
     or new.owner_id is distinct from old.owner_id
     or new.review_note is distinct from old.review_note
     or (new.status is distinct from old.status and (new.status in ('active', 'suspended') or old.status = 'suspended')) then
    raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;

create or replace function public.admin_review_property(p_property uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select id, owner_id, name, status::text as status into r from public.properties where id = p_property for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_decision in ('return', 'suspend') and (note is null or char_length(note) not between 3 and 500) then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  if p_decision = 'approve' and r.status = 'pending_review' then
    update public.properties set status = 'active', license_approved_at = now(), review_note = null where id = r.id;
  elsif p_decision = 'return' and r.status = 'pending_review' then
    update public.properties set status = 'draft', review_note = note where id = r.id;
  elsif p_decision = 'suspend' and r.status = 'active' then
    update public.properties set status = 'suspended', bookings_enabled = false, review_note = note where id = r.id;
  elsif p_decision = 'reinstate' and r.status = 'suspended' then
    update public.properties set status = 'active', review_note = null where id = r.id;
  else
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  insert into public.notifications (user_id, type, channel, payload)
  values (r.owner_id, 'property_' || p_decision, 'in_app', jsonb_build_object('property_id', r.id, 'name', r.name, 'note', note));
end $$;

create or replace function public.admin_set_property_bookings(p_property uuid, p_enabled boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select id, owner_id, name, status::text as status, license_approved_at, bookings_enabled into r
  from public.properties where id = p_property for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_enabled and (r.status <> 'active' or r.license_approved_at is null) then
    raise exception 'LICENSE_NOT_APPROVED' using errcode = '23514';
  end if;
  if r.bookings_enabled = p_enabled then
    return;
  end if;
  update public.properties set bookings_enabled = p_enabled where id = r.id;
  insert into public.notifications (user_id, type, channel, payload)
  values (r.owner_id, case when p_enabled then 'property_bookings_on' else 'property_bookings_off' end, 'in_app',
          jsonb_build_object('property_id', r.id, 'name', r.name));
end $$;

create or replace function public.admin_set_user_status(p_user uuid, p_status text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  cur text;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select status into cur from public.users where id = p_user for update;
  if not found or p_status not in ('active', 'suspended') then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_status = 'suspended' then
    if p_user = auth.uid() then
      raise exception 'CANNOT_SUSPEND_SELF' using errcode = '42501';
    end if;
    if exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p_user and r.key = 'super_admin') then
      raise exception 'PROTECTED_USER' using errcode = '42501';
    end if;
    if note is null or char_length(note) not between 3 and 500 then
      raise exception 'NOTE_REQUIRED' using errcode = '22023';
    end if;
  end if;
  if cur = p_status then
    return;
  end if;
  update public.users set status = p_status where id = p_user;
  insert into public.notifications (user_id, type, channel, payload)
  values (p_user, case when p_status = 'suspended' then 'account_suspended' else 'account_reactivated' end, 'in_app',
          jsonb_build_object('note', note));
end $$;

create or replace function public.admin_set_flag(p_key text, p_enabled boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.feature_flags set enabled = p_enabled, updated_by = auth.uid() where key = p_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
end $$;

-- Account status and complaints are audited too.
create trigger users_audit after insert or update or delete on public.users
  for each row execute function public.audit_row();
create trigger complaints_audit after insert or update or delete on public.complaints
  for each row execute function public.audit_row();

revoke execute on function public.admin_review_property(uuid, text, text), public.admin_set_property_bookings(uuid, boolean),
  public.admin_set_user_status(uuid, text, text), public.admin_set_flag(text, boolean) from public, anon;
grant execute on function public.admin_review_property(uuid, text, text), public.admin_set_property_bookings(uuid, boolean),
  public.admin_set_user_status(uuid, text, text), public.admin_set_flag(text, boolean) to authenticated, service_role;
