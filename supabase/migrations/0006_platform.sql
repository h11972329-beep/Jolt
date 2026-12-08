-- 0006 platform: plans, subscriptions, invoices, notifications, reviews, complaints, inquiries,
-- feature flags and the append-only audit log.

create table public.plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  description text,
  price_monthly bigint not null check (price_monthly >= 0),
  features jsonb not null default '{}'::jsonb,
  audience text not null default 'owner' check (audience in ('owner', 'provider')),
  active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger plans_touch before update on public.plans
  for each row execute function public.touch_updated_at();
insert into public.plans (key, name, description, price_monthly, features, sort_order) values
  ('basic', 'الأساسية', 'صفحة حجز خاصة وإدارة الحجوزات والتقويم', 15000, '{"services_marketplace": false}', 1),
  ('premium', 'بريميوم', 'كل مزايا الأساسية + سوق الخدمات الإضافية وعمولات تزيد دخلك', 20000, '{"services_marketplace": true}', 2);

create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'grace', 'expired', 'cancelled');

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  plan_id uuid not null references public.plans (id),
  status public.subscription_status not null default 'trialing',
  current_period_start timestamptz not null default now(),
  current_period_end timestamptz not null,
  auto_renew boolean not null default true,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index subscriptions_user_idx on public.subscriptions (user_id);
create index subscriptions_end_idx on public.subscriptions (current_period_end) where status in ('active', 'grace', 'past_due', 'trialing');
create trigger subscriptions_touch before update on public.subscriptions
  for each row execute function public.touch_updated_at();

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions (id) on delete restrict,
  number text not null unique default public.gen_reference('INV'),
  amount bigint not null check (amount >= 0),
  vat bigint not null default 0 check (vat >= 0),
  total bigint generated always as (amount + vat) stored,
  status text not null default 'issued' check (status in ('issued', 'paid', 'void')),
  payment_id uuid references public.payments (id),
  period_start timestamptz,
  period_end timestamptz,
  issued_at timestamptz not null default now()
);
create index invoices_subscription_idx on public.invoices (subscription_id);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete cascade,
  phone text, -- for guests without accounts
  type text not null,
  channel text not null check (channel in ('in_app', 'push', 'email', 'sms', 'whatsapp')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  error text,
  read_at timestamptz,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  check (user_id is not null or phone is not null)
);
create index notifications_user_idx on public.notifications (user_id, read_at);
create index notifications_queue_idx on public.notifications (status, created_at) where status = 'queued';

-- Recipients may only mark their notifications read.
create or replace function public.guard_notification_update() returns trigger language plpgsql as $$
begin
  if public.is_admin() or current_user in ('postgres', 'service_role') then
    return new;
  end if;
  if (to_jsonb(new) - 'read_at') is distinct from (to_jsonb(old) - 'read_at') then
    raise exception 'OWNER_FORBIDDEN_FIELD' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger notifications_guard before update on public.notifications
  for each row execute function public.guard_notification_update();

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings (id) on delete set null,
  service_order_id uuid references public.service_orders (id) on delete set null,
  property_id uuid references public.properties (id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  check (booking_id is not null or service_order_id is not null)
);
create index reviews_property_idx on public.reviews (property_id);

create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  reporter_user_id uuid references public.users (id),
  reporter_phone text,
  booking_id uuid references public.bookings (id),
  service_order_id uuid references public.service_orders (id),
  subject text not null,
  body text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  assigned_to uuid references public.users (id),
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index complaints_status_idx on public.complaints (status);
create trigger complaints_touch before update on public.complaints
  for each row execute function public.touch_updated_at();

create table public.inquiries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 120),
  phone text,
  email text,
  message text not null check (length(message) between 1 and 4000),
  status text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  created_at timestamptz not null default now()
);

create table public.feature_flags (
  key text primary key,
  enabled boolean not null,
  description text,
  updated_by uuid references public.users (id),
  updated_at timestamptz not null default now()
);
create trigger feature_flags_touch before update on public.feature_flags
  for each row execute function public.touch_updated_at();
