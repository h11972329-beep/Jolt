-- Phase 10: complaints from guests (by tracking token), owners and providers; admin support queues; dashboard numbers;
-- map points. Admin functions answer NOT_FOUND to anyone else.

alter table public.complaints
  add column reporter_kind text not null default 'user' check (reporter_kind in ('guest', 'owner', 'provider', 'user')),
  add column property_id uuid references public.properties (id) on delete set null;
drop index public.complaints_status_idx;
create index complaints_status_idx on public.complaints (status, created_at);
create index complaints_booking_idx on public.complaints (booking_id) where booking_id is not null;
create index complaints_order_idx on public.complaints (service_order_id) where service_order_id is not null;
create index complaints_property_idx on public.complaints (property_id) where property_id is not null;
create index complaints_reporter_idx on public.complaints (reporter_user_id) where reporter_user_id is not null;

-- Complaints are filed through the functions below (validated, rate-limited), never by direct insert.
drop policy complaints_self_insert on public.complaints;
revoke insert, update, delete on public.complaints from anon;

create or replace function public.complaint_text_ok(p_subject text, p_body text) returns void
language plpgsql immutable set search_path = public as $$
begin
  if char_length(btrim(coalesce(p_subject, ''))) not between 3 and 120 then
    raise exception 'SUBJECT_INVALID' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 10 and 2000 then
    raise exception 'BODY_INVALID' using errcode = '22023';
  end if;
end $$;

create or replace function public.guest_file_complaint(p_token text, p_subject text, p_body text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  bk uuid; so uuid; prop uuid; ph text; open_n int;
begin
  select b.id, b.property_id, g.phone into bk, prop, ph
  from public.bookings b join public.booking_guests g on g.booking_id = b.id
  where b.tracking_token = p_token;
  if bk is null then
    select o.id, o.property_id, o.guest_phone into so, prop, ph from public.service_orders o where o.tracking_token = p_token;
  end if;
  if bk is null and so is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.complaint_text_ok(p_subject, p_body);
  select count(*) into open_n from public.complaints c
  where c.status in ('open', 'in_progress') and (c.booking_id = bk or c.service_order_id = so);
  if open_n >= 3 then
    raise exception 'TOO_MANY_OPEN' using errcode = '23514';
  end if;
  insert into public.complaints (reporter_phone, booking_id, service_order_id, property_id, subject, body, reporter_kind)
  values (ph, bk, so, prop, btrim(p_subject), btrim(p_body), 'guest');
  return 'ok';
end $$;

create or replace function public.guest_complaints(p_token text)
returns table (id uuid, subject text, status text, resolution text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.subject, c.status, c.resolution, c.created_at
  from public.complaints c
  where c.reporter_kind = 'guest' and p_token is not null and (
    c.booking_id = (select b.id from public.bookings b where b.tracking_token = p_token)
    or c.service_order_id = (select o.id from public.service_orders o where o.tracking_token = p_token))
  order by c.created_at desc
$$;

create or replace function public.file_complaint(p_subject text, p_body text, p_booking uuid default null) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  me uuid := auth.uid(); kind text; prop uuid; new_id uuid; open_n int;
begin
  if me is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_booking is not null then
    select b.property_id into prop from public.bookings b where b.id = p_booking;
    if prop is null or not public.owns_property(prop) then
      raise exception 'NOT_FOUND' using errcode = 'P0002';
    end if;
  end if;
  perform public.complaint_text_ok(p_subject, p_body);
  select count(*) into open_n from public.complaints c where c.reporter_user_id = me and c.status in ('open', 'in_progress');
  if open_n >= 3 then
    raise exception 'TOO_MANY_OPEN' using errcode = '23514';
  end if;
  kind := case when public.has_role('owner') then 'owner' when public.has_role('provider') then 'provider' else 'user' end;
  insert into public.complaints (reporter_user_id, booking_id, property_id, subject, body, reporter_kind)
  values (me, p_booking, prop, btrim(p_subject), btrim(p_body), kind)
  returning id into new_id;
  return new_id;
end $$;

create or replace function public.admin_update_complaint(p_id uuid, p_status text, p_resolution text default null,
                                                         p_take boolean default false) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  res text := nullif(btrim(coalesce(p_resolution, '')), '');
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into r from public.complaints where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_status not in ('open', 'in_progress', 'resolved', 'closed') then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  if res is not null and char_length(res) not between 3 and 2000 then
    raise exception 'RESOLUTION_REQUIRED' using errcode = '22023';
  end if;
  if p_status = 'resolved' and res is null then
    raise exception 'RESOLUTION_REQUIRED' using errcode = '22023';
  end if;
  update public.complaints
  set status = p_status, resolution = coalesce(res, resolution),
      assigned_to = case when p_take then auth.uid() else assigned_to end, updated_at = now()
  where id = r.id;
  if p_status = 'resolved' and r.status <> 'resolved' then
    if r.reporter_user_id is not null then
      insert into public.notifications (user_id, type, channel, payload)
      values (r.reporter_user_id, 'complaint_resolved', 'in_app', jsonb_build_object('subject', r.subject, 'resolution', res));
    elsif r.reporter_phone is not null then
      insert into public.notifications (phone, type, channel, payload)
      values (r.reporter_phone, 'complaint_resolved', 'sms', jsonb_build_object('subject', r.subject, 'resolution', res));
    end if;
  end if;
end $$;

create or replace function public.admin_update_inquiry(p_id uuid, p_status text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_status not in ('new', 'contacted', 'closed') then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  update public.inquiries set status = p_status where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
end $$;

create or replace function public.admin_dashboard_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  since timestamptz := now() - interval '30 days';
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'owners', (select count(*) from public.user_roles ur join public.roles r on r.id = ur.role_id where r.key = 'owner'),
    'providers', (select count(*) from public.service_providers),
    'properties', (select jsonb_build_object(
        'draft', count(*) filter (where status = 'draft'),
        'pending_review', count(*) filter (where status = 'pending_review'),
        'active', count(*) filter (where status = 'active'),
        'suspended', count(*) filter (where status = 'suspended'),
        'bookable', count(*) filter (where status = 'active' and bookings_enabled)) from public.properties),
    'bookings_30d', (select jsonb_build_object(
        'total', count(*),
        'confirmed', count(*) filter (where status in ('confirmed', 'completed')),
        'cancelled', count(*) filter (where status in ('cancelled', 'rejected'))) from public.bookings where created_at >= since and not is_test),
    'orders_30d', (select jsonb_build_object(
        'total', count(*), 'completed', count(*) filter (where status = 'completed')) from public.service_orders where created_at >= since and not is_test),
    'collected', (select coalesce(sum(p.amount), 0) - coalesce((select sum(rf.amount) from public.refunds rf join public.payments p2 on p2.id = rf.payment_id
                    where rf.status = 'sent' and not p2.is_test), 0)
                  from public.payments p where not p.is_test and p.status in ('paid', 'partially_refunded', 'refunded')),
    'platform_earnings', (select coalesce(sum(amount), 0) from public.ledger_entries where account = 'platform' and not is_test),
    'subscriptions', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.subscriptions group by status) s),
    'complaints_open', (select count(*) from public.complaints where status in ('open', 'in_progress')),
    'inquiries_new', (select count(*) from public.inquiries where status = 'new'));
