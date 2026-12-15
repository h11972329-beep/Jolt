-- Messages from Jolt to its users (in the bell and as a phone notification), and the admin's monthly growth and revenue.

create table public.platform_messages (
  id uuid primary key default gen_random_uuid(),
  audience text not null check (audience in ('all', 'owners', 'suppliers', 'providers', 'user')),
  target_user uuid references public.users (id) on delete set null,
  title text not null check (char_length(title) between 3 and 80),
  body text not null check (char_length(body) between 3 and 1000),
  recipients int not null default 0,
  sent_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.platform_messages enable row level security;
create policy platform_messages_admin on public.platform_messages for select to authenticated using (public.is_admin());
revoke all on public.platform_messages from anon;
create trigger platform_messages_audit after insert or update or delete on public.platform_messages
  for each row execute function public.audit_row();

-- Sends one message to an audience of active accounts (Jolt admins are never recipients, except when picked by name).
create or replace function public.admin_send_message(p_audience text, p_user uuid, p_title text, p_body text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  t text := btrim(coalesce(p_title, ''));
  b text := btrim(coalesce(p_body, ''));
  mid uuid;
  n int;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if p_audience is null or p_audience not in ('all', 'owners', 'suppliers', 'providers', 'user')
     or char_length(t) not between 3 and 80 or char_length(b) not between 3 and 1000
     or (p_audience = 'user') <> (p_user is not null) then
    raise exception 'MESSAGE_INVALID' using errcode = '23514';
  end if;
  if p_audience = 'user' and not exists (select 1 from public.users where id = p_user and status = 'active') then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  insert into public.platform_messages (audience, target_user, title, body, sent_by)
  values (p_audience, p_user, t, b, auth.uid()) returning id into mid;
  insert into public.notifications (user_id, type, channel, payload)
  select u.id, 'platform_message', 'in_app', jsonb_build_object('title', t, 'body', b, 'message_id', mid)
  from public.users u
  where u.status = 'active' and (
    (p_audience = 'user' and u.id = p_user)
    or (p_audience <> 'user' and exists (
      select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
      where ur.user_id = u.id and r.key::text = any (case p_audience
        when 'all' then array['owner', 'provider', 'supplier']
        when 'owners' then array['owner'] when 'suppliers' then array['supplier'] else array['provider'] end))
      and not exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
                      where ur.user_id = u.id and r.key = 'super_admin')));
  get diagnostics n = row_count;
  update public.platform_messages set recipients = n where id = mid;
  return jsonb_build_object('id', mid, 'recipients', n);
end $$;

-- Up to 10 active accounts matching a name or email, for sending to one person.
create or replace function public.admin_find_accounts(p_q text) returns setof jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', u.id, 'name', u.full_name, 'email', u.email,
    'roles', (select coalesce(array_agg(r.key::text order by r.key::text), '{}') from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = u.id))
  from public.users u
  where public.is_admin() and u.status = 'active' and char_length(btrim(coalesce(p_q, ''))) >= 2
    and (u.full_name ilike '%' || btrim(p_q) || '%' or u.email::text ilike '%' || btrim(p_q) || '%')
  order by u.full_name limit 10
$$;

create or replace function public.admin_messages() returns setof jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', m.id, 'audience', m.audience, 'title', m.title, 'body', m.body, 'recipients', m.recipients,
    'created_at', m.created_at, 'target', (select coalesce(nullif(u.full_name, ''), u.email::text) from public.users u where u.id = m.target_user))
  from public.platform_messages m
  where public.is_admin()
  order by m.created_at desc limit 50
$$;

-- The last 12 months (Riyadh time), oldest first: new chalets, owners, suppliers and providers;
-- confirmed subscription payments and Jolt's net share of orders (halalas). Test money is left out.
create or replace function public.admin_growth() returns setof jsonb
language sql stable security definer set search_path = public as $$
  with months as (
    select generate_series(date_trunc('month', now() at time zone 'Asia/Riyadh') - interval '11 months',
                           date_trunc('month', now() at time zone 'Asia/Riyadh'), interval '1 month') as m
  ), roles_by as (
    select date_trunc('month', ur.created_at at time zone 'Asia/Riyadh') m, r.key::text k, count(*) n
    from public.user_roles ur join public.roles r on r.id = ur.role_id group by 1, 2
  )
  select jsonb_build_object('month', to_char(mo.m, 'YYYY-MM'),
    'chalets', (select count(*) from public.properties p where p.status <> 'draft' and date_trunc('month', p.created_at at time zone 'Asia/Riyadh') = mo.m),
    'owners', coalesce((select n from roles_by where m = mo.m and k = 'owner'), 0),
    'suppliers', coalesce((select n from roles_by where m = mo.m and k = 'supplier'), 0),
    'providers', coalesce((select n from roles_by where m = mo.m and k = 'provider'), 0),
    'subscriptions', (select coalesce(sum(py.amount), 0) from public.payments py where py.purpose = 'subscription' and py.status = 'paid'
                      and not py.is_test and date_trunc('month', coalesce(py.verified_at, py.created_at) at time zone 'Asia/Riyadh') = mo.m),
    'share', (select coalesce(sum(le.amount), 0) from public.ledger_entries le where le.account = 'platform' and not le.is_test
              and date_trunc('month', le.created_at at time zone 'Asia/Riyadh') = mo.m))
  from months mo
  where public.is_admin()
  order by mo.m
$$;

do $$
declare f text;
begin
  foreach f in array array['public.admin_send_message(text, uuid, text, text)', 'public.admin_find_accounts(text)',
                           'public.admin_messages()', 'public.admin_growth()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
