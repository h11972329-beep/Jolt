-- Guests now verify by email (request_email_otp, server-only). The old SMS code request stays for the
-- server alone: open to visitors it could be used to send paid SMS once an SMS provider is connected.
revoke all on function public.request_otp(text) from public, anon, authenticated;
grant execute on function public.request_otp(text) to service_role;