end $$;

create or replace function public.admin_map_points() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'properties', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug, 'status', p.status,
        'bookings_enabled', p.bookings_enabled, 'lat', p.lat, 'lng', p.lng, 'city', ci.name_ar) order by p.created_at)
      from public.properties p join public.cities ci on ci.id = p.city_id), '[]'::jsonb),
    'provider_cities', coalesce((select jsonb_agg(jsonb_build_object('city', ci.name_ar, 'lat', ci.lat, 'lng', ci.lng, 'count', x.n) order by x.n desc)
      from (select base_city_id, count(*) n from public.service_providers where status = 'approved' and base_city_id is not null
            group by base_city_id) x join public.cities ci on ci.id = x.base_city_id), '[]'::jsonb));
end $$;

revoke execute on function public.complaint_text_ok(text, text), public.guest_file_complaint(text, text, text),
  public.guest_complaints(text), public.file_complaint(text, text, uuid),
  public.admin_update_complaint(uuid, text, text, boolean), public.admin_update_inquiry(uuid, text),
  public.admin_dashboard_stats(), public.admin_map_points() from public, anon;
grant execute on function public.guest_file_complaint(text, text, text), public.guest_complaints(text)
  to anon, authenticated, service_role;
grant execute on function public.file_complaint(text, text, uuid), public.admin_update_complaint(uuid, text, text, boolean),
  public.admin_update_inquiry(uuid, text), public.admin_dashboard_stats(), public.admin_map_points() to authenticated, service_role;
