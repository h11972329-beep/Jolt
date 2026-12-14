-- 0042 partner pricing phase 2: «استفسر عن المنتج» — one conversation per owner and product, with attachments.
-- Writes only through these RPCs. The supplier sees the owner's name and city, never a phone or email.

-- 1. Tables.
create table public.supplier_inquiries (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.supplier_products (id) on delete restrict,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  owner_id uuid not null references public.users (id) on delete cascade,
  city_id int not null references public.cities (id),
  status text not null default 'open' check (status in ('open', 'closed')),
  last_sender text not null check (last_sender in ('owner', 'supplier')),
  last_message_at timestamptz not null default now(),
  owner_read_at timestamptz,
  supplier_read_at timestamptz,
  created_at timestamptz not null default now(),
  unique (product_id, owner_id)
);
create index supplier_inquiries_supplier_idx on public.supplier_inquiries (supplier_id, status, last_message_at desc);
create index supplier_inquiries_owner_idx on public.supplier_inquiries (owner_id, last_message_at desc);

create table public.inquiry_messages (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.supplier_inquiries (id) on delete cascade,
  sender_kind text not null check (sender_kind in ('owner', 'supplier')),
  sender_id uuid references public.users (id) on delete set null,
  body text not null default '' check (char_length(body) <= 2000),
  attachments text[] not null default '{}' check (cardinality(attachments) <= 5),
  created_at timestamptz not null default now()
);
create index inquiry_messages_inquiry_idx on public.inquiry_messages (inquiry_id, created_at);
create index inquiry_messages_sender_idx on public.inquiry_messages (sender_id, created_at);

