-- HANZELUX initial schema for Supabase. Run in the SQL Editor as the project owner.
create extension if not exists pgcrypto;

create type public.marketplace_role as enum ('customer', 'seller', 'owner');
create type public.product_status as enum ('pending', 'approved', 'rejected', 'archived');
create type public.seller_request_status as enum ('pending', 'approved', 'rejected');
create type public.order_status as enum ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'refunded');
create type public.review_status as enum ('pending', 'published', 'rejected');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  phone text,
  role public.marketplace_role not null default 'customer',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  active boolean not null default true,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles(id) on delete restrict,
  category_id uuid not null references public.categories(id) on delete restrict,
  name text not null check (char_length(name) between 2 and 160),
  description text not null default '',
  price numeric(12,2) not null check (price > 0),
  stock integer not null default 0 check (stock >= 0),
  image_url text,
  status public.product_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.seller_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  store_name text not null check (char_length(store_name) between 2 and 100),
  description text not null default '',
  status public.seller_request_status not null default 'pending',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index seller_requests_one_pending_per_user on public.seller_requests(user_id) where status = 'pending';

create table public.addresses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  recipient_name text not null,
  phone text not null,
  line1 text not null,
  line2 text,
  city text not null,
  province text not null,
  postal_code text not null default '',
  country text not null default 'Pakistan' check (country = 'Pakistan'),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index addresses_user_id_idx on public.addresses(user_id);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  address_id uuid not null references public.addresses(id) on delete restrict,
  status public.order_status not null default 'pending',
  payment_method text not null default 'cod' check (payment_method = 'cod'),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  shipping_amount numeric(12,2) not null default 0 check (shipping_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_customer_created_idx on public.orders(customer_id, created_at desc);
create index orders_status_created_idx on public.orders(status, created_at desc);

create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  seller_id uuid not null references public.profiles(id) on delete restrict,
  product_name text not null,
  unit_price numeric(12,2) not null check (unit_price > 0),
  quantity integer not null check (quantity > 0),
  commission_amount numeric(12,2) not null default 0 check (commission_amount >= 0),
  created_at timestamptz not null default now()
);
create index order_items_order_id_idx on public.order_items(order_id);
create index order_items_seller_created_idx on public.order_items(seller_id, created_at desc);
create index order_items_product_id_idx on public.order_items(product_id);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 2000),
  status public.review_status not null default 'pending',
  created_at timestamptz not null default now(),
  unique (product_id, user_id)
);
create index reviews_product_status_idx on public.reviews(product_id, status);

create table public.cart_items (
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity between 1 and 99),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_created_idx on public.notifications(user_id, created_at desc);

create table public.store_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.store_settings(key, value) values
  ('store_name', '"HANZELUX"'),
  ('tagline', '"Your Market. Your Rules."'),
  ('currency', '"PKR"'),
  ('country', '"Pakistan"'),
  ('commission_percent', '10')
on conflict (key) do nothing;

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.is_marketplace_owner()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'owner');
$$;

create or replace function public.is_marketplace_seller()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('seller', 'owner'));
$$;

create or replace function public.protect_profile_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.role <> 'customer' and auth.role() <> 'service_role' and auth.uid() is not null then
      raise exception 'New profiles must start as customers';
    end if;
  elsif new.role is distinct from old.role
      and auth.role() <> 'service_role'
      and auth.uid() is not null
      and not public.is_marketplace_owner() then
    raise exception 'Only the marketplace owner can change account roles';
  end if;
  return new;
end;
$$;

create or replace function public.protect_product_listing()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.role() = 'service_role' or public.is_marketplace_owner() then
    return new;
  end if;
  if auth.uid() is null or not public.is_marketplace_seller() or new.seller_id <> auth.uid() then
    raise exception 'Only approved sellers can manage their own listings';
  end if;
  if tg_op = 'INSERT' then
    new.status := 'pending';
  else
    if new.seller_id <> old.seller_id then
      raise exception 'A listing cannot be transferred to another seller';
    end if;
    new.status := 'pending';
  end if;
  return new;
