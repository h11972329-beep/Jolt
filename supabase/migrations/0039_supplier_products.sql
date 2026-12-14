-- 0039 supplier products (Jolt Partner Pricing, phase 1): products, photos, variants, stock, per-product delivery and
-- installation rates, partner offers, price history, the publish check, the partner badge, and the supplier-media bucket.
-- Every write is an RPC that re-checks membership; tables are read-only to members and admins.

-- 1. Types and tables.
create type public.product_status as enum ('draft', 'pending_review', 'published', 'hidden', 'rejected', 'suspended');
create type public.stock_status as enum ('in_stock', 'low', 'out', 'on_order');
create type public.price_type as enum ('fixed', 'from', 'negotiable');
create type public.offer_kind as enum ('percent', 'amount', 'special_price', 'free_delivery', 'free_installation', 'quantity');

create table public.supplier_products (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  category_id int references public.supplier_categories (id),
  name text not null check (char_length(btrim(name)) between 3 and 120),
  brand text check (char_length(brand) <= 60),
  description text check (char_length(btrim(description)) between 20 and 4000),
  specs jsonb not null default '[]' check (jsonb_typeof(specs) = 'array' and jsonb_array_length(specs) <= 30),
  video_url text check (video_url ~ '^https://(www\.)?(youtube\.com|youtu\.be|vimeo\.com)/' and char_length(video_url) <= 300),
  base_price bigint check (base_price between 1 and 1000000000),
  partner_price bigint check (partner_price between 1 and 1000000000),
  price_type public.price_type not null default 'fixed',
  show_negotiable boolean not null default false,
  prices_include_vat boolean not null default true,
  min_order_qty int not null default 1 check (min_order_qty between 1 and 100000),
  warranty text check (char_length(btrim(warranty)) between 2 and 500),
  sale_terms text check (char_length(btrim(sale_terms)) between 10 and 3000),
  return_policy text check (char_length(btrim(return_policy)) between 10 and 3000),
  offer_valid_until date,
  installation_available boolean not null default false,
  excluded_city_ids int[] not null default '{}',
  status public.product_status not null default 'draft',
  review_note text check (char_length(review_note) <= 500),
  badge_blocked boolean not null default false,
  badge_note text check (char_length(badge_note) <= 500),
  view_count int not null default 0,
  featured_until timestamptz, -- future use: promoted listings
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (partner_price is null or base_price is null or partner_price < base_price)
);
create index supplier_products_supplier_idx on public.supplier_products (supplier_id, status);
create index supplier_products_review_idx on public.supplier_products (status, updated_at) where status = 'pending_review';
create trigger supplier_products_touch before update on public.supplier_products for each row execute function public.touch_updated_at();

create table public.product_images (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  path text not null,
  sort_order int not null default 0,
  is_cover boolean not null default false
);
create index product_images_product_idx on public.product_images (product_id, sort_order);

create table public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  sku text check (char_length(sku) <= 60),
  base_price bigint check (base_price between 1 and 1000000000),
  partner_price bigint check (partner_price between 1 and 1000000000),
  sort_order int not null default 0,
  check (partner_price is null or base_price is null or partner_price < base_price)
);
create index product_variants_product_idx on public.product_variants (product_id, sort_order);

