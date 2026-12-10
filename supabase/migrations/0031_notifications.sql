-- Phase 11: notification outbox delivery, guest email OTP, Web Push subscriptions.

-- 1. Outbox: email recipients, an in-flight state, attempt tracking.
alter table public.notifications add column email text;
alter table public.notifications add column attempts int not null default 0;
alter table public.notifications add column claimed_at timestamptz;
alter table public.notifications drop constraint notifications_check;
alter table public.notifications add constraint notifications_recipient_check
  check (user_id is not null or phone is not null or email is not null);
alter table public.notifications drop constraint notifications_status_check;
alter table public.notifications add constraint notifications_status_check
  check (status in ('queued', 'sending', 'sent', 'failed', 'skipped'));
create index notifications_sending_idx on public.notifications (claimed_at) where status = 'sending';

-- 2. Email OTP. The code is still checked by phone (check_otp), so the booking
-- and service-order RPCs keep their signatures; the email is where it was sent.
alter table public.otp_verifications add column email text;
create index otp_verifications_email_idx on public.otp_verifications (email, created_at);

create or replace function public.request_email_otp(p_email text, p_phone text) returns uuid
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  mail text := lower(btrim(coalesce(p_email, '')));
  b bytea := extensions.gen_random_bytes(4);
  code text;
  nid uuid;
begin
  if char_length(mail) > 254 or mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'EMAIL_INVALID' using errcode = '22023';
  end if;
  if p_phone is null or p_phone !~ '^05[0-9]{8}$' then
    raise exception 'PHONE_INVALID' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('jolt.otp:' || p_phone));
  perform pg_advisory_xact_lock(hashtext('jolt.otp-email:' || mail));
  if (select count(*) from public.otp_verifications
      where phone = p_phone and created_at > now() - interval '15 minutes') >= 3
     or (select count(*) from public.otp_verifications
      where email = mail and created_at > now() - interval '15 minutes') >= 3 then
    raise exception 'OTP_RATE_LIMIT' using errcode = '23514';
  end if;
  code := lpad((((get_byte(b, 0)::bigint << 24) | (get_byte(b, 1) << 16) | (get_byte(b, 2) << 8) | get_byte(b, 3)) % 1000000)::text, 6, '0');
  insert into public.otp_verifications (phone, email, code_hash, purpose, expires_at)
  values (p_phone, mail, extensions.crypt(code, extensions.gen_salt('bf')), 'booking', now() + interval '10 minutes');
  insert into public.notifications (email, type, channel, payload)
  values (mail, 'otp', 'email', jsonb_build_object('code', code))
  returning id into nid;
  return nid;
end $$;
revoke all on function public.request_email_otp(text, text) from public;
grant execute on function public.request_email_otp(text, text) to anon, authenticated, service_role;

-- The email a guest proved with the code they just used for this phone.
create or replace function public.verified_email_for_phone(p_phone text) returns text
language sql stable security definer set search_path = public as $$
  select email from public.otp_verifications
  where phone = p_phone and email is not null and consumed_at > now() - interval '15 minutes'
  order by consumed_at desc limit 1
$$;
revoke all on function public.verified_email_for_phone(text) from public, anon, authenticated;

create or replace function public.fill_guest_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'booking_guests' then
    new.email := coalesce(new.email, public.verified_email_for_phone(new.phone));
  else
    new.guest_email := coalesce(new.guest_email, public.verified_email_for_phone(new.guest_phone));
  end if;
  return new;
end $$;
revoke all on function public.fill_guest_email() from public, anon, authenticated;

alter table public.service_orders add column guest_email text;
create trigger booking_guests_fill_email before insert on public.booking_guests
  for each row execute function public.fill_guest_email();
create trigger service_orders_fill_email before insert on public.service_orders
  for each row execute function public.fill_guest_email();

-- Where a guest's SMS can go instead while no SMS provider is set up.
create or replace function public.guest_email_for_phone(p_phone text) returns text
language sql stable security definer set search_path = public as $$
  select email from public.otp_verifications
  where phone = p_phone and email is not null
  order by created_at desc limit 1
$$;
revoke all on function public.guest_email_for_phone(text) from public, anon, authenticated;
grant execute on function public.guest_email_for_phone(text) to service_role;

-- 3. Sender claims. A row is claimed by one sender at a time; a claim older
-- than 10 minutes (a sender that died) goes back to the queue.
create or replace function public.claim_notifications(p_limit int)
returns setof public.notifications
language plpgsql volatile security definer set search_path = public as $$
begin
  -- Another sender may be requeueing or holding the same stale rows: never wait for it.
  update public.notifications set status = 'queued'
  where id in (select id from public.notifications
               where status = 'sending' and claimed_at < now() - interval '10 minutes'
               for update skip locked);
  return query
  update public.notifications n set status = 'sending', attempts = n.attempts + 1, claimed_at = now()
  where n.id in (
    select id from public.notifications
    where status = 'queued' order by created_at
    limit greatest(1, least(coalesce(p_limit, 50), 500))
    for update skip locked)
  returning n.*;
end $$;

create or replace function public.claim_notification(p_id uuid)
returns setof public.notifications
language sql volatile security definer set search_path = public as $$
  update public.notifications n set status = 'sending', attempts = n.attempts + 1, claimed_at = now()
  where n.id = (select id from public.notifications where id = p_id and status = 'queued' for update skip locked)
  returning n.*
$$;

create or replace function public.finish_notification(p_id uuid, p_status text, p_error text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if p_status not in ('sent', 'failed', 'skipped') then
    raise exception 'STATUS_INVALID' using errcode = '22023';
  end if;
  update public.notifications
  set status = p_status, error = left(p_error, 500),
      sent_at = case when p_status = 'sent' then now() else sent_at end
  where id = p_id and status = 'sending';
end $$;

revoke all on function public.claim_notifications(int) from public, anon, authenticated;
revoke all on function public.claim_notification(uuid) from public, anon, authenticated;
revoke all on function public.finish_notification(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_notifications(int) to service_role;
grant execute on function public.claim_notification(uuid) to service_role;
grant execute on function public.finish_notification(uuid, text, text) to service_role;

-- 4. In-app: mark everything of mine read.
create or replace function public.mark_notifications_read() returns void
language sql volatile security invoker set search_path = public as $$
  update public.notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and channel = 'in_app'
$$;
revoke all on function public.mark_notifications_read() from public, anon;
grant execute on function public.mark_notifications_read() to authenticated;

-- 5. Web Push subscriptions, one row per browser endpoint.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://'),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy push_subscriptions_self on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, delete on public.push_subscriptions to authenticated;

-- 6. Live bell updates (Realtime respects the notifications RLS).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end $$;