end;
$$;

create or replace function public.customer_owns_order(check_order_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.orders where id = check_order_id and customer_id = auth.uid());
$$;

create or replace function public.seller_has_order(check_order_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.order_items where order_id = check_order_id and seller_id = auth.uid());
$$;

create or replace function public.customer_bought_product(check_product_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.order_items oi join public.orders o on o.id = oi.order_id
    where oi.product_id = check_product_id and o.customer_id = auth.uid() and o.status <> 'cancelled'
  );
$$;

create or replace function public.create_profile_for_new_user()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.profiles(id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', ''));
  return new;
end;
$$;
create trigger auth_user_profile after insert on auth.users
for each row execute function public.create_profile_for_new_user();

create trigger profiles_role_guard before insert or update of role on public.profiles
for each row execute function public.protect_profile_role();
create trigger products_listing_guard before insert or update on public.products
for each row execute function public.protect_product_listing();
create trigger profiles_touch_updated_at before update on public.profiles
for each row execute function public.touch_updated_at();
create trigger products_touch_updated_at before update on public.products
for each row execute function public.touch_updated_at();
create trigger orders_touch_updated_at before update on public.orders
for each row execute function public.touch_updated_at();
create trigger settings_touch_updated_at before update on public.store_settings
for each row execute function public.touch_updated_at();

create or replace function public.place_order(p_address_id uuid, p_items jsonb)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user_id uuid := auth.uid();
  v_order_id uuid;
  v_product public.products%rowtype;
  v_item jsonb;
  v_product_id uuid;
  v_quantity integer;
  v_subtotal numeric(12,2) := 0;
  v_commission_percent numeric(5,2) := 10;
begin
  if v_user_id is null then raise exception 'Sign in before placing an order'; end if;
  if not exists (select 1 from public.addresses where id = p_address_id and user_id = v_user_id) then
    raise exception 'The selected delivery address is not yours';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'An order must contain between 1 and 50 items';
  end if;
  select (value #>> '{}')::numeric into v_commission_percent
    from public.store_settings where key = 'commission_percent';
  v_commission_percent := coalesce(v_commission_percent, 10);
  if v_commission_percent < 0 or v_commission_percent > 100 then
    raise exception 'Marketplace commission setting is invalid';
  end if;

  insert into public.orders(order_number, customer_id, address_id)
  values ('HXL-' || to_char(now() at time zone 'utc', 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), v_user_id, p_address_id)
  returning id into v_order_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_product_id := (v_item ->> 'product_id')::uuid;
    v_quantity := (v_item ->> 'quantity')::integer;
    if v_quantity < 1 or v_quantity > 99 then raise exception 'Item quantity must be between 1 and 99'; end if;
    update public.products
      set stock = stock - v_quantity
      where id = v_product_id and status = 'approved' and stock >= v_quantity
      returning * into v_product;
    if not found then raise exception 'A product is unavailable or has insufficient stock'; end if;

    insert into public.order_items(order_id, product_id, seller_id, product_name, unit_price, quantity, commission_amount)
    values (v_order_id, v_product.id, v_product.seller_id, v_product.name, v_product.price, v_quantity,
      round(v_product.price * v_quantity * v_commission_percent / 100, 2));
    v_subtotal := v_subtotal + v_product.price * v_quantity;
  end loop;

  update public.orders set subtotal = v_subtotal where id = v_order_id;
  insert into public.notifications(user_id, title, message)
    select distinct seller_id, 'New order received', 'A new order is waiting in your seller dashboard.'
    from public.order_items where order_id = v_order_id;
  return v_order_id;
end;
$$;

revoke all on function public.place_order(uuid, jsonb) from public, anon;
grant execute on function public.place_order(uuid, jsonb) to authenticated;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.seller_requests enable row level security;
alter table public.addresses enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.reviews enable row level security;
alter table public.cart_items enable row level security;
alter table public.notifications enable row level security;
alter table public.store_settings enable row level security;

create policy "Profiles readable by account or owner" on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_marketplace_owner());
create policy "Accounts update their own profile" on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_marketplace_owner())
  with check (id = auth.uid() or public.is_marketplace_owner());

