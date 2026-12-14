-- Partner Pricing phase 1: the admin manages supplier categories, and supplier decisions are audited.

create or replace function public.admin_save_category(p_id int, p_name text, p_sort int, p_active boolean) returns int
language plpgsql volatile security definer set search_path = public as $$
declare
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  cid int;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if char_length(nm) not between 2 and 60 then
    raise exception 'NAME_INVALID' using errcode = '22023';
  end if;
  if exists (select 1 from public.supplier_categories where lower(name) = lower(nm) and id is distinct from p_id) then
    raise exception 'NAME_TAKEN' using errcode = '23505';
  end if;
  if p_id is null then
    cid := nextval(pg_get_serial_sequence('public.supplier_categories', 'id'));
    insert into public.supplier_categories (id, name, slug, sort_order, active)
    values (cid, nm, 'cat-' || cid, greatest(0, least(coalesce(p_sort, 0), 100000)), coalesce(p_active, true));
  else
    update public.supplier_categories
       set name = nm, sort_order = greatest(0, least(coalesce(p_sort, sort_order), 100000)), active = coalesce(p_active, active)
     where id = p_id
    returning id into cid;
    if cid is null then
      raise exception 'NOT_FOUND' using errcode = 'P0002';
    end if;
  end if;
  return cid;
end $$;
revoke execute on function public.admin_save_category(int, text, int, boolean) from public, anon;
grant execute on function public.admin_save_category(int, text, int, boolean) to authenticated;

-- Who approved, returned, suspended or published what: the same append-only log as properties and services.
do $$
declare t text;
begin
  foreach t in array array['suppliers', 'supplier_products', 'partner_offers', 'supplier_categories']
  loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()',
                   t || '_audit', t);
  end loop;
end $$;
