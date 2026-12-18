insert into public.categories (name, slug, sort_order) values
  ('Electronics', 'electronics', 1),
  ('Mobile Phones', 'mobile-phones', 2),
  ('Fashion', 'fashion', 3),
  ('Shoes', 'shoes', 4),
  ('Watches', 'watches', 5),
  ('Home & Living', 'home-living', 6),
  ('Beauty', 'beauty', 7),
  ('Accessories', 'accessories', 8),
  ('Sports', 'sports', 9),
  ('Computers', 'computers', 10)
on conflict (slug) do update set name = excluded.name, sort_order = excluded.sort_order, active = true;
