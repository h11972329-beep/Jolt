-- Service deposits. A service provider may ask that guests pay a deposit, set by Jolt, by bank transfer to Jolt's
-- account; the rest is paid in cash on arrival. Jolt holds the deposit: it is refunded to the guest when the provider
-- declines, the order lapses, or the provider is more than an hour late (the guest asks, Jolt decides); once the
-- service is done Jolt pays it to the provider with the usual settlements. The order RPCs and statuses are unchanged:
-- deposits live in their own table, attached and moved by triggers on service_orders.

alter table public.service_providers add column deposit_required boolean not null default false;

-- 1. Jolt's terms: one row, edited by admins only.
create table public.service_deposit_settings (
  id boolean primary key default true check (id),
  active boolean not null default true,
  amount bigint not null check (amount between 100 and 100000),
  iban text not null check (iban ~ '^SA[0-9]{22}$'),
  beneficiary text not null check (char_length(beneficiary) between 2 and 80),
  bank_name text not null check (char_length(bank_name) between 2 and 60),
  late_minutes int not null default 60 check (late_minutes between 15 and 240),
  updated_at timestamptz not null default now()
);
insert into public.service_deposit_settings (amount, iban, beneficiary, bank_name)
values (5000, 'SA1236036036040788795786', 'Ali', 'بنك D360');
alter table public.service_deposit_settings enable row level security;
create policy service_deposit_settings_admin on public.service_deposit_settings for select to authenticated using (public.is_admin());
revoke all on public.service_deposit_settings from anon;
create trigger service_deposit_settings_audit after insert or update or delete on public.service_deposit_settings
  for each row execute function public.audit_row();