insert into public.feature_flags (key, enabled, description) values
  ('public_marketing', false, 'الاشتراك العام من الصفحة الرئيسية'),
  ('owner_signup', true, 'تسجيل أصحاب الشاليهات'),
  ('stay_bookings', false, 'استقبال حجوزات الإقامة من العامة'),
  ('online_payments', false, 'الدفع الإلكتروني'),
  ('services_marketplace', false, 'عرض وطلب الخدمات الإضافية'),
  ('provider_signup', true, 'تسجيل مقدمي الخدمات');

create or replace function public.flag(k text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.feature_flags where key = k), false)
$$;
grant execute on function public.flag(text) to anon, authenticated, service_role;

-- Audit log (append-only).
create table public.audit_logs (
  id bigserial primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  ip text,
  created_at timestamptz not null default now()
);
create index audit_entity_idx on public.audit_logs (entity, entity_id);
create index audit_actor_idx on public.audit_logs (actor_id, created_at);
create trigger audit_append_only before update or delete on public.audit_logs
  for each row execute function public.forbid_mutation();
create trigger audit_no_truncate before truncate on public.audit_logs
  for each statement execute function public.forbid_mutation();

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
    coalesce(rec ->> 'id', rec ->> 'key', rec ->> 'user_id'),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['properties', 'bookings', 'feature_flags', 'commission_rules', 'payouts', 'bank_accounts',
                           'user_roles', 'plans', 'subscriptions', 'payments', 'refunds', 'service_providers', 'services']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()',
                   t || '_audit', t);
  end loop;
end $$;

-- RLS
alter table public.plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.invoices enable row level security;
alter table public.notifications enable row level security;
alter table public.reviews enable row level security;
alter table public.complaints enable row level security;
alter table public.inquiries enable row level security;
alter table public.feature_flags enable row level security;
alter table public.audit_logs enable row level security;

grant select, insert, update, delete on
  public.plans, public.subscriptions, public.invoices, public.notifications, public.reviews,
  public.complaints, public.inquiries, public.feature_flags
  to anon, authenticated, service_role;
grant select on public.audit_logs to authenticated, service_role;
grant insert on public.audit_logs to service_role;
revoke insert, update, delete, truncate on public.audit_logs from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;

create policy plans_read on public.plans for select to anon, authenticated using (active or public.is_admin());
create policy plans_admin on public.plans for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy subscriptions_self_read on public.subscriptions for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy subscriptions_admin on public.subscriptions for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy invoices_self_read on public.invoices for select to authenticated
  using (public.is_admin() or exists (select 1 from public.subscriptions s where s.id = subscription_id and s.user_id = auth.uid()));
create policy invoices_admin on public.invoices for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy notifications_self_read on public.notifications for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy notifications_self_update on public.notifications for update to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
create policy notifications_admin on public.notifications for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy reviews_public_read on public.reviews for select to anon, authenticated
  using (published and property_id is not null and public.property_is_public(property_id));
create policy reviews_owner_read on public.reviews for select to authenticated
  using (public.is_admin() or (property_id is not null and public.owns_property(property_id)));
create policy reviews_admin on public.reviews for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy complaints_self on public.complaints for select to authenticated using (reporter_user_id = auth.uid() or public.is_admin());
create policy complaints_self_insert on public.complaints for insert to authenticated
  with check (reporter_user_id = auth.uid() and status = 'open' and assigned_to is null);
create policy complaints_admin on public.complaints for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy inquiries_public_insert on public.inquiries for insert to anon, authenticated with check (status = 'new');
create policy inquiries_admin on public.inquiries for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy flags_read on public.feature_flags for select to anon, authenticated using (true);
create policy flags_admin on public.feature_flags for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy audit_admin_read on public.audit_logs for select to authenticated using (public.is_admin());
