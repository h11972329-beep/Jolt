-- 0005 finance: commission rules, payments (bank transfer / Moyasar / manual), receipts,
-- allocations, commissions, append-only double-entry ledger, refunds, disputes, bank accounts, payouts.
-- All amounts are bigint halalas. Commission percentages are basis points (10000 = 100%).

create table public.commission_rules (
  id uuid primary key default gen_random_uuid(),
  scope text not null check (scope in ('global', 'category', 'service', 'provider')),
  scope_id text, -- category id, service id or provider id; null for global
  provider_pct int not null check (provider_pct between 0 and 10000),
  owner_pct int not null check (owner_pct between 0 and 10000),
  platform_pct int not null check (platform_pct between 0 and 10000),
  fee_bearer jsonb not null default '{"mode": "proportional"}'::jsonb,
  effective_from timestamptz not null default now(),
  active boolean not null default true,
  needs_review boolean not null default false,
  created_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  constraint commission_rules_sum check (provider_pct + owner_pct + platform_pct = 10000),
  constraint commission_rules_scope check ((scope = 'global') = (scope_id is null))
);
create index commission_rules_scope_idx on public.commission_rules (scope, scope_id) where active;
-- Placeholder default that Jolt must review before the services marketplace is enabled.
insert into public.commission_rules (scope, provider_pct, owner_pct, platform_pct, needs_review)
values ('global', 7333, 2667, 0, true);

create type public.payment_gateway as enum ('bank_transfer', 'moyasar', 'manual');
create type public.payment_state as enum (
  'initiated', 'receipt_review', 'paid', 'failed', 'refunded', 'partially_refunded', 'disputed'
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  gateway public.payment_gateway not null,
  gateway_payment_id text,
  purpose text not null check (purpose in ('booking', 'service_order', 'subscription')),
  booking_id uuid references public.bookings (id) on delete restrict,
  service_order_id uuid references public.service_orders (id) on delete restrict,
  property_id uuid references public.properties (id) on delete restrict,
  payer_user_id uuid references public.users (id),
  amount bigint not null check (amount > 0),
  fee_amount bigint not null default 0 check (fee_amount >= 0),
  reference text not null unique default public.gen_reference('PAY'),
  status public.payment_state not null default 'initiated',
  raw jsonb,
  is_test boolean not null default false,
  verified_at timestamptz,
  verified_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gateway, gateway_payment_id)
);
create index payments_booking_idx on public.payments (booking_id);
create index payments_order_idx on public.payments (service_order_id);
create index payments_property_idx on public.payments (property_id);
create index payments_status_idx on public.payments (status);
create trigger payments_touch before update on public.payments
  for each row execute function public.touch_updated_at();

