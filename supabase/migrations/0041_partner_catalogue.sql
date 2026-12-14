-- 0041 partner pricing phase 2: owner access, the owner catalogue, product views, and the plan switch.
-- Owners never read the product tables directly: these RPCs return owner-safe columns of visible products only.

-- 1. The plan feature, on for both current plans.
update public.plans set features = features || '{"partner_pricing": true}'::jsonb where key in ('basic', 'premium');

-- 2. Access: admins, or an owner whose live trial or paid period is on a plan with partner_pricing.
create or replace function public.has_partner_pricing() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.subscriptions s join public.plans pl on pl.id = s.plan_id
    where s.user_id = auth.uid() and s.status in ('trialing', 'active') and s.current_period_end > now()
      and pl.features ->> 'partner_pricing' = 'true')
$$;

create or replace function public.require_partner_pricing() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_partner_pricing() then
    raise exception 'NO_ACCESS' using errcode = '42501';
  end if;
end $$;

-- 3. Visible to owners: published, supplier approved, category active.
create or replace function public.product_visible(p_product uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.supplier_products p
    join public.suppliers s on s.id = p.supplier_id and s.status = 'approved'
    join public.supplier_categories cat on cat.id = p.category_id and cat.active
    where p.id = p_product and p.status = 'published')
$$;

-- Whether the product's partner terms still apply (offer_valid_until not passed, Riyadh day).
create or replace function public.product_terms_live(p_product uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select p.offer_valid_until is null or p.offer_valid_until >= (now() at time zone 'Asia/Riyadh')::date
                   from public.supplier_products p where p.id = p_product), false)
$$;

-- The unit with the lowest subscriber price (variants considered) and its base price.
-- Once the partner terms expire, partner prices stop applying and the base price is the price.
create or replace function public.product_best_unit(p_product uuid, out sub_price bigint, out base_price bigint)
language sql stable security definer set search_path = public as $$
  with t as (select public.product_terms_live(p_product) live)
  select coalesce(case when t.live then coalesce(v.partner_price, p.partner_price) end, v.base_price, p.base_price),
         coalesce(v.base_price, p.base_price)
  from public.supplier_products p
  cross join t
  left join public.product_variants v on v.product_id = p.id
  where p.id = p_product
  order by coalesce(case when t.live then coalesce(v.partner_price, p.partner_price) end, v.base_price, p.base_price) nulls last
  limit 1
$$;

-- The best availability across the product's units.
create or replace function public.product_stock(p_product uuid) returns public.stock_status
language sql stable security definer set search_path = public as $$
  select i.stock_status from public.product_inventory i
  where i.product_id = p_product
    and (i.variant_id is not null or not exists (select 1 from public.product_variants v where v.product_id = p_product))
  order by case i.stock_status when 'in_stock' then 1 when 'low' then 2 when 'on_order' then 3 else 4 end
  limit 1
$$;

create or replace function public.product_free(p_product uuid, p_kind public.offer_kind) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.partner_offers f where f.product_id = p_product and f.kind = p_kind and f.active
                   and not f.admin_flag and f.starts_at <= now() and (f.ends_at is null or f.ends_at > now()))
    and public.product_terms_live(p_product)
$$;

-- 4. The catalogue: visible products serving the city, filtered, sorted, paged.
create or replace function public.partner_catalogue(p_city int, p_category int, p_q text, p_sort text, p_limit int, p_offset int)
returns setof jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  term text := nullif(left(btrim(coalesce(p_q, '')), 60), '');
begin
  perform public.require_partner_pricing();
  return query
  with base as (
    select p.*, s.trade_name, u.sub_price, u.base_price best_base, c.delivery_available city_delivery, c.delivery_fee city_fee
    from public.supplier_products p
    join public.suppliers s on s.id = p.supplier_id and s.status = 'approved'
    join public.supplier_categories cat on cat.id = p.category_id and cat.active
    join lateral public.product_cities(p.id) c on c.city_id = p_city and (c.delivery_available or c.installation_available)
    cross join lateral public.product_best_unit(p.id) u
    where p.status = 'published'
      and (p_category is null or p.category_id = p_category)
      and (term is null or p.name ilike '%' || term || '%' or p.brand ilike '%' || term || '%')
  )
  select jsonb_build_object(
    'id', b.id, 'name', b.name, 'brand', b.brand, 'category_id', b.category_id, 'supplier_id', b.supplier_id,
    'supplier_name', b.trade_name,
    'cover_path', (select i.path from public.product_images i where i.product_id = b.id order by i.is_cover desc, i.sort_order limit 1),
    'price_type', b.price_type, 'show_negotiable', b.show_negotiable or b.price_type = 'negotiable',
    'sub_price', b.sub_price, 'base_price', b.best_base, 'stock_status', public.product_stock(b.id),
    'delivery_fee', case when b.city_delivery then b.city_fee end,
    'free_delivery', b.city_delivery and public.product_free(b.id, 'free_delivery'),
    'benefit', public.product_partner_benefit(b.id), 'published_at', b.published_at)
  from base b
  order by case when p_sort = 'price' then b.sub_price end asc nulls last, b.published_at desc, b.id
  limit greatest(1, least(coalesce(p_limit, 24), 48)) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- 5. One product for owners, with the chosen city's fees.