create table public.product_inventory (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  variant_id uuid references public.product_variants (id) on delete cascade,
  quantity int check (quantity between 0 and 10000000),
  stock_status public.stock_status
);
create unique index product_inventory_unit_idx on public.product_inventory
  (product_id, coalesce(variant_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- A quantity of 0 means out of stock, whatever the status says.
create or replace function public.product_inventory_zero_is_out() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.quantity = 0 then
    new.stock_status := 'out';
  end if;
  return new;
end $$;
create trigger product_inventory_zero before insert or update on public.product_inventory
  for each row execute function public.product_inventory_zero_is_out();

create table public.supplier_shipping_rates (
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  city_id int not null references public.cities (id),
  fee bigint not null check (fee between 0 and 10000000),
  lead_days_min int not null check (lead_days_min between 0 and 180),
  lead_days_max int not null check (lead_days_max between 0 and 180),
  primary key (product_id, city_id),
  check (lead_days_max >= lead_days_min)
);

create table public.supplier_installation_rates (
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  city_id int not null references public.cities (id),
  available boolean not null default true,
  fee bigint not null default 0 check (fee between 0 and 10000000),
  primary key (product_id, city_id)
);

create table public.partner_offers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  kind public.offer_kind not null,
  value bigint check (value >= 0),
  value_kind text check (value_kind in ('percent', 'amount')), -- for quantity offers
  min_qty int check (min_qty between 2 and 100000),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  active boolean not null default true,
  admin_flag boolean not null default false,
  admin_note text check (char_length(admin_note) <= 500),
  created_at timestamptz not null default now(),
  offer_group text generated always as (case kind when 'free_delivery' then 'free_delivery' when 'free_installation' then 'free_installation' else 'price' end) stored,
  check (ends_at is null or ends_at > starts_at),
  -- No stacking: one live price offer, one free delivery and one free installation at a time.
  constraint partner_offers_no_overlap exclude using gist (
    product_id with =, offer_group with =, tstzrange(starts_at, coalesce(ends_at, 'infinity'::timestamptz)) with &&
  ) where (active and not admin_flag)
);
create index partner_offers_product_idx on public.partner_offers (product_id);

create table public.product_price_history (
  id bigserial primary key,
  product_id uuid not null references public.supplier_products (id) on delete cascade,
  variant_id uuid,
  offer_id uuid,
  field text not null,
  old_value text,
  new_value text,
  changed_by uuid default auth.uid(),
  changed_at timestamptz not null default now()
);
create index product_price_history_product_idx on public.product_price_history (product_id, changed_at);

-- 2. Price history (for misleading-discount checks in phase 5).
create or replace function public.log_product_prices() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  pid uuid := case when tg_table_name = 'supplier_products' then new.id else (to_jsonb(new) ->> 'product_id')::uuid end;
  vid uuid := case when tg_table_name = 'product_variants' then new.id end;
begin
  if tg_op = 'UPDATE' and new.base_price is distinct from old.base_price then
    insert into public.product_price_history (product_id, variant_id, field, old_value, new_value)
    values (pid, vid, 'base_price', old.base_price::text, new.base_price::text);
  end if;
  if tg_op = 'UPDATE' and new.partner_price is distinct from old.partner_price then
    insert into public.product_price_history (product_id, variant_id, field, old_value, new_value)
    values (pid, vid, 'partner_price', old.partner_price::text, new.partner_price::text);
  end if;
  return null;
end $$;
create trigger supplier_products_prices after update on public.supplier_products
  for each row execute function public.log_product_prices();
create trigger product_variants_prices after update on public.product_variants
  for each row execute function public.log_product_prices();

create or replace function public.log_offer_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.product_price_history (product_id, offer_id, field, old_value, new_value)
  values (new.product_id, new.id, 'offer:' || new.kind,
          case when tg_op = 'UPDATE' then jsonb_build_object('value', old.value, 'ends_at', old.ends_at, 'active', old.active, 'admin_flag', old.admin_flag)::text end,
          jsonb_build_object('value', new.value, 'ends_at', new.ends_at, 'active', new.active, 'admin_flag', new.admin_flag)::text);
  return null;
end $$;
create trigger partner_offers_log after insert or update on public.partner_offers
  for each row execute function public.log_offer_change();

-- 3. Row access: members of the owning supplier and admins read; nobody writes directly.
create or replace function public.product_supplier(p_product uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select supplier_id from public.supplier_products where id = p_product
$$;
create or replace function public.can_read_product(p_product uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_supplier_member(public.product_supplier(p_product))
$$;

alter table public.supplier_products enable row level security;
alter table public.product_images enable row level security;
alter table public.product_variants enable row level security;
alter table public.product_inventory enable row level security;
alter table public.supplier_shipping_rates enable row level security;
alter table public.supplier_installation_rates enable row level security;
alter table public.partner_offers enable row level security;
alter table public.product_price_history enable row level security;

create policy supplier_products_read on public.supplier_products for select to authenticated
  using (public.is_supplier_member(supplier_id) or public.is_admin());
create policy product_images_read on public.product_images for select to authenticated using (public.can_read_product(product_id));
create policy product_variants_read on public.product_variants for select to authenticated using (public.can_read_product(product_id));
create policy product_inventory_read on public.product_inventory for select to authenticated using (public.can_read_product(product_id));
create policy shipping_rates_read on public.supplier_shipping_rates for select to authenticated using (public.can_read_product(product_id));
create policy installation_rates_read on public.supplier_installation_rates for select to authenticated using (public.can_read_product(product_id));
create policy partner_offers_read on public.partner_offers for select to authenticated using (public.can_read_product(product_id));
create policy price_history_read on public.product_price_history for select to authenticated using (public.can_read_product(product_id));

revoke all on public.supplier_products, public.product_images, public.product_variants, public.product_inventory,
  public.supplier_shipping_rates, public.supplier_installation_rates, public.partner_offers, public.product_price_history from anon;
revoke insert, update, delete, truncate on public.supplier_products, public.product_images, public.product_variants,
  public.product_inventory, public.supplier_shipping_rates, public.supplier_installation_rates, public.partner_offers,
  public.product_price_history from authenticated;
grant select on public.supplier_products, public.product_images, public.product_variants, public.product_inventory,
  public.supplier_shipping_rates, public.supplier_installation_rates, public.partner_offers, public.product_price_history to authenticated;

-- 4. Shared checks.
-- The caller's own product, locked; anyone else's (or a missing one) is refused.
create or replace function public.my_product(p_product uuid) returns public.supplier_products
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products;
begin
  select * into r from public.supplier_products where id = p_product for update;
  if not found or r.supplier_id is distinct from public.my_supplier_id() then
    raise exception 'NOT_YOUR_PRODUCT' using errcode = '42501';
  end if;
  return r;
end $$;

-- Every unit (each variant, or the product alone) must keep its effective subscriber price below its base price.
create or replace function public.check_product_prices(p_product uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if exists (
    select 1 from public.supplier_products p left join public.product_variants v on v.product_id = p.id
    where p.id = p_product
      and coalesce(v.partner_price, p.partner_price) >= coalesce(v.base_price, p.base_price)) then
    raise exception 'PARTNER_NOT_BELOW_BASE' using errcode = '23514';
  end if;
end $$;

-- The cities a product can be delivered to or installed in: the supplier's service areas, minus exclusions.
create or replace function public.product_cities(p_product uuid)
returns table (city_id int, delivery_available boolean, delivery_fee bigint, installation_available boolean, installation_fee bigint,
               lead_days_min int, lead_days_max int)
language sql stable security definer set search_path = public as $$
  select a.city_id, a.delivery_available, coalesce(sr.fee, a.delivery_fee),
         p.installation_available and a.installation_available and coalesce(ir.available, true),
         coalesce(ir.fee, a.installation_fee), coalesce(sr.lead_days_min, a.lead_days_min), coalesce(sr.lead_days_max, a.lead_days_max)
  from public.supplier_products p
  join public.supplier_service_areas a on a.supplier_id = p.supplier_id and not (a.city_id = any (p.excluded_city_ids))
  left join public.supplier_shipping_rates sr on sr.product_id = p.id and sr.city_id = a.city_id
  left join public.supplier_installation_rates ir on ir.product_id = p.id and ir.city_id = a.city_id
  where p.id = p_product
$$;

-- What blocks publishing, as codes the form turns into «أكمل قبل النشر: …».
create or replace function public.product_missing(p_product uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
declare
  p public.supplier_products;
  has_variants boolean;
begin
  select * into p from public.supplier_products where id = p_product;
  if not found or not public.can_read_product(p_product) then
    raise exception 'NOT_YOUR_PRODUCT' using errcode = '42501';
  end if;
  has_variants := exists (select 1 from public.product_variants where product_id = p.id);
  return array_remove(array[
    case when p.category_id is null or not exists (select 1 from public.supplier_categories where id = p.category_id and active) then 'category' end,
    case when p.description is null then 'description' end,
    case when not exists (select 1 from public.product_images where product_id = p.id) then 'photos' end,
    case when p.price_type <> 'negotiable' and exists (
      select 1 from (select null::bigint vb, null::bigint vp where not has_variants
                     union all select base_price, partner_price from public.product_variants where product_id = p.id) u
      where coalesce(u.vb, p.base_price) is null and coalesce(u.vp, p.partner_price) is null) then 'price' end,
    case when (not has_variants and not exists (select 1 from public.product_inventory i where i.product_id = p.id and i.variant_id is null and i.stock_status is not null))
           or (has_variants and exists (select 1 from public.product_variants v where v.product_id = p.id and not exists (
                 select 1 from public.product_inventory i where i.variant_id = v.id and i.stock_status is not null))) then 'stock' end,
    case when not exists (select 1 from public.product_cities(p.id)) then 'cities' end,
    case when p.sale_terms is null or p.return_policy is null then 'terms' end,
    case when p.warranty is null then 'warranty' end,
    case when (select status from public.suppliers where id = p.supplier_id) <> 'approved' then 'supplier_not_approved' end
  ], null);
end $$;

-- 5. Supplier RPCs.
create or replace function public.save_product(p_id uuid, p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  sid uuid := public.require_supplier();
  s public.suppliers;
  r public.supplier_products;
  pid uuid := p_id;
  ptype public.price_type := coalesce(nullif(p ->> 'price_type', '')::public.price_type, 'fixed');
  cat int := nullif(p ->> 'category_id', '')::int;
begin
  select * into s from public.suppliers where id = sid;
  if cat is not null and not exists (select 1 from public.supplier_categories where id = cat and active) then
    if pid is null or cat is distinct from (select category_id from public.supplier_products where id = pid) then
      raise exception 'BAD_CATEGORY' using errcode = '23514';
    end if;
  end if;
  if nullif(p ->> 'partner_price', '')::bigint >= nullif(p ->> 'base_price', '')::bigint then
    raise exception 'PARTNER_NOT_BELOW_BASE' using errcode = '23514';
  end if;
  if pid is null then
    insert into public.supplier_products (supplier_id, name, warranty, sale_terms, return_policy)
    values (sid, btrim(p ->> 'name'), s.default_warranty, s.default_sale_terms, s.default_return_policy)
    returning id into pid;
    insert into public.product_inventory (product_id) values (pid);
  else
    r := public.my_product(pid);
  end if;
  update public.supplier_products set
    category_id = cat,
    name = btrim(p ->> 'name'),
    brand = nullif(btrim(coalesce(p ->> 'brand', '')), ''),
    description = nullif(btrim(coalesce(p ->> 'description', '')), ''),
    specs = coalesce(p -> 'specs', '[]'),
    video_url = nullif(btrim(coalesce(p ->> 'video_url', '')), ''),
    base_price = nullif(p ->> 'base_price', '')::bigint,
    partner_price = nullif(p ->> 'partner_price', '')::bigint,
    price_type = ptype,
    show_negotiable = ptype = 'negotiable' or coalesce((p ->> 'show_negotiable')::boolean, false),
    prices_include_vat = coalesce((p ->> 'prices_include_vat')::boolean, true),
    min_order_qty = coalesce(nullif(p ->> 'min_order_qty', '')::int, 1),
    warranty = case when p ? 'warranty' then nullif(btrim(coalesce(p ->> 'warranty', '')), '') else warranty end,
    sale_terms = case when p ? 'sale_terms' then nullif(btrim(coalesce(p ->> 'sale_terms', '')), '') else sale_terms end,
    return_policy = case when p ? 'return_policy' then nullif(btrim(coalesce(p ->> 'return_policy', '')), '') else return_policy end,
    offer_valid_until = nullif(p ->> 'offer_valid_until', '')::date,
    installation_available = coalesce((p ->> 'installation_available')::boolean, false),
    excluded_city_ids = coalesce((select array_agg(x::int) from jsonb_array_elements_text(coalesce(p -> 'excluded_city_ids', '[]')) x), '{}')
  where id = pid;
  if exists (select 1 from jsonb_array_elements(coalesce(p -> 'specs', '[]')) e
             where jsonb_typeof(e) <> 'object' or char_length(btrim(coalesce(e ->> 'label', ''))) not between 1 and 60
                or char_length(btrim(coalesce(e ->> 'value', ''))) not between 1 and 200) then
    raise exception 'BAD_SPECS' using errcode = '23514';
  end if;
  if p ? 'stock_status' or p ? 'quantity' then
    update public.product_inventory set quantity = nullif(p ->> 'quantity', '')::int,
      stock_status = nullif(p ->> 'stock_status', '')::public.stock_status
    where product_id = pid and variant_id is null;
  end if;
  perform public.check_product_prices(pid);
  return pid;
end $$;

-- Replaces the photo list in the order given; the first is the cover. Paths sit under <supplier>/<product>/.
create or replace function public.set_product_images(p_product uuid, p_paths text[]) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
  prefix text := r.supplier_id::text || '/' || r.id::text || '/';
begin
  if coalesce(cardinality(p_paths), 0) > 10 then
    raise exception 'TOO_MANY_PHOTOS' using errcode = '23514';
  end if;
  if exists (select 1 from unnest(coalesce(p_paths, '{}')) x where left(x, char_length(prefix)) <> prefix or x !~ '^[^/]+/[^/]+/[A-Za-z0-9._-]{1,100}$') then
    raise exception 'BAD_PATH' using errcode = '22023';
  end if;
  delete from public.product_images where product_id = r.id;
  insert into public.product_images (product_id, path, sort_order, is_cover)
  select r.id, x, o::int - 1, o = 1 from unnest(coalesce(p_paths, '{}')) with ordinality as t(x, o);
end $$;

-- Replaces the variants. Rows with an id keep it (and their stock row); rows without one are new.
create or replace function public.save_product_variants(p_product uuid, p_rows jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
  e jsonb;
  vid uuid;
  n int := 0;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 30 then
    raise exception 'TOO_MANY_VARIANTS' using errcode = '23514';
  end if;
  delete from public.product_variants where product_id = r.id
    and id not in (select (x ->> 'id')::uuid from jsonb_array_elements(p_rows) x where x ? 'id' and nullif(x ->> 'id', '') is not null);
  for e in select * from jsonb_array_elements(p_rows) loop
    vid := nullif(e ->> 'id', '')::uuid;
    if vid is not null and not exists (select 1 from public.product_variants where id = vid and product_id = r.id) then
      raise exception 'NOT_YOUR_PRODUCT' using errcode = '42501';
    end if;
    if nullif(e ->> 'partner_price', '')::bigint >= coalesce(nullif(e ->> 'base_price', '')::bigint, r.base_price) then
      raise exception 'PARTNER_NOT_BELOW_BASE' using errcode = '23514';
    end if;
    if vid is null then
      insert into public.product_variants (product_id, name, sku, base_price, partner_price, sort_order)
      values (r.id, btrim(e ->> 'name'), nullif(btrim(coalesce(e ->> 'sku', '')), ''), nullif(e ->> 'base_price', '')::bigint,
              nullif(e ->> 'partner_price', '')::bigint, n)
      returning id into vid;
      insert into public.product_inventory (product_id, variant_id) values (r.id, vid);
    else
      update public.product_variants set name = btrim(e ->> 'name'), sku = nullif(btrim(coalesce(e ->> 'sku', '')), ''),
        base_price = nullif(e ->> 'base_price', '')::bigint, partner_price = nullif(e ->> 'partner_price', '')::bigint, sort_order = n
      where id = vid;
    end if;
    update public.product_inventory set quantity = nullif(e ->> 'quantity', '')::int,
      stock_status = nullif(e ->> 'stock_status', '')::public.stock_status
    where variant_id = vid;
    n := n + 1;
  end loop;
  perform public.check_product_prices(r.id);
end $$;

-- Per-city overrides. A product can change a city's fee and days, or turn installation off; never enable what the city does not offer.
create or replace function public.set_product_rates(p_product uuid, p_shipping jsonb, p_installation jsonb) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
begin
  if exists (select 1 from jsonb_array_elements(coalesce(p_shipping, '[]')) e where not exists (
               select 1 from public.supplier_service_areas a where a.supplier_id = r.supplier_id and a.city_id = (e ->> 'city_id')::int and a.delivery_available))
     or exists (select 1 from jsonb_array_elements(coalesce(p_installation, '[]')) e where not exists (
               select 1 from public.supplier_service_areas a where a.supplier_id = r.supplier_id and a.city_id = (e ->> 'city_id')::int and a.installation_available)) then
    raise exception 'CITY_NOT_SERVED' using errcode = '23514';
  end if;
  delete from public.supplier_shipping_rates where product_id = r.id;
  delete from public.supplier_installation_rates where product_id = r.id;
  insert into public.supplier_shipping_rates (product_id, city_id, fee, lead_days_min, lead_days_max)
  select r.id, (e ->> 'city_id')::int, (e ->> 'fee')::bigint, (e ->> 'lead_days_min')::int, (e ->> 'lead_days_max')::int
  from jsonb_array_elements(coalesce(p_shipping, '[]')) e;
  insert into public.supplier_installation_rates (product_id, city_id, available, fee)
  select r.id, (e ->> 'city_id')::int, coalesce((e ->> 'available')::boolean, true), coalesce((e ->> 'fee')::bigint, 0)
  from jsonb_array_elements(coalesce(p_installation, '[]')) e;
end $$;

-- Creates (p_id null) or edits an offer, after the rules in the spec (call 1).
create or replace function public.save_offer(p_id uuid, p_product uuid, p jsonb) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
  k public.offer_kind := (p ->> 'kind')::public.offer_kind;
  v bigint := nullif(p ->> 'value', '')::bigint;
  vk text := nullif(p ->> 'value_kind', '');
  mq int := nullif(p ->> 'min_qty', '')::int;
  st timestamptz := coalesce(nullif(p ->> 'starts_at', '')::timestamptz, now());
  en timestamptz := nullif(p ->> 'ends_at', '')::timestamptz;
  sub_min bigint;
  oid uuid := p_id;
begin
  if oid is not null and not exists (select 1 from public.partner_offers where id = oid and product_id = r.id) then
    raise exception 'NOT_YOUR_PRODUCT' using errcode = '42501';
  end if;
  -- A flag is the admin's call: the supplier cannot edit the offer, or replace it with another of the same kind.
  if exists (select 1 from public.partner_offers o where o.product_id = r.id and o.admin_flag and (o.ends_at is null or o.ends_at > now())
               and (o.id = oid or (oid is null and o.offer_group = case k when 'free_delivery' then 'free_delivery'
                                                     when 'free_installation' then 'free_installation' else 'price' end))) then
    raise exception 'OFFER_FLAGGED' using errcode = '23514';
  end if;
  select min(coalesce(vr.partner_price, r.partner_price, vr.base_price, r.base_price)) into sub_min
  from (select null::bigint partner_price, null::bigint base_price
        where not exists (select 1 from public.product_variants where product_id = r.id)
        union all select partner_price, base_price from public.product_variants where product_id = r.id) vr;
  if k in ('percent', 'amount', 'special_price') and en is null then
    raise exception 'ENDS_AT_REQUIRED' using errcode = '23514';
  end if;
  if en is not null and en <= st then
    raise exception 'BAD_OFFER' using errcode = '23514';
  end if;
  if r.offer_valid_until is not null and en is not null and (en at time zone 'Asia/Riyadh')::date > r.offer_valid_until then
    raise exception 'BEYOND_VALIDITY' using errcode = '23514';
  end if;
  if (k = 'percent' and (v is null or v not between 1 and 90))
     or (k = 'amount' and (v is null or v < 1 or sub_min is null or v >= sub_min))
     or (k = 'special_price' and (v is null or v < 1 or r.base_price is null or v >= r.base_price))
     or (k = 'quantity' and (mq is null or vk is null or v is null or v < 1
                             or (vk = 'percent' and v > 90) or (vk = 'amount' and (sub_min is null or v >= sub_min))))
     or (k in ('free_delivery', 'free_installation') and v is not null) then
    raise exception 'BAD_OFFER' using errcode = '23514';
  end if;
  if k = 'free_installation' and not r.installation_available then
    raise exception 'NO_INSTALLATION' using errcode = '23514';
  end if;
  begin
    if oid is null then
      insert into public.partner_offers (product_id, kind, value, value_kind, min_qty, starts_at, ends_at)
      values (r.id, k, v, case when k = 'quantity' then vk end, case when k = 'quantity' then mq end, st, en)
      returning id into oid;
    else
      update public.partner_offers set kind = k, value = v, value_kind = case when k = 'quantity' then vk end,
        min_qty = case when k = 'quantity' then mq end, starts_at = st, ends_at = en
      where id = oid;
    end if;
  exception when exclusion_violation then
    raise exception 'OFFER_OVERLAP' using errcode = '23514';
  end;
  return oid;
end $$;

create or replace function public.set_offer_active(p_offer uuid, p_active boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  pid uuid := (select product_id from public.partner_offers where id = p_offer);
begin
  perform public.my_product(pid);
  update public.partner_offers set active = p_active where id = p_offer;
exception when exclusion_violation then
  raise exception 'OFFER_OVERLAP' using errcode = '23514';
end $$;

create or replace function public.delete_offer(p_offer uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  perform public.my_product((select product_id from public.partner_offers where id = p_offer));
  if (select admin_flag from public.partner_offers where id = p_offer) then
    raise exception 'OFFER_FLAGGED' using errcode = '23514';
  end if;
  delete from public.partner_offers where id = p_offer;
end $$;

create or replace function public.publish_product(p_product uuid) returns text
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
  missing text[];
  next_status public.product_status;
begin
  if r.status not in ('draft', 'rejected') then
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  if (select status from public.suppliers where id = r.supplier_id) <> 'approved' then
    raise exception 'SUPPLIER_NOT_APPROVED' using errcode = '23514';
  end if;
  missing := public.product_missing(r.id);
  if cardinality(missing) > 0 then
    raise exception 'INCOMPLETE' using errcode = '23514', detail = array_to_string(missing, ',');
  end if;
  next_status := case when public.flag('supplier_product_prereview') then 'pending_review' else 'published' end;
  update public.supplier_products set status = next_status, review_note = null,
    published_at = case when next_status = 'published' then now() else published_at end
  where id = r.id;
  if next_status = 'pending_review' then
    perform public.notify_admins('product_submitted', jsonb_build_object('product_id', r.id, 'name', r.name));
  end if;
  return next_status::text;
end $$;

create or replace function public.set_product_visibility(p_product uuid, p_hidden boolean) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
begin
  if p_hidden and r.status = 'published' then
    update public.supplier_products set status = 'hidden' where id = r.id;
  elsif not p_hidden and r.status = 'hidden' then
    if (select status from public.suppliers where id = r.supplier_id) <> 'approved' then
      raise exception 'SUPPLIER_NOT_APPROVED' using errcode = '23514';
    end if;
    update public.supplier_products set status = 'published' where id = r.id;
  else
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
end $$;

-- Deletes a product and returns the storage paths the caller removes. Phase 2+ adds the inquiry/order check here.
create or replace function public.delete_product(p_product uuid) returns text[]
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products := public.my_product(p_product);
  paths text[];
begin
  select coalesce(array_agg(path order by sort_order), '{}') into paths from public.product_images where product_id = r.id;
  delete from public.supplier_products where id = r.id;
  return paths;
end $$;

-- 6. The partner badge: true only for a real, documented benefit (spec "Partner offers and the badge" and call 1).
create or replace function public.product_partner_benefit(p_product uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.supplier_products;
  expired boolean;
  o record;
  q record;
  best_saving bigint;
  best_base bigint;
  min_saving bigint;
  units int;
  qty_saving bigint;
  labels text[] := '{}';
begin
  select * into p from public.supplier_products where id = p_product;
  -- Members and admins see their own drafts; anyone else only a published product of an approved supplier.
  if not found or not (public.can_read_product(p.id) or (p.status = 'published'
      and exists (select 1 from public.suppliers s where s.id = p.supplier_id and s.status = 'approved'))) then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  expired := p.offer_valid_until is not null and p.offer_valid_until < (now() at time zone 'Asia/Riyadh')::date;
  if expired or p.badge_blocked then
    return jsonb_build_object('badge', false, 'saving_amount', null, 'saving_pct', null, 'up_to', false, 'labels', '[]'::jsonb,
                              'quantity', null, 'blocked', p.badge_blocked, 'expired', expired);
  end if;

  -- The live price offer (at most one, by the exclusion constraint) and the live quantity offer.
  select * into o from public.partner_offers
  where product_id = p.id and active and not admin_flag and kind in ('percent', 'amount', 'special_price')
    and starts_at <= now() and (ends_at is null or ends_at > now()) limit 1;
  select * into q from public.partner_offers
  where product_id = p.id and active and not admin_flag and kind = 'quantity'
    and starts_at <= now() and (ends_at is null or ends_at > now()) limit 1;

  with u as (
    select coalesce(v.base_price, p.base_price) base, coalesce(v.partner_price, p.partner_price, v.base_price, p.base_price) sub
    from (select null::bigint base_price, null::bigint partner_price
          where not exists (select 1 from public.product_variants where product_id = p.id)
          union all select base_price, partner_price from public.product_variants where product_id = p.id) v
  ), b as (
    select base, sub, least(sub, case o.kind
        when 'percent' then round(sub * (100 - o.value) / 100.0)::bigint
        when 'amount' then greatest(sub - o.value, 0)
        when 'special_price' then o.value
        else sub end) best
    from u
  )
  select max(case when base is not null and best < base then base - best end),
         min(coalesce(case when base is not null and best < base then base - best end, 0)),
         count(*),
         max(case when q.id is not null and base is not null then
               case q.value_kind when 'percent' then round(best * q.value / 100.0)::bigint else least(q.value, best) end end)
  into best_saving, min_saving, units, qty_saving
  from b;
  select base into best_base from (
    select coalesce(v.base_price, p.base_price) base,
           coalesce(v.base_price, p.base_price) - least(coalesce(v.partner_price, p.partner_price, v.base_price, p.base_price), case o.kind
             when 'percent' then round(coalesce(v.partner_price, p.partner_price, v.base_price, p.base_price) * (100 - o.value) / 100.0)::bigint
             when 'amount' then greatest(coalesce(v.partner_price, p.partner_price, v.base_price, p.base_price) - o.value, 0)
             when 'special_price' then o.value
             else coalesce(v.partner_price, p.partner_price, v.base_price, p.base_price) end) saving
    from (select null::bigint base_price, null::bigint partner_price
          where not exists (select 1 from public.product_variants where product_id = p.id)
          union all select base_price, partner_price from public.product_variants where product_id = p.id) v
  ) x where saving = best_saving order by base limit 1;

  if exists (select 1 from public.partner_offers f where f.product_id = p.id and f.kind = 'free_delivery' and f.active and not f.admin_flag
               and f.starts_at <= now() and (f.ends_at is null or f.ends_at > now()))
     and exists (select 1 from public.product_cities(p.id) c where c.delivery_available and c.delivery_fee > 0) then
    labels := labels || 'توصيل مجاني'::text;
  end if;
  if exists (select 1 from public.partner_offers f where f.product_id = p.id and f.kind = 'free_installation' and f.active and not f.admin_flag
               and f.starts_at <= now() and (f.ends_at is null or f.ends_at > now()))
     and exists (select 1 from public.product_cities(p.id) c where c.installation_available and c.installation_fee > 0) then
    labels := labels || 'تركيب مجاني'::text;
  end if;

  return jsonb_build_object(
    'badge', coalesce(best_saving, 0) > 0 or coalesce(qty_saving, 0) > 0 or cardinality(labels) > 0,
    'saving_amount', best_saving,
    'saving_pct', case when best_saving is not null then round(best_saving * 100.0 / best_base)::int end,
    'up_to', best_saving is not null and units > 1 and min_saving < best_saving,
    'labels', to_jsonb(labels),
    'quantity', case when coalesce(qty_saving, 0) > 0 then jsonb_build_object('min_qty', q.min_qty, 'saving_amount', qty_saving) end,
    'blocked', false, 'expired', false);
end $$;

-- 7. Admin RPCs.
create or replace function public.admin_review_product(p_product uuid, p_decision text, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  r public.supplier_products;
  note text := nullif(btrim(coalesce(p_note, '')), '');
  sup public.supplier_status;
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  select * into r from public.supplier_products where id = p_product for update;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
  if p_decision in ('reject', 'suspend') and (note is null or char_length(note) not between 3 and 500) then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  sup := (select status from public.suppliers where id = r.supplier_id);
  if p_decision = 'approve' and r.status = 'pending_review' and sup = 'approved' then
    if cardinality(public.product_missing(r.id)) > 0 then
      raise exception 'INCOMPLETE' using errcode = '23514', detail = array_to_string(public.product_missing(r.id), ',');
    end if;
    update public.supplier_products set status = 'published', review_note = null, published_at = now() where id = r.id;
  elsif p_decision = 'reject' and r.status = 'pending_review' then
    update public.supplier_products set status = 'rejected', review_note = note where id = r.id;
  elsif p_decision = 'suspend' and r.status in ('published', 'hidden', 'pending_review') then
    update public.supplier_products set status = 'suspended', review_note = note where id = r.id;
  elsif p_decision = 'reinstate' and r.status = 'suspended' and sup = 'approved' then
    update public.supplier_products set status = 'published', review_note = null, published_at = coalesce(published_at, now()) where id = r.id;
  else
    raise exception 'BAD_TRANSITION' using errcode = '23514';
  end if;
  perform public.notify_supplier(r.supplier_id,
    case p_decision when 'approve' then 'product_approved' when 'reject' then 'product_rejected'
                    when 'suspend' then 'product_suspended' else 'product_reinstated' end,
    jsonb_build_object('product_id', r.id, 'name', r.name, 'note', note));
end $$;

create or replace function public.admin_set_badge_block(p_product uuid, p_blocked boolean, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if p_blocked and (note is null or char_length(note) not between 3 and 500) then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  update public.supplier_products set badge_blocked = p_blocked, badge_note = case when p_blocked then note end where id = p_product;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
end $$;

create or replace function public.admin_flag_offer(p_offer uuid, p_flag boolean, p_note text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'ADMIN_ONLY' using errcode = '42501';
  end if;
  if p_flag and (note is null or char_length(note) not between 3 and 500) then
    raise exception 'NOTE_REQUIRED' using errcode = '22023';
  end if;
  update public.partner_offers set admin_flag = p_flag, admin_note = case when p_flag then note end where id = p_offer;
  if not found then
    raise exception 'NOT_FOUND' using errcode = 'P0002';
  end if;
exception when exclusion_violation then
  raise exception 'OFFER_OVERLAP' using errcode = '23514';
end $$;

-- A member may remove any object under their store's folder, also after its product row is gone (delete_product).
create or replace function public.can_delete_supplier_object(name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  sup text := split_part(name, '/', 1);
begin
  if sup !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_admin() or public.is_supplier_member(sup::uuid);
end $$;

-- 7b. Guards checked when the transaction ends, whichever RPC made the change:
--  * a live amount offer stays below the lowest subscriber price (no saving larger than the price);
--  * a published, hidden or pending product keeps everything publishing requires.
create or replace function public.check_live_product() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  rec jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  pid uuid := case when tg_table_name = 'supplier_products' then (rec ->> 'id')::uuid else (rec ->> 'product_id')::uuid end;
  r public.supplier_products;
  sub_min bigint;
  missing text[];
begin
  select * into r from public.supplier_products where id = pid;
  if not found then
    return null;
  end if;
  select min(coalesce(vr.partner_price, r.partner_price, vr.base_price, r.base_price)) into sub_min
  from (select null::bigint partner_price, null::bigint base_price
        where not exists (select 1 from public.product_variants where product_id = r.id)
        union all select partner_price, base_price from public.product_variants where product_id = r.id) vr;
  if exists (select 1 from public.partner_offers o where o.product_id = r.id and not o.admin_flag and (o.ends_at is null or o.ends_at > now())
               and ((o.kind = 'amount' or (o.kind = 'quantity' and o.value_kind = 'amount')) and (sub_min is null or o.value >= sub_min)
                    or (o.kind = 'special_price' and (r.base_price is null or o.value >= r.base_price)))) then
    raise exception 'OFFER_EXCEEDS_PRICE' using errcode = '23514';
  end if;
  if r.status in ('published', 'hidden', 'pending_review') then
    missing := array_remove(public.product_missing(r.id), 'supplier_not_approved');
    if cardinality(missing) > 0 then
      raise exception 'INCOMPLETE' using errcode = '23514', detail = array_to_string(missing, ',');
    end if;
  end if;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['supplier_products', 'product_images', 'product_variants', 'product_inventory', 'partner_offers'] loop
    execute format('create constraint trigger %I after insert or update or delete on public.%I deferrable initially deferred
                    for each row execute function public.check_live_product()', t || '_live_check', t);
  end loop;
end $$;

-- 8. Storage: supplier-media/<supplier>/<product>/<file> and supplier-media/<supplier>/logo/<file>; members or admins write.
create or replace function public.can_write_supplier_object(name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  sup text := split_part(name, '/', 1);
  sub text := split_part(name, '/', 2);
begin
  if name !~ '^[^/]+/[^/]+/[^/]+$' or sup !~ uuid_re or (sub <> 'logo' and sub !~ uuid_re) then
    return false;
  end if;
  if public.is_admin() then
    return true;
  end if;
  return public.is_supplier_member(sup::uuid)
     and (sub = 'logo' or exists (select 1 from public.supplier_products p where p.id = sub::uuid and p.supplier_id = sup::uuid));
end $$;

do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('supplier-media', 'supplier-media', true, 5 * 1024 * 1024, array['image/webp', 'image/jpeg', 'image/png', 'image/avif'])
  on conflict (id) do nothing;
  create policy jolt_supplier_media_select on storage.objects for select to authenticated
    using (bucket_id = 'supplier-media' and public.can_write_supplier_object(name));
  create policy jolt_supplier_media_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'supplier-media' and public.can_write_supplier_object(name));
  create policy jolt_supplier_media_update on storage.objects for update to authenticated
    using (bucket_id = 'supplier-media' and public.can_write_supplier_object(name))
    with check (bucket_id = 'supplier-media' and public.can_write_supplier_object(name));
  create policy jolt_supplier_media_delete on storage.objects for delete to authenticated
    using (bucket_id = 'supplier-media' and public.can_delete_supplier_object(name));
end $$;

-- 9. Grants.
do $$
declare f text;
begin
  foreach f in array array[
    'public.product_missing(uuid)', 'public.save_product(uuid, jsonb)', 'public.set_product_images(uuid, text[])',
    'public.save_product_variants(uuid, jsonb)', 'public.set_product_rates(uuid, jsonb, jsonb)', 'public.save_offer(uuid, uuid, jsonb)',
    'public.set_offer_active(uuid, boolean)', 'public.delete_offer(uuid)', 'public.publish_product(uuid)',
    'public.set_product_visibility(uuid, boolean)', 'public.delete_product(uuid)', 'public.product_partner_benefit(uuid)',
    'public.admin_review_product(uuid, text, text)', 'public.admin_set_badge_block(uuid, boolean, text)',
    'public.admin_flag_offer(uuid, boolean, text)', 'public.can_write_supplier_object(text)', 'public.can_delete_supplier_object(text)'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
  foreach f in array array['public.my_product(uuid)', 'public.check_product_prices(uuid)', 'public.product_supplier(uuid)',
                           'public.can_read_product(uuid)', 'public.log_product_prices()', 'public.log_offer_change()',
                           'public.product_inventory_zero_is_out()', 'public.product_cities(uuid)', 'public.check_live_product()'] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- Policies call these as the reader.
  grant execute on function public.can_read_product(uuid), public.product_supplier(uuid) to authenticated;
end $$;
