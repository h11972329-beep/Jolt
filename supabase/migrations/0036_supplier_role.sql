-- 0036 supplier role (Jolt Partner Pricing). Alone in its file: a new enum value cannot be used in the transaction that adds it.
alter type public.app_role add value if not exists 'supplier';