-- 2. Who the caller is in a conversation: 'owner', 'supplier', 'admin' or null.
create or replace function public.inquiry_participant(p_inquiry uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when i.owner_id = auth.uid() then 'owner'
              when public.is_supplier_member(i.supplier_id) then 'supplier'
              when public.is_admin() then 'admin' end
  from public.supplier_inquiries i where i.id = p_inquiry
$$;

alter table public.supplier_inquiries enable row level security;
alter table public.inquiry_messages enable row level security;
create policy supplier_inquiries_read on public.supplier_inquiries for select to authenticated
  using (owner_id = auth.uid() or public.is_supplier_member(supplier_id) or public.is_admin());
create policy inquiry_messages_read on public.inquiry_messages for select to authenticated
  using (public.inquiry_participant(inquiry_id) is not null);
revoke all on public.supplier_inquiries, public.inquiry_messages from anon;
revoke insert, update, delete, truncate on public.supplier_inquiries, public.inquiry_messages from authenticated;
grant select on public.supplier_inquiries, public.inquiry_messages to authenticated;

create trigger supplier_inquiries_audit after insert or update or delete on public.supplier_inquiries
  for each row execute function public.audit_row();

-- 3. Message rules shared by start and send.
create or replace function public.check_inquiry_message(p_inquiry uuid, p_body text, p_files text[]) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  body text := btrim(coalesce(p_body, ''));
  files text[] := coalesce(p_files, '{}');
  f text;
begin
  if char_length(body) > 2000 then
    raise exception 'MESSAGE_TOO_LONG' using errcode = '23514';
  end if;
  if cardinality(files) > 5 then
    raise exception 'TOO_MANY_FILES' using errcode = '23514';
  end if;
  if body = '' and cardinality(files) = 0 then
    raise exception 'MESSAGE_EMPTY' using errcode = '23514';
  end if;
  foreach f in array files loop
    if f is null or f !~ ('^' || p_inquiry::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$') then
      raise exception 'FILE_INVALID' using errcode = '23514';
    end if;
    -- The browser uploads through a signed link issued after the pre-checks; the file must be there.
    if not exists (select 1 from storage.objects o where o.bucket_id = 'inquiry-files' and o.name = f) then
      raise exception 'FILE_MISSING' using errcode = '23514';
    end if;
  end loop;
  if (select count(*) from public.inquiry_messages where sender_id = auth.uid() and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'RATE_LIMITED' using errcode = '23514';
  end if;
  return body;
end $$;

-- 4. Owner: start (or continue) the conversation about a product.
create or replace function public.inquiry_for_product(p_product uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.supplier_inquiries where product_id = p_product and owner_id = auth.uid()
$$;

-- The checks for starting a conversation, run before any attachment upload; gives the existing conversation or null.
create or replace function public.check_start_inquiry(p_product uuid, p_city int) returns uuid
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.require_partner_pricing();
  if public.is_admin() then
    raise exception 'NO_ACCESS' using errcode = '42501';
  end if;
  if not public.product_visible(p_product) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.product_cities(p_product) c
                 where c.city_id = p_city and (c.delivery_available or c.installation_available)) then
    raise exception 'CITY_NOT_SERVED' using errcode = '23514';
  end if;
  return (select id from public.supplier_inquiries where product_id = p_product and owner_id = auth.uid());
end $$;

-- The checks for a new message, run before any attachment upload; gives the caller's side.
create or replace function public.check_send_inquiry(p_inquiry uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  role text := public.inquiry_participant(p_inquiry);
begin
  if role is null or role = 'admin' then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if role = 'owner' then
    perform public.require_partner_pricing();
  end if;
  if not public.product_visible((select product_id from public.supplier_inquiries where id = p_inquiry)) then
    raise exception 'INQUIRY_LOCKED' using errcode = '23514';
  end if;
  return role;
end $$;

create or replace function public.start_inquiry(p_product uuid, p_city int, p_body text, p_files text[], p_id uuid) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  p public.supplier_products;
  iid uuid;
  body text;
  who text;
begin
  perform public.check_start_inquiry(p_product, p_city);
  select * into p from public.supplier_products where id = p_product;
  select id into iid from public.supplier_inquiries where product_id = p_product and owner_id = auth.uid() for update;
  if iid is null then
    iid := coalesce(p_id, gen_random_uuid());
    body := public.check_inquiry_message(iid, p_body, p_files);
    insert into public.supplier_inquiries (id, product_id, supplier_id, owner_id, city_id, last_sender, owner_read_at)
    values (iid, p.id, p.supplier_id, auth.uid(), p_city, 'owner', now());
  else
    body := public.check_inquiry_message(iid, p_body, p_files);
    update public.supplier_inquiries set status = 'open', city_id = p_city, last_sender = 'owner', last_message_at = now(),
      owner_read_at = now() where id = iid;
  end if;
  insert into public.inquiry_messages (inquiry_id, sender_kind, sender_id, body, attachments)
  values (iid, 'owner', auth.uid(), body, coalesce(p_files, '{}'));
  select full_name into who from public.users where id = auth.uid();
  perform public.notify_supplier(p.supplier_id, 'inquiry_new', jsonb_build_object('inquiry_id', iid, 'name', p.name, 'owner_name', who));
  return iid;
end $$;

-- 5. Either side: send, close, mark read.
create or replace function public.send_inquiry_message(p_inquiry uuid, p_body text, p_files text[]) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  i public.supplier_inquiries;
  role text := public.inquiry_participant(p_inquiry);
  body text;
  mid uuid;
  pname text;
begin
  perform public.check_send_inquiry(p_inquiry);
  select * into i from public.supplier_inquiries where id = p_inquiry for update;
  body := public.check_inquiry_message(i.id, p_body, p_files);
  insert into public.inquiry_messages (inquiry_id, sender_kind, sender_id, body, attachments)
  values (i.id, role, auth.uid(), body, coalesce(p_files, '{}')) returning id into mid;
  update public.supplier_inquiries set status = 'open', last_sender = role, last_message_at = now(),
    owner_read_at = case when role = 'owner' then now() else owner_read_at end,
    supplier_read_at = case when role = 'supplier' then now() else supplier_read_at end
  where id = i.id;
  select name into pname from public.supplier_products where id = i.product_id;
  if role = 'owner' then
    perform public.notify_supplier(i.supplier_id, 'inquiry_message', jsonb_build_object('inquiry_id', i.id, 'name', pname, 'from', 'owner'));
  else
    perform public.notify_user(i.owner_id, 'inquiry_message', jsonb_build_object('inquiry_id', i.id, 'name', pname, 'from', 'supplier'));
  end if;
  return mid;
end $$;

create or replace function public.close_inquiry(p_inquiry uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if coalesce(public.inquiry_participant(p_inquiry), 'admin') = 'admin' then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.supplier_inquiries set status = 'closed' where id = p_inquiry;
end $$;

create or replace function public.mark_inquiry_read(p_inquiry uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  role text := public.inquiry_participant(p_inquiry);
begin
  if role is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.supplier_inquiries set
    owner_read_at = case when role = 'owner' then now() else owner_read_at end,
    supplier_read_at = case when role = 'supplier' then now() else supplier_read_at end
  where id = p_inquiry and role <> 'admin';
end $$;

-- 6. Reading: state, one conversation, the caller's list, the supplier's counts.
create or replace function public.inquiry_state(p_inquiry uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  i public.supplier_inquiries;
begin
  if public.inquiry_participant(p_inquiry) is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into i from public.supplier_inquiries where id = p_inquiry;
  return jsonb_build_object('locked', not public.product_visible(i.product_id), 'status', i.status);
end $$;

create or replace function public.inquiry_view(p_inquiry uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  role text := public.inquiry_participant(p_inquiry);
  i public.supplier_inquiries;
begin
  if role is null then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into i from public.supplier_inquiries where id = p_inquiry;
  return jsonb_build_object(
    'id', i.id, 'role', role, 'status', i.status, 'last_sender', i.last_sender, 'created_at', i.created_at,
    'locked', not public.product_visible(i.product_id),
    'product_id', i.product_id, 'product_name', (select name from public.supplier_products where id = i.product_id),
    'cover_path', (select path from public.product_images where product_id = i.product_id order by is_cover desc, sort_order limit 1),
    'supplier_name', (select trade_name from public.suppliers where id = i.supplier_id),
    'owner_name', (select full_name from public.users where id = i.owner_id),
    'city_id', i.city_id, 'city', (select name_ar from public.cities where id = i.city_id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender_kind', m.sender_kind, 'body', m.body,
        'attachments', to_jsonb(m.attachments), 'created_at', m.created_at) order by m.created_at, m.id)
      from public.inquiry_messages m where m.inquiry_id = i.id), '[]'));
end $$;

create or replace function public.my_inquiries(p_filter text) returns setof jsonb
language sql stable security definer set search_path = public as $$
  with me as (select public.my_supplier_id() sid),
  rows as (
    select i.*, case when me.sid is not null then 'supplier' else 'owner' end side
    from public.supplier_inquiries i, me
    where (me.sid is not null and i.supplier_id = me.sid) or (me.sid is null and i.owner_id = auth.uid())
  )
  select jsonb_build_object(
    'id', r.id, 'product_id', r.product_id, 'status', r.status, 'last_sender', r.last_sender, 'last_message_at', r.last_message_at,
    'product_name', p.name,
    'cover_path', (select path from public.product_images where product_id = r.product_id order by is_cover desc, sort_order limit 1),
    'supplier_name', s.trade_name, 'owner_name', u.full_name, 'city', ci.name_ar,
    'waiting', r.status = 'open' and r.last_sender = 'owner',
    'unread', r.last_sender <> r.side and r.last_message_at > coalesce(case r.side when 'owner' then r.owner_read_at else r.supplier_read_at end, '-infinity'))
  from rows r
  join public.supplier_products p on p.id = r.product_id
  join public.suppliers s on s.id = r.supplier_id
  join public.users u on u.id = r.owner_id
  join public.cities ci on ci.id = r.city_id
  where case coalesce(p_filter, 'all') when 'waiting' then r.status = 'open' and r.last_sender = 'owner'
                                      when 'closed' then r.status = 'closed' else true end
  order by r.last_message_at desc
  limit 200
$$;

create or replace function public.supplier_inquiry_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('open', count(*) filter (where status = 'open'),
                            'waiting', count(*) filter (where status = 'open' and last_sender = 'owner'))
  from public.supplier_inquiries where supplier_id = public.require_supplier()
$$;

-- 7. A product with inquiries can only be hidden, not deleted (spec phase 1, "Delete").
create or replace function public.delete_product(p_product uuid) returns text[]
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
  paths text[];
begin
  if exists (select 1 from public.supplier_inquiries where product_id = r.id) then
    raise exception 'HAS_INQUIRIES' using errcode = '23514';
  end if;
  select coalesce(array_agg(path order by sort_order), '{}') into paths from public.product_images where product_id = r.id;
  delete from public.supplier_products where id = r.id;
  return paths;
end $$;

-- 8. Attachments: a private bucket. The browser uploads through signed links the server issues after the checks; participants read.
create or replace function public.can_read_inquiry_object(name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  head text := split_part(name, '/', 1);
begin
  if head !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.inquiry_participant(head::uuid) is not null;
end $$;

do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('inquiry-files', 'inquiry-files', false, 10 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do nothing;
  create policy jolt_inquiry_files_select on storage.objects for select to authenticated
    using (bucket_id = 'inquiry-files' and public.can_read_inquiry_object(name));
end $$;

-- 9. Grants.
do $$
declare f text;
begin
  foreach f in array array['public.inquiry_participant(uuid)', 'public.inquiry_for_product(uuid)',
    'public.start_inquiry(uuid, int, text, text[], uuid)', 'public.send_inquiry_message(uuid, text, text[])',
    'public.close_inquiry(uuid)', 'public.mark_inquiry_read(uuid)', 'public.inquiry_state(uuid)', 'public.inquiry_view(uuid)',
    'public.my_inquiries(text)', 'public.check_start_inquiry(uuid, int)', 'public.check_send_inquiry(uuid)', 'public.supplier_inquiry_counts()', 'public.can_read_inquiry_object(text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke execute on function public.check_inquiry_message(uuid, text, text[]) from public, anon, authenticated';
end $$;