-- 2. One deposit per order that needs one.
create table public.order_deposits (
  order_id uuid primary key references public.service_orders (id) on delete cascade,
  amount bigint not null check (amount > 0),
  account jsonb not null,
  status text not null default 'awaiting_receipt' check (status in
    ('awaiting_receipt', 'received', 'refund_requested', 'refund_due', 'refunded', 'release_due', 'released', 'void')),
  receipt_path text,
  receipt_at timestamptz,
  confirmed_at timestamptz,
  refund_reason text check (char_length(refund_reason) <= 300),
  admin_note text check (char_length(admin_note) <= 300),
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index order_deposits_status on public.order_deposits (status);
alter table public.order_deposits enable row level security;
create policy order_deposits_read on public.order_deposits for select to authenticated
  using (public.is_admin() or exists (select 1 from public.service_orders o where o.id = order_id and public.is_provider_user(o.provider_id)));
revoke all on public.order_deposits from anon;
revoke insert, update, delete on public.order_deposits from authenticated;
create trigger order_deposits_audit after insert or update or delete on public.order_deposits
  for each row execute function public.audit_row();

-- 3. Attach on creation (cash orders of a provider who asks for a deposit, while Jolt's terms are on).
create or replace function public.attach_order_deposit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s public.service_deposit_settings;
begin
  if new.payment_method <> 'cash' or not exists (select 1 from public.service_providers where id = new.provider_id and deposit_required) then
    return null;
  end if;
  select * into s from public.service_deposit_settings where id and active;
  if found then
    insert into public.order_deposits (order_id, amount, account)
    values (new.id, least(s.amount, new.total), jsonb_build_object('iban', s.iban, 'beneficiary', s.beneficiary, 'bank', s.bank_name));
  end if;
  return null;
end $$;
create trigger service_orders_deposit after insert on public.service_orders
  for each row execute function public.attach_order_deposit();

-- 4. Follow the order: declined or lapsed → refund due (if the guest sent a receipt) or void; done → release due.
create or replace function public.follow_order_deposit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('rejected', 'expired', 'cancelled', 'refunded') then
    update public.order_deposits set status = case when receipt_at is null then 'void' else 'refund_due' end, updated_at = now()
    where order_id = new.id and status in ('awaiting_receipt', 'received');
    update public.order_deposits set status = 'refund_due', updated_at = now()
    where order_id = new.id and status = 'release_due';
  elsif new.status = 'completed' then
    update public.order_deposits set status = case when receipt_at is null then 'void' else 'release_due' end, updated_at = now()
    where order_id = new.id and status in ('awaiting_receipt', 'received');
  end if;
  return null;
end $$;
create trigger service_orders_deposit_follow after update of status on public.service_orders
  for each row when (new.status is distinct from old.status) execute function public.follow_order_deposit();

-- 5. Guest side (the order token is the guest's secret).
create or replace function public.order_deposit(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('amount', d.amount, 'total', o.total, 'status', d.status,
    'account', case when d.status in ('awaiting_receipt', 'received') and d.confirmed_at is null
                     and o.status in ('awaiting_provider', 'accepted', 'on_the_way', 'arrived') then d.account end,
    'receipt', d.receipt_at is not null, 'receipt_at', d.receipt_at, 'confirmed', d.confirmed_at is not null,
    'late_after', o.scheduled_at + make_interval(mins => s.late_minutes),
    'can_report', d.status in ('received', 'release_due') and now() < o.scheduled_at + interval '2 days'
      and ((o.arrived_at is null and o.status in ('awaiting_provider', 'accepted', 'on_the_way')
            and now() > o.scheduled_at + make_interval(mins => s.late_minutes))
           or o.arrived_at > o.scheduled_at + make_interval(mins => s.late_minutes)),
    'refund_reason', d.refund_reason, 'admin_note', d.admin_note)
  from public.service_orders o
  join public.order_deposits d on d.order_id = o.id
  cross join public.service_deposit_settings s
  where p_token ~ '^[0-9a-f]{48}$' and o.tracking_token = p_token
$$;

-- What a guest is told before ordering, and what a provider is told in settings.
create or replace function public.service_deposit_terms() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('active', s.active, 'amount', s.amount, 'late_minutes', s.late_minutes) from public.service_deposit_settings s
$$;

-- The services of a chalet whose providers ask for a deposit, with its amount (before ordering).
create or replace function public.guest_service_deposits(p_property uuid) returns table (service_id uuid, amount bigint)
language sql stable security definer set search_path = public as $$
  select g.service_id, least(s.amount, g.price + g.delivery_fee)
  from public.guest_services(p_property) g
  join public.services sv on sv.id = g.service_id
  join public.service_providers sp on sp.id = sv.provider_id and sp.deposit_required
  cross join public.service_deposit_settings s
  where s.active
$$;

create or replace function public.submit_order_deposit_receipt(p_token text, p_path text) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
begin
  perform public.expire_stale_orders();
  select o.id, o.status, o.reference, d.status dstatus, d.receipt_at, d.confirmed_at into r
  from public.service_orders o join public.order_deposits d on d.order_id = o.id
  where p_token ~ '^[0-9a-f]{48}$' and o.tracking_token = p_token for update of d;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if r.confirmed_at is not null then
    raise exception 'RECEIPT_LOCKED' using errcode = '23514';
  end if;
  if r.dstatus not in ('awaiting_receipt', 'received') or r.status not in ('awaiting_provider', 'accepted', 'on_the_way', 'arrived') then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  if p_path is null or p_path !~ ('^service-deposits/' || r.id::text || '/[A-Za-z0-9._-]+$') then
    raise exception 'RECEIPT_INVALID' using errcode = '22023';
  end if;
  update public.order_deposits set status = 'received', receipt_path = p_path, receipt_at = now(), admin_note = null, updated_at = now()
  where order_id = r.id;
  return case when r.receipt_at is null then 'received' else 'replaced' end;
end $$;

create or replace function public.report_order_late(p_token text, p_reason text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  oid uuid;
  ok boolean;
  why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if char_length(coalesce(why, '')) > 300 then
    raise exception 'NOTE_TOO_LONG' using errcode = '22023';
  end if;
  select o.id into oid from public.service_orders o where p_token ~ '^[0-9a-f]{48}$' and o.tracking_token = p_token;
  if oid is null or not exists (select 1 from public.order_deposits where order_id = oid) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  ok := coalesce((public.order_deposit(p_token) ->> 'can_report')::boolean, false);
  if not ok then
    raise exception 'TOO_EARLY' using errcode = '23514';
  end if;
  update public.order_deposits set status = 'refund_requested', refund_reason = coalesce(why, 'تأخر مقدم الخدمة أكثر من ساعة'), updated_at = now()
  where order_id = oid;
end $$;

-- 6. Jolt's side.
create or replace function public.admin_save_deposit_settings(p_active boolean, p_amount bigint, p_iban text, p_beneficiary text, p_bank text)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  ib text := upper(regexp_replace(coalesce(p_iban, ''), '\s', '', 'g'));
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_amount is null or p_amount not between 100 and 100000 then
    raise exception 'AMOUNT_INVALID' using errcode = '23514';
  end if;
  if ib !~ '^SA[0-9]{22}$' or char_length(btrim(coalesce(p_beneficiary, ''))) not between 2 and 80
     or char_length(btrim(coalesce(p_bank, ''))) not between 2 and 60 then
    raise exception 'ACCOUNT_INVALID' using errcode = '23514';
  end if;
  update public.service_deposit_settings set active = coalesce(p_active, false), amount = p_amount, iban = ib,
    beneficiary = btrim(p_beneficiary), bank_name = btrim(p_bank), updated_at = now();
end $$;

create or replace function public.admin_order_deposits() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('order_id', o.id, 'reference', o.reference, 'order_status', o.status,
      'service', s.name, 'provider', sp.business_name, 'guest', o.guest_name, 'phone', o.guest_phone, 'scheduled_at', o.scheduled_at,
      'arrived_at', o.arrived_at, 'total', o.total, 'amount', d.amount, 'status', d.status, 'receipt_path', d.receipt_path,
      'receipt_at', d.receipt_at, 'confirmed_at', d.confirmed_at, 'refund_reason', d.refund_reason, 'admin_note', d.admin_note,
      'created_at', d.created_at)
    order by case when d.status in ('received', 'refund_requested', 'refund_due', 'release_due') then 0 else 1 end, d.created_at desc)
    from public.order_deposits d
    join public.service_orders o on o.id = d.order_id
    join public.services s on s.id = o.service_id
    join public.service_providers sp on sp.id = o.provider_id
    where d.created_at > now() - interval '90 days'), '[]'::jsonb);
end $$;

create or replace function public.admin_order_deposit_action(p_order uuid, p_action text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  d public.order_deposits;
  o record;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if char_length(coalesce(note, '')) > 300 then
    raise exception 'NOTE_TOO_LONG' using errcode = '22023';
  end if;
  select * into d from public.order_deposits where order_id = p_order for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select so.status, so.reference, so.tracking_token, so.guest_phone, sp.user_id into o
  from public.service_orders so join public.service_providers sp on sp.id = so.provider_id where so.id = p_order;

  if p_action = 'confirm' then
    if d.receipt_at is null or d.confirmed_at is not null then
      raise exception 'BAD_TRANSITION' using errcode = '23514';
    end if;
    update public.order_deposits set confirmed_at = now(), admin_note = note, updated_at = now() where order_id = p_order;
  elsif p_action = 'reject_receipt' then
    if d.receipt_at is null or d.confirmed_at is not null or d.status not in ('received', 'refund_due') then
      raise exception 'BAD_TRANSITION' using errcode = '23514';
    end if;
    if note is null then
      raise exception 'NOTE_REQUIRED' using errcode = '22023';
    end if;
    update public.order_deposits set status = case when d.status = 'received' then 'awaiting_receipt' else 'void' end,
      receipt_path = null, receipt_at = null, admin_note = note, updated_at = now() where order_id = p_order;
  elsif p_action = 'refund' then
    if d.status not in ('received', 'refund_requested', 'refund_due', 'release_due') then
      raise exception 'BAD_TRANSITION' using errcode = '23514';
    end if;
    if d.confirmed_at is null then
      raise exception 'NOT_CONFIRMED' using errcode = '23514';
    end if;
    update public.order_deposits set status = 'refunded', admin_note = coalesce(note, admin_note), resolved_at = now(), updated_at = now()
    where order_id = p_order;
    insert into public.notifications (phone, type, channel, payload)
    values (o.guest_phone, 'service_deposit_refunded', 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));
  elsif p_action = 'deny_refund' then
    if d.status <> 'refund_requested' then
      raise exception 'BAD_TRANSITION' using errcode = '23514';
    end if;
    if note is null then
      raise exception 'NOTE_REQUIRED' using errcode = '22023';
    end if;
    update public.order_deposits set status = case when o.status = 'completed' then 'release_due' else 'received' end,
      admin_note = note, updated_at = now() where order_id = p_order;
  elsif p_action = 'release' then
    if d.status <> 'release_due' then
      raise exception 'BAD_TRANSITION' using errcode = '23514';
    end if;
    if d.confirmed_at is null then
      raise exception 'NOT_CONFIRMED' using errcode = '23514';
    end if;
    update public.order_deposits set status = 'released', admin_note = coalesce(note, admin_note), resolved_at = now(), updated_at = now()
    where order_id = p_order;
    insert into public.notifications (user_id, type, channel, payload)
    values (o.user_id, 'service_deposit_released', 'in_app', jsonb_build_object('order_id', p_order, 'reference', o.reference, 'amount', d.amount));
  else
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
end $$;

revoke execute on function public.attach_order_deposit() from public, anon, authenticated;
revoke execute on function public.follow_order_deposit() from public, anon, authenticated;
revoke execute on function public.order_deposit(text) from public;
grant execute on function public.order_deposit(text) to anon, authenticated;
revoke execute on function public.service_deposit_terms() from public;
grant execute on function public.service_deposit_terms() to anon, authenticated;
revoke execute on function public.guest_service_deposits(uuid) from public;
grant execute on function public.guest_service_deposits(uuid) to anon, authenticated;
revoke execute on function public.report_order_late(text, text) from public;
grant execute on function public.report_order_late(text, text) to anon, authenticated;
revoke execute on function public.submit_order_deposit_receipt(text, text) from public, anon, authenticated;
grant execute on function public.submit_order_deposit_receipt(text, text) to service_role;
revoke execute on function public.admin_save_deposit_settings(boolean, bigint, text, text, text) from public, anon;
grant execute on function public.admin_save_deposit_settings(boolean, bigint, text, text, text) to authenticated;
revoke execute on function public.admin_order_deposits() from public, anon;
grant execute on function public.admin_order_deposits() to authenticated;
revoke execute on function public.admin_order_deposit_action(uuid, text, text) from public, anon;
grant execute on function public.admin_order_deposit_action(uuid, text, text) to authenticated;
