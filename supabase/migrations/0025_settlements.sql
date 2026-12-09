-- 0025 settlements (Phase 9A): balances, weekly payouts to verified bank accounts, bank-account verification and
-- proof documents, admin-entered disputes, manual payments and refunds, and cash-receivable settlements.
--
-- Balances are read from the ledger per beneficiary (owner: 'owner:<user>'; provider: 'provider:<id>' and
-- 'cash_receivable:<id>'), separately for real and test money:
--   pending    earnings (ref_type payment / service_order, positive) younger than 3 days
--   frozen     lines of payments with an open dispute
--   available  everything else (aged earnings, all debits, payouts, settlements) minus open payouts
-- Ledger:
--   payout X:               each breakdown account −amount, gateway +X                 (ref_type 'payout')
--   receivable settlement:  cash_receivable:<id> +X, gateway −X                         (ref_type 'receivable')
--   chargeback lost:        the «earned» lines negated, then guest_funds −rest, gateway +rest

alter table public.payouts
  add column breakdown jsonb not null default '[]'::jsonb,
  add column bank_account_snapshot jsonb;
create index ledger_ref_id_idx on public.ledger_entries (ref_id);
create unique index payouts_one_open_idx on public.payouts (beneficiary_type, beneficiary_id, is_test)
  where status in ('pending', 'approved');
create unique index disputes_one_open_idx on public.disputes (payment_id) where status = 'open';