create or replace function public.partner_product(p_product uuid, p_city int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.supplier_products;
  s public.suppliers;
  live boolean;
begin
  perform public.require_partner_pricing();
  if not public.product_visible(p_product) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  select * into p from public.supplier_products where id = p_product;
  select * into s from public.suppliers where id = p.supplier_id;
  live := public.product_terms_live(p.id);
  return jsonb_build_object(
    'product', jsonb_build_object(
      'id', p.id, 'name', p.name, 'brand', p.brand, 'category_id', p.category_id,
      'category', (select name from public.supplier_categories where id = p.category_id),
      'description', p.description, 'specs', p.specs, 'video_url', p.video_url,
      'base_price', p.base_price, 'partner_price', case when live then p.partner_price end, 'price_type', p.price_type,
      'show_negotiable', p.show_negotiable or p.price_type = 'negotiable',
      'prices_include_vat', p.prices_include_vat, 'min_order_qty', p.min_order_qty, 'warranty', p.warranty,
      'sale_terms', p.sale_terms, 'return_policy', p.return_policy, 'offer_valid_until', p.offer_valid_until,
      'installation_available', p.installation_available, 'published_at', p.published_at),
    'images', coalesce((select jsonb_agg(i.path order by i.is_cover desc, i.sort_order) from public.product_images i where i.product_id = p.id), '[]'),
    'variants', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'base_price', v.base_price,
        'partner_price', case when live then v.partner_price end, 'stock_status', i.stock_status, 'quantity', i.quantity) order by v.sort_order, v.name)
      from public.product_variants v left join public.product_inventory i on i.variant_id = v.id
      where v.product_id = p.id), '[]'),
    'stock', (select jsonb_build_object('status', i.stock_status, 'quantity', i.quantity) from public.product_inventory i
              where i.product_id = p.id and i.variant_id is null),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('kind', o.kind, 'value', o.value, 'value_kind', o.value_kind,
        'min_qty', o.min_qty, 'ends_at', o.ends_at) order by o.kind)
      from public.partner_offers o where o.product_id = p.id and o.active and not o.admin_flag
        and o.starts_at <= now() and (o.ends_at is null or o.ends_at > now())
        and live), '[]'),
    'cities', coalesce((select jsonb_agg(jsonb_build_object('city_id', c.city_id, 'name_ar', ci.name_ar,
        'delivery_available', c.delivery_available, 'delivery_fee', c.delivery_fee,
        'installation_available', c.installation_available, 'installation_fee', c.installation_fee,
        'lead_days_min', c.lead_days_min, 'lead_days_max', c.lead_days_max) order by (c.city_id = p_city) desc, ci.name_ar)
      from public.product_cities(p.id) c join public.cities ci on ci.id = c.city_id), '[]'),
    'supplier', jsonb_build_object('id', s.id, 'trade_name', s.trade_name, 'logo_path', s.logo_path, 'about', s.about,
      'main_city', (select name_ar from public.cities where id = s.main_city_id), 'vat_registered', s.vat_number is not null),
    'benefit', public.product_partner_benefit(p.id));
end $$;

-- 6. Product views: one per owner, product and Riyadh day; admins and the supplier's own members are not counted.
create table public.product_views (
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  owner_id uuid not null references public.users (id) on delete cascade,
  viewed_on date not null default (now() at time zone 'Asia/Riyadh')::date,
  primary key (product_id, owner_id, viewed_on)
);
create index product_views_day_idx on public.product_views (product_id, viewed_on);
alter table public.product_views enable row level security;
create policy product_views_read on public.product_views for select to authenticated using (public.can_read_product(product_id));
revoke all on public.product_views from anon;
revoke insert, update, delete, truncate on public.product_views from authenticated;
grant select on public.product_views to authenticated;

create or replace function public.record_product_view(p_product uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() or public.is_supplier_member(public.product_supplier(p_product))
     or not public.has_partner_pricing() or not public.product_visible(p_product) then
    return;
  end if;
  -- The count lives in product_views only: touching the product row would move its updated_at and run its live checks.
  insert into public.product_views (product_id, owner_id) values (p_product, auth.uid()) on conflict do nothing;
end $$;

create or replace function public.supplier_view_counts(p_days int) returns table (product_id uuid, views bigint)
language sql stable security definer set search_path = public as $$
  select v.product_id, count(*) from public.product_views v
  join public.supplier_products p on p.id = v.product_id and p.supplier_id = public.require_supplier()
  where v.viewed_on > (now() at time zone 'Asia/Riyadh')::date - greatest(1, least(coalesce(p_days, 30), 365))
  group by v.product_id
$$;

-- 7. The admin's switch for one plan feature; nothing else on a plan is editable here.
create or replace function public.admin_set_plan_partner_pricing(p_plan_key text, p_enabled boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  update public.plans set features = features || jsonb_build_object('partner_pricing', coalesce(p_enabled, false))
  where key = p_plan_key;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
end $$;

-- 8. Grants.
do $$
declare f text;
begin
  foreach f in array array['public.has_partner_pricing()', 'public.partner_catalogue(int, int, text, text, int, int)',
    'public.partner_product(uuid, int)', 'public.record_product_view(uuid)', 'public.supplier_view_counts(int)',
    'public.admin_set_plan_partner_pricing(text, boolean)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  foreach f in array array['public.require_partner_pricing()', 'public.product_visible(uuid)', 'public.product_best_unit(uuid)', 'public.product_terms_live(uuid)',
    'public.product_stock(uuid)', 'public.product_free(uuid, public.offer_kind)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;