create policy "Active categories are public" on public.categories for select to anon, authenticated using (active or public.is_marketplace_owner());
create policy "Owner manages categories" on public.categories for all to authenticated
  using (public.is_marketplace_owner()) with check (public.is_marketplace_owner());

create policy "Approved products are public; sellers and owner see all" on public.products for select to anon, authenticated
  using (status = 'approved' or seller_id = auth.uid() or public.is_marketplace_owner());
create policy "Sellers create their own products" on public.products for insert to authenticated
  with check (seller_id = auth.uid() and public.is_marketplace_seller());
create policy "Sellers and owner update products" on public.products for update to authenticated
  using (seller_id = auth.uid() or public.is_marketplace_owner())
  with check (seller_id = auth.uid() or public.is_marketplace_owner());
create policy "Owner deletes products" on public.products for delete to authenticated
  using (public.is_marketplace_owner());

create policy "Applicants and owner read seller requests" on public.seller_requests for select to authenticated
  using (user_id = auth.uid() or public.is_marketplace_owner());
create policy "Customers submit seller requests" on public.seller_requests for insert to authenticated
  with check (
    user_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'customer')
  );
create policy "Owner reviews seller requests" on public.seller_requests for update to authenticated
  using (public.is_marketplace_owner()) with check (public.is_marketplace_owner());

create policy "Users manage their addresses" on public.addresses for all to authenticated
  using (user_id = auth.uid() or public.is_marketplace_owner())
  with check (user_id = auth.uid() or public.is_marketplace_owner());

create policy "Customers sellers and owner read orders" on public.orders for select to authenticated
  using (customer_id = auth.uid() or public.seller_has_order(id) or public.is_marketplace_owner());
create policy "Owner manages orders" on public.orders for update to authenticated
  using (public.is_marketplace_owner()) with check (public.is_marketplace_owner());
create policy "Order participants read line items" on public.order_items for select to authenticated
  using (seller_id = auth.uid() or public.customer_owns_order(order_id) or public.is_marketplace_owner());
create policy "Owner manages order line items" on public.order_items for all to authenticated
  using (public.is_marketplace_owner()) with check (public.is_marketplace_owner());

create policy "Published and own reviews are readable" on public.reviews for select to anon, authenticated
  using (status = 'published' or user_id = auth.uid() or public.is_marketplace_owner());
create policy "Verified buyers may review products" on public.reviews for insert to authenticated
  with check (user_id = auth.uid() and public.customer_bought_product(product_id));
create policy "Owner moderates reviews" on public.reviews for update to authenticated
  using (public.is_marketplace_owner()) with check (public.is_marketplace_owner());

create policy "Users manage their own cart" on public.cart_items for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Users read their notifications" on public.notifications for select to authenticated
  using (user_id = auth.uid() or public.is_marketplace_owner());
create policy "Users update their notifications" on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "Public marketplace settings" on public.store_settings for select to anon, authenticated
  using (key in ('store_name', 'tagline', 'currency', 'country') or public.is_marketplace_owner());
create policy "Owner manages marketplace settings" on public.store_settings for all to authenticated
  using (public.is_marketplace_owner()) with check (public.is_marketplace_owner());

-- Product images are public to read; only an approved seller may write under their own UUID folder.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
create policy "Product images are publicly readable" on storage.objects for select
  using (bucket_id = 'product-images');
create policy "Sellers upload images to their own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text and public.is_marketplace_seller());
create policy "Sellers update images in their own folder" on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text and public.is_marketplace_seller())
  with check (bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text and public.is_marketplace_seller());
create policy "Sellers delete images in their own folder" on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and (storage.foldername(name))[1] = auth.uid()::text and public.is_marketplace_seller());