-- 1. One beneficiary's balance (internal). `accounts` is the aged, unfrozen amount per account, before open payouts.
create or replace function public.beneficiary_balance(p_type text, p_id uuid, p_test boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  with accts as (
    select unnest(case when p_type = 'owner' then array['owner:' || p_id::text]
                       else array['provider:' || p_id::text, 'cash_receivable:' || p_id::text] end) a
  ), l as (
    -- Earnings are netted per payment or order and account (so a reversal offsets what it reverses) and are young
    -- while their first credit is under 3 days old; every other line stands alone and counts at once.
    select le.account, sum(le.amount)::bigint as amount,
           bool_or(le.ref_type = 'payment' and exists (select 1 from public.disputes d where d.payment_id = le.ref_id and d.status = 'open')) frozen,
           sum(le.amount) > 0 and bool_or(le.ref_type in ('payment', 'service_order'))
             and coalesce(min(le.created_at) filter (where le.amount > 0), now()) > now() - interval '3 days' as young
    from public.ledger_entries le
    where le.account in (select a from accts) and le.is_test = p_test
    group by le.account, case when le.ref_type in ('payment', 'service_order') then le.ref_type || ':' || le.ref_id::text else le.id::text end
  ), per as (
    select a as account, coalesce((select sum(l.amount) from l where l.account = a and not l.frozen and not l.young), 0)::bigint amount
    from accts
  ), op as (
    select coalesce(sum(amount), 0)::bigint s from public.payouts
    where beneficiary_type = p_type and beneficiary_id = p_id and is_test = p_test and status in ('pending', 'approved')
  )
  select jsonb_build_object(
    'pending', (select coalesce(sum(amount), 0)::bigint from l where not frozen and young),
    'frozen', (select coalesce(sum(amount), 0)::bigint from l where frozen),
    'in_payouts', (select s from op),
    'available', (select sum(amount) from per) - (select s from op),
    'accounts', (select jsonb_agg(jsonb_build_object('account', account, 'amount', amount)) from per))
$$;

-- The caller's balance: their provider's if they are a provider, else their own as an owner; real money, with the
-- sandbox figures under `test`.
create or replace function public.my_balance() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  btype text;
  bid uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
  bid := public.my_provider_id();
  btype := case when bid is null then 'owner' else 'provider' end;
  bid := coalesce(bid, auth.uid());
  return (public.beneficiary_balance(btype, bid, false) - 'accounts')
         || jsonb_build_object('test', public.beneficiary_balance(btype, bid, true) - 'accounts');
end $$;

create or replace function public.beneficiary_user(p_type text, p_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select case when p_type = 'owner' then p_id else (select user_id from public.service_providers where id = p_id) end
$$;

-- 2. confirm_payment (as 0023), plus: an unpaid booking already waiting for the owner (an offline request paid
--    manually, R12) is marked paid and keeps waiting.
-- The only path to `paid`: the server reports the gateway's own answer for the attached invoice. Serialised on the
--    payment row; anything but `initiated` is a no-op, so the redirect, the callback and a page load may all race.
--    A payment whose target is no longer awaiting it (hold expired, order expired) is kept and refunded in full (R14).
create or replace function public.confirm_payment(p_payment uuid, p_gateway_id text, p_status text, p_amount bigint,
                                                  p_currency text, p_fee bigint, p_raw jsonb) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  st text;
  b record;
  o record;
  fee bigint := coalesce(p_fee, 0);
  lines jsonb;
begin
  select * into py from public.payments where id = p_payment for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if py.status <> 'initiated' then
    return 'noop';
  end if;
  if py.gateway_payment_id is null or py.gateway_payment_id is distinct from p_gateway_id then
    raise exception 'GATEWAY_MISMATCH' using errcode = '23514';
  end if;
  st := case when p_status in ('paid', 'captured') then 'paid'
             when p_status in ('failed', 'voided', 'expired') then 'failed' end;
  if st is null then
    return 'noop';
  end if;
  if st = 'failed' then
    update public.payments set status = 'failed', raw = p_raw where id = py.id;
    return 'failed';
  end if;
  if p_amount is distinct from py.amount or p_currency is distinct from 'SAR' or fee < 0 or fee > py.amount then
    raise exception 'AMOUNT_MISMATCH' using errcode = '23514';
  end if;

  update public.payments set status = 'paid', fee_amount = fee, raw = p_raw, verified_at = now() where id = py.id;
  lines := jsonb_build_array(
    jsonb_build_object('account', 'gateway', 'amount', -(py.amount - fee), 'ref_type', 'payment', 'ref_id', py.id,
                       'memo', 'paid ' || py.reference));
  if fee > 0 then
    lines := lines || jsonb_build_object('account', 'fees', 'amount', -fee, 'ref_type', 'payment', 'ref_id', py.id,
                                         'memo', 'gateway fee ' || py.reference);
  end if;
  lines := lines || jsonb_build_object('account', 'guest_funds', 'amount', py.amount, 'ref_type', 'payment', 'ref_id', py.id,
                                       'memo', 'guest funds ' || py.reference);
  perform public.post_ledger(jsonb_build_object('entries', lines, 'is_test', py.is_test));

  if py.booking_id is not null then
    select bk.*, p.owner_id, p.booking_mode into b
    from public.bookings bk join public.properties p on p.id = bk.property_id
    where bk.id = py.booking_id for update of bk;
    if b.status = 'pending_payment' then
      update public.bookings set
        status = case when b.booking_mode = 'instant' then 'confirmed' else 'pending_approval' end::public.booking_status,
        hold_expires_at = case when b.booking_mode = 'instant' then null else now() + interval '24 hours' end,
        payment_status = 'paid'
      where id = b.id;
      insert into public.notifications (user_id, type, channel, payload)
      values (b.owner_id, 'booking_paid', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
      insert into public.notifications (phone, type, channel, payload)
      select g.phone, case when b.booking_mode = 'instant' then 'booking_confirmed' else 'booking_received' end, 'sms',
             jsonb_build_object('reference', b.reference, 'token', b.tracking_token)
      from public.booking_guests g where g.booking_id = b.id;
      return 'paid';
    elsif b.status = 'pending_approval' and b.payment_status = 'unpaid' then
      update public.bookings set payment_status = 'paid' where id = b.id;
      insert into public.notifications (user_id, type, channel, payload)
      values (b.owner_id, 'booking_paid', 'in_app', jsonb_build_object('booking_id', b.id, 'reference', b.reference));
      return 'paid';
    end if;
  else
    select * into o from public.service_orders where id = py.service_order_id for update;
    if o.status = 'pending_payment' then
      perform set_config('jolt.order_rpc', 'on', true);
      update public.service_orders set status = 'awaiting_provider', respond_by = now() + interval '15 minutes' where id = o.id;
      insert into public.notifications (user_id, type, channel, payload)
      select sp.user_id, 'service_order_new', 'in_app', jsonb_build_object('order_id', o.id, 'reference', o.reference)
      from public.service_providers sp where sp.id = o.provider_id;
      insert into public.notifications (phone, type, channel, payload)
      values (o.guest_phone, 'service_order_received', 'sms', jsonb_build_object('reference', o.reference, 'token', o.tracking_token));
      return 'paid';
    end if;
  end if;

  -- Late: the target stopped waiting for this payment. Keep it and refund it in full (executed by the server).
  insert into public.refunds (payment_id, amount, reason) values (py.id, py.amount, 'late_payment');
  return 'late_refund';
end $$;


-- 3. Weekly payouts (R9): one pending payout per beneficiary (and per real/test money) with a positive available and
--    a verified default bank account, none already open. The breakdown is the aged available per account.
create or replace function public.generate_payouts() returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  r record;
  acct record;
  bal jsonb;
  total bigint;
  n int := 0;
begin
  for r in
    select distinct case when split_part(account, ':', 1) = 'owner' then 'owner' else 'provider' end as btype,
           split_part(account, ':', 2)::uuid as bid, is_test
    from public.ledger_entries
    where account like 'owner:%' or account like 'provider:%' or account like 'cash_receivable:%'
  loop
    continue when exists (select 1 from public.payouts p where p.beneficiary_type = r.btype and p.beneficiary_id = r.bid
                          and p.is_test = r.is_test and p.status in ('pending', 'approved'));
    select * into acct from public.bank_accounts
    where holder_type = r.btype and holder_id = r.bid and verification_status = 'verified' and is_default
    order by updated_at desc limit 1;
    continue when not found;
    bal := public.beneficiary_balance(r.btype, r.bid, r.is_test);
    select coalesce(sum((x ->> 'amount')::bigint), 0) into total from jsonb_array_elements(bal -> 'accounts') x;
    continue when total <= 0;
    insert into public.payouts (beneficiary_type, beneficiary_id, amount, method, bank_account_id, period_end, is_test,
                                breakdown, bank_account_snapshot)
    values (r.btype, r.bid, total, 'bank_transfer', acct.id, public.riyadh_today(), r.is_test,
            (select jsonb_agg(x) from jsonb_array_elements(bal -> 'accounts') x where (x ->> 'amount')::bigint <> 0),
            jsonb_build_object('iban', acct.iban, 'beneficiary_name', acct.beneficiary_name, 'bank_name', acct.bank_name));
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('jolt-weekly-payouts', '0 3 * * 0', 'select public.generate_payouts()');
  end if;
end $$;

create or replace function public.require_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'NOT_ALLOWED' using errcode = '42501';
  end if;
end $$;

create or replace function public.require_reference(p_reference text) returns text
language plpgsql immutable set search_path = public as $$
begin
  if p_reference is null or char_length(btrim(p_reference)) not between 1 and 100 then
    raise exception 'REFERENCE_REQUIRED' using errcode = '22023';
  end if;
  return btrim(p_reference);
end $$;

-- 4. The admin's payout moves. Approval re-checks the bank account (still verified, same IBAN and name as at
--    generation) and the funds (no account's aged, unfrozen amount fell below its breakdown).
create or replace function public.admin_payout_action(p_payout uuid, p_action text, p_reference text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  p record;
  acct record;
  bal jsonb;
  ref text;
  lines jsonb;
begin
  perform public.require_admin();
  select * into p from public.payouts where id = p_payout for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_action = 'approve' and p.status = 'pending' then
    select * into acct from public.bank_accounts where id = p.bank_account_id;
    if not found or acct.verification_status <> 'verified' or acct.iban is distinct from p.bank_account_snapshot ->> 'iban'
       or acct.beneficiary_name is distinct from p.bank_account_snapshot ->> 'beneficiary_name' then
      raise exception 'BANK_ACCOUNT_CHANGED' using errcode = '23514';
    end if;
    bal := public.beneficiary_balance(p.beneficiary_type, p.beneficiary_id, p.is_test);
    if exists (select 1 from jsonb_array_elements(p.breakdown) b
               join jsonb_array_elements(bal -> 'accounts') a on a ->> 'account' = b ->> 'account'
               where (b ->> 'amount')::bigint > 0 and (a ->> 'amount')::bigint < (b ->> 'amount')::bigint) then
      raise exception 'FUNDS_CHANGED' using errcode = '23514';
    end if;
    update public.payouts set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p.id;
  elsif p_action = 'sent' and p.status = 'approved' then
    ref := public.require_reference(p_reference);
    select jsonb_agg(jsonb_build_object('account', b ->> 'account', 'amount', -(b ->> 'amount')::bigint, 'ref_type', 'payout',
                                        'ref_id', p.id, 'memo', 'payout ' || ref))
    into lines from jsonb_array_elements(p.breakdown) b;
    lines := coalesce(lines, '[]'::jsonb)
             || jsonb_build_object('account', 'gateway', 'amount', p.amount, 'ref_type', 'payout', 'ref_id', p.id, 'memo', 'payout ' || ref);
    perform public.post_ledger(jsonb_build_object('entries', lines, 'is_test', p.is_test));
    update public.payouts set status = 'sent', bank_reference = ref, sent_at = now() where id = p.id;
    insert into public.notifications (user_id, type, channel, payload)
    values (public.beneficiary_user(p.beneficiary_type, p.beneficiary_id), 'payout_sent', 'in_app',
            jsonb_build_object('payout_id', p.id, 'amount', p.amount));
  elsif p_action = 'failed' and p.status in ('pending', 'approved') then
    update public.payouts set status = 'failed' where id = p.id;
  else
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
end $$;

-- 5. Bank account verification by the admin.
create or replace function public.admin_verify_bank_account(p_account uuid, p_decision text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  a record;
begin
  perform public.require_admin();
  if p_decision not in ('verified', 'rejected') then
    raise exception 'DECISION_INVALID' using errcode = '22023';
  end if;
  update public.bank_accounts set verification_status = p_decision where id = p_account returning * into a;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if a.holder_type in ('owner', 'provider') then
    insert into public.notifications (user_id, type, channel, payload)
    values (public.beneficiary_user(a.holder_type, a.holder_id), 'bank_account_' || p_decision, 'in_app',
            jsonb_build_object('bank_account_id', a.id));
  end if;
end $$;

-- 6. Disputes (R11). Open: the payment's lines are frozen (left out of available and payouts). Won: released.
--    Lost: the earning is reversed, the rest of the guest's funds goes back to the gateway, unsent refunds are dropped
--    (the chargeback returned the money) and the payment is refunded.
create or replace function public.admin_open_dispute(p_payment uuid, p_notes text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  py record;
  did uuid;
begin
  perform public.require_admin();
  select * into py from public.payments where id = p_payment for update;
  if not found or py.status not in ('paid', 'partially_refunded') then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.disputes where payment_id = py.id and status = 'open') then
    raise exception 'DISPUTE_OPEN' using errcode = '23514';
  end if;
  insert into public.disputes (payment_id, notes) values (py.id, nullif(btrim(coalesce(p_notes, '')), '')) returning id into did;
  return did;
end $$;

create or replace function public.admin_resolve_dispute(p_dispute uuid, p_outcome text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  d record;
  py record;
  lines jsonb;
  rest bigint;
begin
  perform public.require_admin();
  if p_outcome not in ('won', 'lost') then
    raise exception 'DECISION_INVALID' using errcode = '22023';
  end if;
  select * into d from public.disputes where id = p_dispute for update;
  if not found or d.status <> 'open' then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  select * into py from public.payments where id = d.payment_id for update;
  update public.disputes set status = p_outcome where id = d.id;
  if p_outcome = 'won' then
    return;
  end if;
  select jsonb_agg(jsonb_build_object('account', account, 'amount', -amount, 'ref_type', 'payment', 'ref_id', py.id,
                                      'memo', 'chargeback reversal ' || py.reference))
  into lines from public.ledger_entries where ref_type = 'payment' and ref_id = py.id and memo like 'earned%';
  if lines is not null then
    perform public.post_ledger(jsonb_build_object('entries', lines, 'is_test', py.is_test));
  end if;
  select coalesce(sum(amount), 0) into rest from public.ledger_entries
  where ref_type = 'payment' and ref_id = py.id and account = 'guest_funds';
  if rest > 0 then
    perform public.post_ledger(jsonb_build_object('is_test', py.is_test, 'entries', jsonb_build_array(
      jsonb_build_object('account', 'guest_funds', 'amount', -rest, 'ref_type', 'payment', 'ref_id', py.id, 'memo', 'chargeback ' || py.reference),
      jsonb_build_object('account', 'gateway', 'amount', rest, 'ref_type', 'payment', 'ref_id', py.id, 'memo', 'chargeback ' || py.reference))));
  end if;
  delete from public.refunds where payment_id = py.id and status in ('pending', 'failed');
  update public.payments set status = 'refunded' where id = py.id;
  if py.booking_id is not null then
    update public.bookings set payment_status = 'refunded' where id = py.booking_id;
  end if;
end $$;

-- 7. Manual money (R12). A manual payment for a booking awaiting payment or the owner, confirmed like a gateway
--    payment with no fee; its refunds are sent by the admin and recorded with the bank reference.
create or replace function public.admin_record_manual_payment(p_booking uuid, p_reference text) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  b record;
  ref text;
  pid uuid;
begin
  perform public.require_admin();
  ref := public.require_reference(p_reference);
  select * into b from public.bookings where id = p_booking for update;
  if not found or b.status not in ('pending_payment', 'pending_approval') or b.payment_status <> 'unpaid'
     or public.paid_payment_of('booking', b.id) is not null or b.total <= 0 then
    raise exception 'NOT_PAYABLE' using errcode = '23514';
  end if;
  begin
    insert into public.payments (gateway, gateway_payment_id, purpose, booking_id, property_id, amount, verified_by)
    values ('manual', ref, 'booking', b.id, b.property_id, b.total, auth.uid()) returning id into pid;
  exception when unique_violation then
    raise exception 'REFERENCE_USED' using errcode = '23505';
  end;
  perform public.confirm_payment(pid, ref, 'paid', b.total, 'SAR', 0,
                                 jsonb_build_object('manual', true, 'reference', ref, 'recorded_by', auth.uid()));
  return pid;
end $$;

create or replace function public.admin_mark_manual_refund(p_refund uuid, p_bank_reference text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  ref text;
begin
  perform public.require_admin();
  ref := public.require_reference(p_bank_reference);
  if not exists (select 1 from public.refunds r join public.payments py on py.id = r.payment_id
                 where r.id = p_refund and py.gateway = 'manual' and r.status <> 'sent') then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  update public.refunds set bank_reference = ref, created_by = coalesce(created_by, auth.uid()) where id = p_refund;
  perform public.mark_refund(p_refund, true, null, null, jsonb_build_object('bank_reference', ref, 'recorded_by', auth.uid()));
end $$;

-- 8. A provider pays what they owe from cash orders (R10).
create or replace function public.admin_record_receivable_payment(p_provider uuid, p_amount bigint, p_reference text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  ref text;
begin
  perform public.require_admin();
  if p_amount is null or p_amount <= 0 then
    raise exception 'AMOUNT_INVALID' using errcode = '22023';
  end if;
  ref := public.require_reference(p_reference);
  if not exists (select 1 from public.service_providers where id = p_provider) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.post_ledger(jsonb_build_object('is_test', false, 'entries', jsonb_build_array(
    jsonb_build_object('account', 'cash_receivable:' || p_provider, 'amount', p_amount, 'ref_type', 'receivable', 'ref_id', p_provider,
                       'memo', 'receivable settlement ' || ref),
    jsonb_build_object('account', 'gateway', 'amount', -p_amount, 'ref_type', 'receivable', 'ref_id', p_provider,
                       'memo', 'receivable settlement ' || ref))));
end $$;

-- 9. Bank account proof documents (R13): private bucket bank-docs, paths <owner|provider>/<holder id>/<file>;
--    the holder writes and reads their own folder, admins read everything (the app opens them with signed URLs).
create or replace function public.can_access_bank_doc(name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  kind text := split_part(name, '/', 1);
  folder text := split_part(name, '/', 2);
begin
  if name !~ '^(owner|provider)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$' then
    return false;
  end if;
  return public.is_admin() or (kind = 'owner' and folder::uuid = auth.uid())
      or (kind = 'provider' and public.is_provider_user(folder::uuid));
end $$;

do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('bank-docs', 'bank-docs', false, 5 * 1024 * 1024, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
  on conflict (id) do nothing;
  create policy jolt_bank_docs_select on storage.objects for select to authenticated
    using (bucket_id = 'bank-docs' and public.can_access_bank_doc(name));
  create policy jolt_bank_docs_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'bank-docs' and public.can_access_bank_doc(name));
  create policy jolt_bank_docs_update on storage.objects for update to authenticated
    using (bucket_id = 'bank-docs' and public.can_access_bank_doc(name))
    with check (bucket_id = 'bank-docs' and public.can_access_bank_doc(name));
  create policy jolt_bank_docs_delete on storage.objects for delete to authenticated
    using (bucket_id = 'bank-docs' and public.can_access_bank_doc(name));
end $$;

-- 10. Grants.
do $$
declare f text;
begin
  foreach f in array array[
    'public.beneficiary_balance(text, uuid, boolean)', 'public.beneficiary_user(text, uuid)', 'public.generate_payouts()',
    'public.confirm_payment(uuid, text, text, bigint, text, bigint, jsonb)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
  foreach f in array array[
    'public.my_balance()', 'public.require_admin()', 'public.require_reference(text)', 'public.can_access_bank_doc(text)',
    'public.admin_payout_action(uuid, text, text)', 'public.admin_verify_bank_account(uuid, text)',
    'public.admin_open_dispute(uuid, text)', 'public.admin_resolve_dispute(uuid, text)',
    'public.admin_record_manual_payment(uuid, text)', 'public.admin_mark_manual_refund(uuid, text)',
    'public.admin_record_receivable_payment(uuid, bigint, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
