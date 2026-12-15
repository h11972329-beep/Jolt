-- 0043 partner pricing phase 3: the supplier's payment methods and payout details.
-- Jolt never collects money: owners pay the supplier directly. Bank details and the payment link are shown to owners
-- only after an admin approved them, so a taken-over supplier account cannot redirect payments unseen.

-- 1. Tables. Written only through the RPCs below.
create table public.supplier_payment_settings (
  supplier_id uuid primary key references public.suppliers (id) on delete cascade,
  bank_transfer boolean not null default false,
  payment_link boolean not null default false,
  cash_on_delivery boolean not null default false,
  deposit boolean not null default false,
  deposit_pct int check (deposit_pct between 10 and 90),
  updated_at timestamptz not null default now()
);

create table public.supplier_payout_details (
  supplier_id uuid primary key references public.suppliers (id) on delete cascade,
  iban text check (iban ~ '^SA[0-9]{22}$'),
  beneficiary text check (char_length(beneficiary) between 2 and 120),
  bank_name text check (char_length(bank_name) between 2 and 80),
  payment_link text check (payment_link ~ '^https://[^[:space:]]+$' and char_length(payment_link) between 12 and 500),
  pending_iban text check (pending_iban ~ '^SA[0-9]{22}$'),
  pending_beneficiary text check (char_length(pending_beneficiary) between 2 and 120),
  pending_bank_name text check (char_length(pending_bank_name) between 2 and 80),
  pending_link text check (pending_link ~ '^https://[^[:space:]]+$' and char_length(pending_link) between 12 and 500),
  review_status text not null default 'none' check (review_status in ('none', 'pending', 'returned')),
  review_note text check (char_length(review_note) <= 500),
  submitted_at timestamptz,
  approved_at timestamptz
);

alter table public.supplier_payment_settings enable row level security;
alter table public.supplier_payout_details enable row level security;
create policy supplier_payment_settings_read on public.supplier_payment_settings for select to authenticated
  using (public.is_supplier_member(supplier_id) or public.is_admin());
create policy supplier_payout_details_read on public.supplier_payout_details for select to authenticated
  using (public.is_supplier_member(supplier_id) or public.is_admin());
revoke all on public.supplier_payment_settings, public.supplier_payout_details from anon;
revoke insert, update, delete, truncate on public.supplier_payment_settings, public.supplier_payout_details from authenticated;
grant select on public.supplier_payment_settings, public.supplier_payout_details to authenticated;

create trigger supplier_payout_details_audit after insert or update or delete on public.supplier_payout_details
  for each row execute function public.audit_row();

