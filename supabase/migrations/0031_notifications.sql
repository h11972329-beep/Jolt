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
alter table public.otp_verifications add column ip text;
create index otp_verifications_email_idx on public.otp_verifications (email, created_at);
create index otp_verifications_ip_idx on public.otp_verifications (ip, created_at) where ip is not null;
create index otp_verifications_email_sent_idx on public.otp_verifications (created_at) where email is not null;

-- Called only by the server (with the caller's IP): anyone could otherwise flood inboxes and use up the sending quota.
create or replace function public.request_email_otp(p_email text, p_phone text, p_ip text) returns uuid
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
      where email = mail and created_at > now() - interval '15 minutes') >= 3
     or (p_ip is not null and (select count(*) from public.otp_verifications
      where ip = left(p_ip, 64) and created_at > now() - interval '1 hour') >= 10)
     or (select count(*) from public.otp_verifications
      where email is not null and created_at > now() - interval '1 hour') >= 100 then
    raise exception 'OTP_RATE_LIMIT' using errcode = '23514';
  end if;
  code := lpad((((get_byte(b, 0)::bigint << 24) | (get_byte(b, 1) << 16) | (get_byte(b, 2) << 8) | get_byte(b, 3)) % 1000000)::text, 6, '0');
  insert into public.otp_verifications (phone, email, ip, code_hash, purpose, expires_at)
  values (p_phone, mail, left(p_ip, 64), extensions.crypt(code, extensions.gen_salt('bf')), 'booking', now() + interval '10 minutes');
  insert into public.notifications (email, type, channel, payload)
  values (mail, 'otp', 'email', jsonb_build_object('code', code))
  returning id into nid;
  return nid;
end $$;
revoke all on function public.request_email_otp(text, text, text) from public, anon, authenticated;
grant execute on function public.request_email_otp(text, text, text) to service_role;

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

-- Where a guest's SMS goes instead while no SMS provider is set up: the email proved for the booking or
-- order the message is about; otherwise the latest email proved (code used) for that phone. A code someone
-- requested for this phone but never used routes nothing.
create or replace function public.guest_email_for_message(p_phone text, p_payload jsonb) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  tok text := p_payload ->> 'token';
  found_email text;
begin
  if tok is not null then
    select g.email into found_email from public.bookings b join public.booking_guests g on g.booking_id = b.id
    where b.tracking_token = tok;
    if found_email is null then
      select coalesce(o.guest_email, g.email) into found_email from public.service_orders o
      left join public.booking_guests g on g.booking_id = o.booking_id
      where o.tracking_token = tok;
    end if;
    if found_email is not null then
      return found_email;
    end if;
  end if;
  return (select email from public.otp_verifications
          where phone = p_phone and email is not null and consumed_at is not null
          order by consumed_at desc limit 1);
end $$;
revoke all on function public.guest_email_for_message(text, jsonb) from public, anon, authenticated;
grant execute on function public.guest_email_for_message(text, jsonb) to service_role;

-- 3. Sender claims. A row is claimed by one sender at a time; a claim older
-- than 10 minutes (a sender that died) goes back to the queue.
create or replace function public.claim_notifications(p_limit int)
returns setof public.notifications
language plpgsql volatile security definer set search_path = public as $$
begin
  -- Another sender may be requeueing or holding the same stale rows: never wait for it.
  -- A claim that dies three times is given up on, so one bad row cannot loop forever.
  update public.notifications
  set status = case when attempts >= 3 then 'failed' else 'queued' end,
      error = case when attempts >= 3 then 'تعذّر الإرسال بعد عدة محاولات' else error end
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
  -- A failure goes back to the queue until it has had three attempts (providers fail transiently).
  update public.notifications
  set status = case when p_status = 'failed' and attempts < 3 then 'queued' else p_status end,
      error = left(p_error, 500),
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

-- A browser endpoint belongs to whoever is signed in on that browser now (only that browser knows it).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_SIGNED_IN' using errcode = '42501';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end $$;
revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;

-- 6. Live bell updates (Realtime respects the notifications RLS).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end $$;
