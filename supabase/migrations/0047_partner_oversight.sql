-- 0047 partner pricing phase 5a: complaints on purchase orders, supplier reviews, misleading-offer reports.
-- Jolt holds no money: a complaint's decision is a note to both parties. Nothing here touches stays or bookings.

-- 1. Complaints.
create type public.complaint_kind as enum ('not_delivered', 'damaged', 'not_as_described', 'payment', 'other');
create type public.complaint_status as enum ('open', 'in_review', 'resolved', 'rejected');
create sequence public.order_complaint_ref_seq start 1000001;

create table public.order_complaints (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('JC' || lpad(nextval('public.order_complaint_ref_seq')::text, 7, '0')),
  order_id uuid not null references public.supplier_orders (id) on delete cascade,
  opened_by uuid references public.users (id) on delete set null,
  side text not null check (side in ('owner', 'supplier')),
  kind public.complaint_kind not null,
  description text not null check (char_length(description) between 10 and 2000),
  status public.complaint_status not null default 'open',
  decision_note text check (char_length(decision_note) <= 1000),
  decided_by uuid references public.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index order_complaints_one_open_idx on public.order_complaints (order_id, side) where status in ('open', 'in_review');
create index order_complaints_status_idx on public.order_complaints (status, created_at desc);
create trigger order_complaints_touch before update on public.order_complaints for each row execute function public.touch_updated_at();
create trigger order_complaints_audit after insert or update or delete on public.order_complaints
  for each row execute function public.audit_row();

create table public.complaint_messages (
  id bigint generated always as identity primary key,
  complaint_id uuid not null references public.order_complaints (id) on delete cascade,
  author_id uuid references public.users (id) on delete set null,
  side text not null check (side in ('owner', 'supplier', 'admin')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index complaint_messages_idx on public.complaint_messages (complaint_id, id);

-- The caller's side on an order: 'owner', 'supplier', 'admin', or «not found».
create or replace function public.complaint_party(p_order uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  o public.supplier_orders;
begin
  select * into o from public.supplier_orders where id = p_order;
  if found and o.owner_id = auth.uid() then return 'owner'; end if;
  if found and public.is_supplier_member(o.supplier_id) then return 'supplier'; end if;
  if found and public.is_admin() then return 'admin'; end if;
  raise exception 'NOT_FOUND' using errcode = 'P0002';
end $$;

-- Tells the parties (and, for a new complaint, the admins) what changed; never the actor themselves.
create or replace function public.complaint_notify(p_id uuid, p_type text, p_actor text, p_event text default 'status') returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  k public.order_complaints;
  o public.supplier_orders;
  payload jsonb;
begin
  select * into k from public.order_complaints where id = p_id;
  select * into o from public.supplier_orders where id = k.order_id;
  payload := jsonb_build_object('complaint_id', k.id, 'reference', k.reference, 'status', k.status, 'order_reference', o.reference,
    'name', o.product_name, 'event', p_event);
  if p_actor <> 'owner' then
    perform public.notify_user(o.owner_id, p_type, payload || jsonb_build_object('to', 'owner'));
  end if;
  if p_actor <> 'supplier' then
    perform public.notify_supplier(o.supplier_id, p_type, payload || jsonb_build_object('to', 'supplier'));
  end if;
  if p_type = 'complaint_new' or p_actor <> 'admin' then
    perform public.notify_admins(p_type, payload || jsonb_build_object('to', 'admin'));
  end if;
end $$;

create or replace function public.open_complaint(p_order uuid, p_kind text, p_description text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  my_side text := public.complaint_party(p_order);
  body text := btrim(coalesce(p_description, ''));
  kid uuid;
begin
  if my_side = 'admin' then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_kind is null or p_kind not in ('not_delivered', 'damaged', 'not_as_described', 'payment', 'other') then
    raise exception 'KIND_INVALID' using errcode = '23514';
  end if;
  if char_length(body) not between 10 and 2000 then
    raise exception 'COMPLAINT_TEXT_INVALID' using errcode = '23514';
  end if;
  perform 1 from public.supplier_orders where id = p_order for update;
  if exists (select 1 from public.order_complaints where order_id = p_order and order_complaints.side = my_side
             and status in ('open', 'in_review')) then
    raise exception 'COMPLAINT_OPEN' using errcode = '23514';
  end if;
  insert into public.order_complaints (order_id, opened_by, side, kind, description)
  values (p_order, auth.uid(), my_side, p_kind::public.complaint_kind, body) returning id into kid;
  insert into public.complaint_messages (complaint_id, author_id, side, body) values (kid, auth.uid(), my_side, body);
  perform public.complaint_notify(kid, 'complaint_new', my_side);
  return kid;
end $$;

create or replace function public.complaint_message(p_id uuid, p_body text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  k public.order_complaints;
  my_side text;
  body text := btrim(coalesce(p_body, ''));
begin
  select * into k from public.order_complaints where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  my_side := public.complaint_party(k.order_id);
  if k.status not in ('open', 'in_review') then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if char_length(body) not between 1 and 2000 then
    raise exception 'MESSAGE_INVALID' using errcode = '23514';
  end if;
  insert into public.complaint_messages (complaint_id, author_id, side, body) values (k.id, auth.uid(), my_side, body);
  update public.order_complaints set updated_at = now() where id = k.id;
  perform public.complaint_notify(k.id, 'complaint_update', my_side, 'message');
end $$;

create or replace function public.admin_complaint_status(p_id uuid, p_status text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  k public.order_complaints;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  select * into k from public.order_complaints where id = p_id for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if k.status not in ('open', 'in_review') or p_status not in ('in_review', 'resolved', 'rejected')
     or (p_status = 'in_review' and k.status = 'in_review') then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if p_status in ('resolved', 'rejected') and (note is null or char_length(note) not between 3 and 1000) then
    raise exception 'NOTE_REQUIRED' using errcode = '23514';
  end if;
  update public.order_complaints set status = p_status::public.complaint_status,
    decision_note = case when p_status = 'in_review' then decision_note else note end,
    decided_by = case when p_status = 'in_review' then decided_by else auth.uid() end,
    decided_at = case when p_status = 'in_review' then decided_at else now() end
  where id = k.id;
  if p_status <> 'in_review' then
    insert into public.complaint_messages (complaint_id, author_id, side, body) values (k.id, auth.uid(), 'admin', note);
  end if;
  perform public.complaint_notify(k.id, 'complaint_update', 'admin');
end $$;

create or replace function public.complaint_json(k public.order_complaints) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(k) - 'opened_by' - 'decided_by' || jsonb_build_object(
    'order_reference', o.reference, 'product_name', o.product_name, 'order_status', o.status,
    'owner_name', (select full_name from public.users where id = o.owner_id),
    'supplier_name', (select trade_name from public.suppliers where id = o.supplier_id))
  from public.supplier_orders o where o.id = k.order_id
$$;

create or replace function public.complaint_view(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  k public.order_complaints;
begin
  select * into k from public.order_complaints where id = p_id;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  return public.complaint_json(k) || jsonb_build_object('role', public.complaint_party(k.order_id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('side', m.side, 'body', m.body, 'at', m.created_at) order by m.id)
                          from public.complaint_messages m where m.complaint_id = k.id), '[]'));
end $$;

create or replace function public.order_complaints_for(p_order uuid) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.complaint_party(p_order);
  return query select public.complaint_json(k) from public.order_complaints k where k.order_id = p_order order by k.created_at;
end $$;

create or replace function public.my_complaints() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select public.complaint_json(k) from public.order_complaints k join public.supplier_orders o on o.id = k.order_id
  where o.owner_id = auth.uid() or public.is_supplier_member(o.supplier_id)
  order by k.updated_at desc limit 200
$$;

create or replace function public.admin_complaints(p_status text) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  return query select public.complaint_json(k) from public.order_complaints k
    where coalesce(nullif(p_status, ''), 'all') = 'all' or k.status::text = p_status
       or (p_status = 'active' and k.status in ('open', 'in_review'))
    order by k.updated_at desc limit 300;
end $$;

-- 2. Reviews: the owner rates a completed order once; the supplier may reply once; the admin may hide.
create table public.supplier_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.supplier_orders (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  owner_id uuid references public.users (id) on delete set null,
  stars int not null check (stars between 1 and 5),
  comment text check (char_length(comment) <= 500),
  reply text check (char_length(reply) <= 500),
  replied_at timestamptz,
  hidden boolean not null default false,
  hidden_note text check (char_length(hidden_note) <= 500),
  created_at timestamptz not null default now()
);
create index supplier_reviews_supplier_idx on public.supplier_reviews (supplier_id, created_at desc) where not hidden;
create trigger supplier_reviews_audit after insert or update or delete on public.supplier_reviews
  for each row execute function public.audit_row();

create or replace function public.review_order(p_order uuid, p_stars int, p_comment text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  o public.supplier_orders := public.order_for(p_order, 'owner');
  note text := nullif(btrim(coalesce(p_comment, '')), '');
  rid uuid;
begin
  if o.status <> 'completed' then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'STARS_INVALID' using errcode = '23514';
  end if;
  if char_length(note) > 500 then
    raise exception 'NOTE_TOO_LONG' using errcode = '23514';
  end if;
  if exists (select 1 from public.supplier_reviews where order_id = o.id) then
    raise exception 'ALREADY_REVIEWED' using errcode = '23514';
  end if;
  insert into public.supplier_reviews (order_id, supplier_id, owner_id, stars, comment)
  values (o.id, o.supplier_id, auth.uid(), p_stars, note) returning id into rid;
  perform public.notify_supplier(o.supplier_id, 'review_new', jsonb_build_object('order_id', o.id, 'reference', o.reference,
    'name', o.product_name, 'stars', p_stars));
  return rid;
end $$;

create or replace function public.reply_review(p_review uuid, p_body text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_reviews;
  body text := btrim(coalesce(p_body, ''));
begin
  select * into r from public.supplier_reviews where id = p_review for update;
  if not found or not public.is_supplier_member(r.supplier_id) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.reply is not null then
    raise exception 'ALREADY_REPLIED' using errcode = '23514';
  end if;
  if char_length(body) not between 1 and 500 then
    raise exception 'MESSAGE_INVALID' using errcode = '23514';
  end if;
  update public.supplier_reviews set reply = body, replied_at = now() where id = r.id;
end $$;

create or replace function public.admin_hide_review(p_review uuid, p_hidden boolean, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if p_hidden and (note is null or char_length(note) not between 3 and 500) then
    raise exception 'NOTE_REQUIRED' using errcode = '23514';
  end if;
  update public.supplier_reviews set hidden = p_hidden, hidden_note = case when p_hidden then note end where id = p_review;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
end $$;

-- The average shows only from three visible reviews; below that, just the count.
create or replace function public.supplier_rating(p_supplier uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('count', count(*), 'avg', case when count(*) >= 3 then round(avg(stars), 1) end)
  from public.supplier_reviews where supplier_id = p_supplier and not hidden
$$;

create or replace function public.supplier_reviews_for(p_supplier uuid) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if p_supplier is null or not (public.is_admin() or public.is_supplier_member(p_supplier)) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  return query select jsonb_build_object('id', r.id, 'stars', r.stars, 'comment', r.comment, 'reply', r.reply, 'created_at', r.created_at,
      'product_name', o.product_name, 'hidden', r.hidden)
    from public.supplier_reviews r join public.supplier_orders o on o.id = r.order_id
    where r.supplier_id = p_supplier and (not r.hidden or public.is_admin())
    order by r.created_at desc limit 100;
end $$;

create or replace function public.order_review(p_order uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.complaint_party(p_order);
  return (select to_jsonb(r) - 'owner_id' from public.supplier_reviews r where r.order_id = p_order);
end $$;

-- 3. Misleading-offer reports: the reporter is visible to admins only.
create table public.offer_reports (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  reporter_id uuid not null references public.users (id) on delete cascade,
  reason text not null check (char_length(reason) between 10 and 500),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  admin_note text check (char_length(admin_note) <= 500),
  resolved_by uuid references public.users (id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (product_id, reporter_id)
);
create index offer_reports_status_idx on public.offer_reports (status, created_at desc);
create trigger offer_reports_audit after insert or update or delete on public.offer_reports
  for each row execute function public.audit_row();

create or replace function public.report_offer(p_product uuid, p_reason text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  reason text := btrim(coalesce(p_reason, ''));
  rid uuid;
begin
  perform public.require_partner_pricing();
  if not public.product_visible(p_product) or public.my_supplier_id() is not null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if char_length(reason) not between 10 and 500 then
    raise exception 'REPORT_TEXT_INVALID' using errcode = '23514';
  end if;
  if exists (select 1 from public.offer_reports where product_id = p_product and reporter_id = auth.uid()) then
    raise exception 'ALREADY_REPORTED' using errcode = '23514';
  end if;
  insert into public.offer_reports (product_id, reporter_id, reason) values (p_product, auth.uid(), reason) returning id into rid;
  perform public.notify_admins('report_new', jsonb_build_object('report_id', rid,
    'name', (select name from public.supplier_products where id = p_product)));
  return rid;
end $$;

create or replace function public.admin_reports(p_status text) returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  return query select to_jsonb(r) || jsonb_build_object('product_name', p.name, 'supplier_id', p.supplier_id,
      'supplier_name', s.trade_name, 'reporter_name', u.full_name,
      'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'value', o.value, 'admin_flag', o.admin_flag))
                          from public.partner_offers o where o.product_id = p.id), '[]'))
    from public.offer_reports r join public.supplier_products p on p.id = r.product_id
    join public.suppliers s on s.id = p.supplier_id left join public.users u on u.id = r.reporter_id
    where coalesce(nullif(p_status, ''), 'all') = 'all' or r.status = p_status
    order by r.created_at desc limit 300;
end $$;

create or replace function public.admin_resolve_report(p_id uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if p_decision not in ('actioned', 'dismissed') or char_length(note) > 500 then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
  update public.offer_reports set status = p_decision, admin_note = note, resolved_by = auth.uid(), resolved_at = now()
  where id = p_id and status = 'open';
  if not found then
    raise exception 'BAD_STATE' using errcode = '23514';
  end if;
end $$;

-- 4. RLS (select only) and grants.
alter table public.order_complaints enable row level security;
alter table public.complaint_messages enable row level security;
alter table public.supplier_reviews enable row level security;
alter table public.offer_reports enable row level security;
create policy order_complaints_read on public.order_complaints for select to authenticated
  using (public.is_admin() or exists (select 1 from public.supplier_orders o where o.id = order_id
         and (o.owner_id = auth.uid() or public.is_supplier_member(o.supplier_id))));
create policy complaint_messages_read on public.complaint_messages for select to authenticated
  using (exists (select 1 from public.order_complaints k join public.supplier_orders o on o.id = k.order_id where k.id = complaint_id
         and (public.is_admin() or o.owner_id = auth.uid() or public.is_supplier_member(o.supplier_id))));
create policy supplier_reviews_read on public.supplier_reviews for select to authenticated
  using (public.is_admin() or owner_id = auth.uid() or public.is_supplier_member(supplier_id));
create policy offer_reports_admin on public.offer_reports for select to authenticated using (public.is_admin());
revoke all on public.order_complaints, public.complaint_messages, public.supplier_reviews, public.offer_reports from anon;
revoke insert, update, delete, truncate on public.order_complaints, public.complaint_messages, public.supplier_reviews,
  public.offer_reports from authenticated;
grant select on public.order_complaints, public.complaint_messages, public.supplier_reviews, public.offer_reports to authenticated;

do $$
declare f text;
begin
  foreach f in array array['public.open_complaint(uuid, text, text)', 'public.complaint_message(uuid, text)',
    'public.admin_complaint_status(uuid, text, text)', 'public.complaint_view(uuid)', 'public.order_complaints_for(uuid)',
    'public.my_complaints()', 'public.admin_complaints(text)', 'public.review_order(uuid, int, text)', 'public.reply_review(uuid, text)',
    'public.admin_hide_review(uuid, boolean, text)', 'public.supplier_rating(uuid)', 'public.supplier_reviews_for(uuid)',
    'public.order_review(uuid)', 'public.report_offer(uuid, text)', 'public.admin_reports(text)',
    'public.admin_resolve_report(uuid, text, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.complaint_party(uuid)', 'public.complaint_notify(uuid, text, text, text)',
    'public.complaint_json(public.order_complaints)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
