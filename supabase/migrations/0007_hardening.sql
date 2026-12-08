-- 0007 hardening: fixes from the Supabase security advisor.

-- 1. Pin search_path on every trigger function (advisor 0011).
alter function public.touch_updated_at() set search_path = public;
alter function public.guard_user_status() set search_path = public;
alter function public.guard_property_admin_fields() set search_path = public;
alter function public.guard_property_insert() set search_path = public;
alter function public.guard_booking_owner_fields() set search_path = public;
alter function public.guard_order_provider_fields() set search_path = public;
alter function public.guard_provider_admin_fields() set search_path = public;
alter function public.guard_service_admin_fields() set search_path = public;
alter function public.forbid_mutation() set search_path = public;
alter function public.guard_bank_account() set search_path = public;
alter function public.guard_notification_update() set search_path = public;

-- 2. SECURITY DEFINER trigger functions are never called directly (EXECUTE is checked only at CREATE TRIGGER).
revoke execute on function public.audit_row() from public, anon, authenticated;
revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;

-- 3. Caller-identity helpers: only signed-in users (their policies and guards call them). Anon policies use
--    only flag(), is_admin() and property_is_public(), which stay callable.
do $$
declare f text;
begin
  foreach f in array array[
    'public.has_role(public.app_role)', 'public.is_trusted_caller()', 'public.owns_property(uuid)',
    'public.is_provider_user(uuid)', 'public.my_provider_id()', 'public.is_beneficiary(text, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- 4. Rulings, recorded where the advisor will show them.
comment on view public.public_services is
  'Intentionally runs with the owner''s rights: exposes active services without provider identity or location; filters explicitly.';
comment on view public.owner_service_orders is
  'Intentionally runs with the owner''s rights: owners see orders on their properties without provider identity; filters by owns_property()/is_admin().';
comment on view public.my_ledger is
  'Intentionally runs with the owner''s rights: returns only the caller''s own ledger accounts (auth.uid()/my_provider_id()).';
comment on table public.otp_verifications is
  'No policies by design: only the server (service_role) reads or writes OTP codes.';