-- 2. The supplier's methods.
create or replace function public.save_payment_methods(p jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
  bt boolean := coalesce((p ->> 'bank_transfer')::boolean, false);
  pl boolean := coalesce((p ->> 'payment_link')::boolean, false);
  cod boolean := coalesce((p ->> 'cash_on_delivery')::boolean, false);
  dep boolean := coalesce((p ->> 'deposit')::boolean, false);
  pct int := nullif(p ->> 'deposit_pct', '')::int;
begin
  if not (bt or pl or cod or dep) then
    raise exception 'METHOD_REQUIRED' using errcode = '23514';
  end if;
  if dep and (pct is null or pct not between 10 and 90) then
    raise exception 'DEPOSIT_PCT' using errcode = '23514';
  end if;
  if dep and not (bt or pl) then
    raise exception 'DEPOSIT_NEEDS_PREPAY' using errcode = '23514';
  end if;
  insert into public.supplier_payment_settings (supplier_id, bank_transfer, payment_link, cash_on_delivery, deposit, deposit_pct)
  values (sid, bt, pl, cod, dep, case when dep then pct end)
  on conflict (supplier_id) do update set bank_transfer = excluded.bank_transfer, payment_link = excluded.payment_link,
    cash_on_delivery = excluded.cash_on_delivery, deposit = excluded.deposit, deposit_pct = excluded.deposit_pct, updated_at = now();
end $$;

-- 3. Payout details: submitted by the supplier, published by an admin.
create or replace function public.submit_payout_details(p jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
  iban text := nullif(upper(regexp_replace(coalesce(p ->> 'iban', ''), '\s', '', 'g')), '');
  ben text := nullif(btrim(coalesce(p ->> 'beneficiary', '')), '');
  bank text := nullif(btrim(coalesce(p ->> 'bank_name', '')), '');
  link text := nullif(btrim(coalesce(p ->> 'payment_link', '')), '');
  any_bank boolean := iban is not null or ben is not null or bank is not null;
begin
  if not any_bank and link is null then
    raise exception 'PAYOUT_REQUIRED' using errcode = '23514';
  end if;
  if any_bank then
    if iban is null or iban !~ '^SA[0-9]{22}$' then
      raise exception 'IBAN_INVALID' using errcode = '23514';
    end if;
    if ben is null or char_length(ben) not between 2 and 120 then
      raise exception 'BENEFICIARY_INVALID' using errcode = '23514';
    end if;
    if bank is null or char_length(bank) not between 2 and 80 then
      raise exception 'BANK_INVALID' using errcode = '23514';
    end if;
  end if;
  if link is not null and (link !~ '^https://[^[:space:]]+$' or char_length(link) not between 12 and 500) then
    raise exception 'LINK_INVALID' using errcode = '23514';
  end if;
  insert into public.supplier_payout_details (supplier_id, pending_iban, pending_beneficiary, pending_bank_name, pending_link,
    review_status, review_note, submitted_at)
  values (sid, iban, ben, bank, link, 'pending', null, now())
  on conflict (supplier_id) do update set pending_iban = excluded.pending_iban, pending_beneficiary = excluded.pending_beneficiary,
    pending_bank_name = excluded.pending_bank_name, pending_link = excluded.pending_link, review_status = 'pending',
    review_note = null, submitted_at = now();
  perform public.notify_admins('payout_review', jsonb_build_object('supplier_id', sid,
    'name', (select trade_name from public.suppliers where id = sid)));
end $$;

create or replace function public.admin_review_payout(p_supplier uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  d public.supplier_payout_details;
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  select * into d from public.supplier_payout_details where supplier_id = p_supplier and review_status = 'pending' for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_decision = 'approve' then
    update public.supplier_payout_details set iban = pending_iban, beneficiary = pending_beneficiary, bank_name = pending_bank_name,
      payment_link = pending_link, pending_iban = null, pending_beneficiary = null, pending_bank_name = null, pending_link = null,
      review_status = 'none', review_note = null, approved_at = now()
    where supplier_id = p_supplier;
  elsif p_decision = 'return' then
    if note is null or char_length(note) not between 3 and 500 then
      raise exception 'NOTE_REQUIRED' using errcode = '22023';
    end if;
    update public.supplier_payout_details set review_status = 'returned', review_note = note where supplier_id = p_supplier;
  else
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  perform public.notify_supplier(p_supplier, 'payout_reviewed', jsonb_build_object('decision', p_decision, 'note', note));
end $$;

-- 4. Reading.
create or replace function public.my_payment_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
  s public.supplier_payment_settings;
  d public.supplier_payout_details;
begin
  select * into s from public.supplier_payment_settings where supplier_id = sid;
  select * into d from public.supplier_payout_details where supplier_id = sid;
  return jsonb_build_object(
    'methods', jsonb_build_object('bank_transfer', coalesce(s.bank_transfer, false), 'payment_link', coalesce(s.payment_link, false),
      'cash_on_delivery', coalesce(s.cash_on_delivery, false), 'deposit', coalesce(s.deposit, false)),
    'deposit_pct', s.deposit_pct,
    'approved', jsonb_build_object('iban', d.iban, 'beneficiary', d.beneficiary, 'bank_name', d.bank_name, 'payment_link', d.payment_link),
    'pending', case when d.review_status in ('pending', 'returned') then jsonb_build_object('iban', d.pending_iban,
      'beneficiary', d.pending_beneficiary, 'bank_name', d.pending_bank_name, 'payment_link', d.pending_link) end,
    'review_status', coalesce(d.review_status, 'none'), 'review_note', d.review_note);
end $$;

-- Usable methods for owners: a method that needs payout details counts only once they are approved.
create or replace function public.supplier_payment_options(p_supplier uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s public.supplier_payment_settings;
  d public.supplier_payout_details;
  bank_ok boolean;
  link_ok boolean;
  m text[] := '{}';
begin
  select * into s from public.supplier_payment_settings where supplier_id = p_supplier;
  select * into d from public.supplier_payout_details where supplier_id = p_supplier;
  bank_ok := coalesce(s.bank_transfer, false) and d.iban is not null;
  link_ok := coalesce(s.payment_link, false) and d.payment_link is not null;
  if bank_ok then m := m || 'bank_transfer'::text; end if;
  if link_ok then m := m || 'payment_link'::text; end if;
  if coalesce(s.cash_on_delivery, false) then m := m || 'cash_on_delivery'::text; end if;
  if coalesce(s.deposit, false) and s.deposit_pct is not null and (bank_ok or link_ok) then m := m || 'deposit'::text; end if;
  return jsonb_build_object('methods', to_jsonb(m), 'deposit_pct', s.deposit_pct);
end $$;

create or replace function public.admin_payout_queue() returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  return query
  select jsonb_build_object('supplier_id', d.supplier_id, 'trade_name', s.trade_name, 'legal_name', s.legal_name,
    'pending', jsonb_build_object('iban', d.pending_iban, 'beneficiary', d.pending_beneficiary, 'bank_name', d.pending_bank_name,
      'payment_link', d.pending_link),
    'approved', jsonb_build_object('iban', d.iban, 'beneficiary', d.beneficiary, 'bank_name', d.bank_name, 'payment_link', d.payment_link),
    'submitted_at', d.submitted_at)
  from public.supplier_payout_details d join public.suppliers s on s.id = d.supplier_id
  where d.review_status = 'pending'
  order by d.submitted_at;
end $$;

-- 5. Grants.
do $$
declare f text;
begin
  foreach f in array array['public.save_payment_methods(jsonb)', 'public.submit_payout_details(jsonb)',
    'public.admin_review_payout(uuid, text, text)', 'public.my_payment_settings()', 'public.admin_payout_queue()'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  execute 'revoke execute on function public.supplier_payment_options(uuid) from public, anon, authenticated';
end $$;