-- Uploaded bank-transfer receipts and what was read from them.
create table public.transfer_receipts (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete cascade,
  file_path text not null,
  extracted jsonb,           -- {amount, date, sender_name, bank, txn_id, reference, beneficiary_iban}
  checks jsonb,              -- {amount_ok, iban_ok, date_ok, reference_ok, duplicate}
  match_status text not null default 'unmatched' check (match_status in ('unmatched', 'matched', 'rejected')),
  bank_txn_id text unique,
  reviewed_by uuid references public.users (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index transfer_receipts_payment_idx on public.transfer_receipts (payment_id);

-- Lines imported by an admin from Jolt's bank statement, matched against receipts.
create table public.bank_statement_lines (
  id uuid primary key default gen_random_uuid(),
  txn_date date not null,
  amount bigint not null,
  description text,
  bank_txn_id text not null unique,
  imported_by uuid references public.users (id),
  matched_payment_id uuid references public.payments (id),
  created_at timestamptz not null default now()
);
create index bank_statement_amount_idx on public.bank_statement_lines (amount, txn_date);

create table public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete restrict,
  beneficiary_type text not null check (beneficiary_type in ('owner', 'provider', 'platform')),
  beneficiary_id uuid, -- owner user id / provider id; null for platform
  gross bigint not null,
  fee_share bigint not null default 0,
  net bigint not null,
  created_at timestamptz not null default now(),
  check (net = gross - fee_share)
);
create index payment_allocations_payment_idx on public.payment_allocations (payment_id);
create index payment_allocations_beneficiary_idx on public.payment_allocations (beneficiary_type, beneficiary_id);

create table public.commissions (
  id uuid primary key default gen_random_uuid(),
  service_order_id uuid not null unique references public.service_orders (id) on delete restrict,
  property_id uuid not null references public.properties (id),
  provider_id uuid not null references public.service_providers (id),
  rule_snapshot jsonb not null,
  base_amount bigint not null,
  provider_amount bigint not null,
  owner_amount bigint not null,
  platform_amount bigint not null,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  check (provider_amount + owner_amount + platform_amount = base_amount)
);
create index commissions_property_idx on public.commissions (property_id);
create index commissions_provider_idx on public.commissions (provider_id);

-- Double-entry ledger. Accounts: 'owner:<user id>', 'provider:<provider id>', 'cash_receivable:<provider id>',
-- 'platform', 'gateway', 'fees', 'refunds'. Every transaction sums to zero. Append-only.
create table public.ledger_entries (
  id bigserial primary key,
  txn_id uuid not null,
  account text not null,
  amount bigint not null,
  ref_type text,
  ref_id uuid,
  memo text,
  is_test boolean not null default false,
  created_at timestamptz not null default now()
);
create index ledger_account_idx on public.ledger_entries (account, created_at);
create index ledger_txn_idx on public.ledger_entries (txn_id);
create index ledger_ref_idx on public.ledger_entries (ref_type, ref_id);

create or replace function public.forbid_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'APPEND_ONLY: % is append-only', tg_table_name using errcode = '42501';
end $$;
create trigger ledger_append_only before update or delete on public.ledger_entries
  for each row execute function public.forbid_mutation();
create trigger ledger_no_truncate before truncate on public.ledger_entries
  for each statement execute function public.forbid_mutation();

create or replace function public.post_ledger(txn jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  t uuid := gen_random_uuid();
  n int;
  total bigint;
begin
  select count(*), coalesce(sum((e ->> 'amount')::bigint), 0)
    into n, total
  from jsonb_array_elements(txn -> 'entries') e;
  if n < 2 or total <> 0 then
    raise exception 'LEDGER_UNBALANCED: % entries summing to %', n, total using errcode = '23514';
  end if;
  insert into public.ledger_entries (txn_id, account, amount, ref_type, ref_id, memo, is_test)
  select t, e ->> 'account', (e ->> 'amount')::bigint, e ->> 'ref_type', nullif(e ->> 'ref_id', '')::uuid, e ->> 'memo',
         coalesce((txn ->> 'is_test')::boolean, false)
  from jsonb_array_elements(txn -> 'entries') e;
  return t;
end $$;
revoke execute on function public.post_ledger(jsonb) from public, anon, authenticated;
grant execute on function public.post_ledger(jsonb) to service_role;

create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete restrict,
  amount bigint not null check (amount > 0),
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  gateway_refund_id text,
  customer_iban text check (customer_iban is null or customer_iban ~ '^SA[0-9]{22}$'),
  bank_reference text,
  created_by uuid references public.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index refunds_payment_idx on public.refunds (payment_id);
create trigger refunds_touch before update on public.refunds
  for each row execute function public.touch_updated_at();

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments (id) on delete restrict,
  status text not null default 'open' check (status in ('open', 'won', 'lost', 'closed')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index disputes_payment_idx on public.disputes (payment_id);
create trigger disputes_touch before update on public.disputes
  for each row execute function public.touch_updated_at();

create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  holder_type text not null check (holder_type in ('owner', 'provider', 'platform')),
  holder_id uuid, -- owner user id / provider id; null for platform
  bank_name text not null,
  iban text not null check (iban ~ '^SA[0-9]{22}$'),
  beneficiary_name text not null,
  national_id_last4 text check (national_id_last4 is null or national_id_last4 ~ '^[0-9]{4}$'),
  verification_doc_path text,
  verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'pending', 'verified', 'rejected')),
  is_default boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bank_accounts_holder_idx on public.bank_accounts (holder_type, holder_id);
create trigger bank_accounts_touch before update on public.bank_accounts
  for each row execute function public.touch_updated_at();

create or replace function public.guard_bank_account() returns trigger language plpgsql as $$
begin
  if public.is_trusted_caller() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.verification_status not in ('unverified', 'pending') then
      raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
    end if;
  elsif new.verification_status is distinct from old.verification_status and new.verification_status not in ('unverified', 'pending')
     or new.holder_type is distinct from old.holder_type or new.holder_id is distinct from old.holder_id then
    raise exception 'ADMIN_ONLY_FIELD' using errcode = '42501';
  end if;
  -- Editing the IBAN or name of a verified account sends it back to review.
  if tg_op = 'UPDATE' and (new.iban is distinct from old.iban or new.beneficiary_name is distinct from old.beneficiary_name) then
    new.verification_status := 'pending';
  end if;
  return new;
end $$;
create trigger bank_accounts_guard before insert or update on public.bank_accounts
  for each row execute function public.guard_bank_account();

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  beneficiary_type text not null check (beneficiary_type in ('owner', 'provider')),
  beneficiary_id uuid not null,
  amount bigint not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'sent', 'failed')),
  method text not null check (method in ('moyasar_split', 'bank_transfer')),
  bank_account_id uuid references public.bank_accounts (id),
  bank_reference text,
  period_start date,
  period_end date,
  approved_by uuid references public.users (id),
  approved_at timestamptz,
  sent_at timestamptz,
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payouts_beneficiary_idx on public.payouts (beneficiary_type, beneficiary_id);
create index payouts_status_idx on public.payouts (status);
create trigger payouts_touch before update on public.payouts
  for each row execute function public.touch_updated_at();

