-- 0037 supplier signup: the supplier role, its signup switch, and the pre-publish review switch for supplier products.

insert into public.roles (key, name) values ('supplier', 'مورد') on conflict (key) do nothing;

insert into public.feature_flags (key, enabled, description) values
  ('supplier_signup', true, 'يسمح للموردين (شركاء Jolt) بإنشاء حسابات جديدة'),
  ('supplier_product_prereview', true, 'تُراجع منتجات الموردين قبل نشرها')
on conflict (key) do nothing;

-- Same as 0010, with supplier accepted and gated by its own switch. Signup can never request super_admin.
create or replace function public.handle_new_auth_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  requested text := new.raw_user_meta_data ->> 'role';
  granted public.app_role := case when requested in ('owner', 'provider', 'supplier') then requested::public.app_role else 'owner' end;
begin
  if not public.flag(case granted when 'provider' then 'provider_signup' when 'supplier' then 'supplier_signup' else 'owner_signup' end) then
    raise exception 'SIGNUP_CLOSED' using errcode = '42501';
  end if;
  insert into public.users (id, full_name, phone, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), coalesce(new.phone, new.raw_user_meta_data ->> 'phone'), new.email);
  insert into public.user_roles (user_id, role_id) select new.id, id from public.roles where key = granted;
  return new;
end $$;

revoke execute on function public.handle_new_auth_user() from public, anon, authenticated;