-- Is the caller the beneficiary identified by (type, id)?
create or replace function public.is_beneficiary(btype text, bid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (btype = 'owner' and bid = auth.uid()) or (btype = 'provider' and public.is_provider_user(bid))
$$;

-- RLS
alter table public.commission_rules enable row level security;
alter table public.payments enable row level security;
alter table public.transfer_receipts enable row level security;
alter table public.bank_statement_lines enable row level security;
alter table public.payment_allocations enable row level security;
alter table public.commissions enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.refunds enable row level security;
alter table public.disputes enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.payouts enable row level security;

grant select, insert, update, delete on
  public.commission_rules, public.payments, public.transfer_receipts, public.bank_statement_lines,
  public.payment_allocations, public.commissions, public.refunds, public.disputes, public.bank_accounts, public.payouts
  to authenticated, service_role;
grant select, insert on public.ledger_entries to service_role;
grant select on public.ledger_entries to authenticated;
revoke insert, update, delete, truncate on public.ledger_entries from anon, authenticated;
revoke all on
  public.commission_rules, public.payments, public.transfer_receipts, public.bank_statement_lines,
  public.payment_allocations, public.commissions, public.ledger_entries, public.refunds, public.disputes,
  public.bank_accounts, public.payouts
  from anon;
grant usage, select on all sequences in schema public to service_role;

-- Clients never read raw gateway payloads or guests' refund IBANs; the server reads them with service_role.
revoke select on public.payments, public.refunds from authenticated;
grant select (id, gateway, gateway_payment_id, purpose, booking_id, service_order_id, property_id, payer_user_id, amount,
              fee_amount, reference, status, is_test, verified_at, verified_by, created_at, updated_at)
  on public.payments to authenticated;
grant select (id, payment_id, amount, reason, status, gateway_refund_id, bank_reference, created_by, created_at, updated_at)
  on public.refunds to authenticated;

create policy commission_rules_admin on public.commission_rules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy payments_read on public.payments for select to authenticated
  using (public.is_admin() or (property_id is not null and public.owns_property(property_id)) or payer_user_id = auth.uid());
create policy payments_admin_write on public.payments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy receipts_admin on public.transfer_receipts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy statement_admin on public.bank_statement_lines for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy allocations_read on public.payment_allocations for select to authenticated
  using (public.is_admin() or public.is_beneficiary(beneficiary_type, beneficiary_id));
create policy allocations_admin on public.payment_allocations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy commissions_read on public.commissions for select to authenticated
  using (public.is_admin() or public.owns_property(property_id) or public.is_provider_user(provider_id));
create policy commissions_admin on public.commissions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy ledger_admin_read on public.ledger_entries for select to authenticated using (public.is_admin());

create policy refunds_read on public.refunds for select to authenticated
  using (public.is_admin() or exists (select 1 from public.payments p where p.id = payment_id and p.property_id is not null and public.owns_property(p.property_id)));
create policy refunds_admin on public.refunds for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy disputes_admin on public.disputes for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy bank_accounts_self on public.bank_accounts for all to authenticated
  using (public.is_admin() or (holder_type in ('owner', 'provider') and public.is_beneficiary(holder_type, holder_id)))
  with check (public.is_admin() or (holder_type in ('owner', 'provider') and public.is_beneficiary(holder_type, holder_id)));

create policy payouts_read on public.payouts for select to authenticated
  using (public.is_admin() or public.is_beneficiary(beneficiary_type, beneficiary_id));
create policy payouts_admin on public.payouts for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- The caller's own ledger lines (owner account, or provider + cash receivable accounts).
create view public.my_ledger as
select l.id, l.txn_id, l.account, l.amount, l.ref_type, l.ref_id, l.memo, l.is_test, l.created_at
from public.ledger_entries l
where l.account = 'owner:' || auth.uid()::text
   or (public.my_provider_id() is not null
       and l.account in ('provider:' || public.my_provider_id()::text, 'cash_receivable:' || public.my_provider_id()::text));
revoke all on public.my_ledger from anon, authenticated;
grant select on public.my_ledger to authenticated, service_role;
