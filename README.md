# HANZELUX

**Your Market. Your Rules.** A responsive Pakistani marketplace foundation with a premium black, orange and white identity.

## What is implemented

- Responsive marketplace homepage based on the provided HANZELUX branding, category navigation, product search/sort/detail views, cart, and mobile navigation.
- Supabase email/password sign-up and sign-in; buyer profiles are created server-side by a database trigger.
- Live approved-product and category reads, seller application submission, Pakistan delivery-address capture, and transactional cash-on-delivery order placement.
- PostgreSQL schema with related marketplace entities, indexes, role checks, Row Level Security policies, a stock-safe order RPC, and seller-scoped image uploads.
- Installable PWA shell, offline app-shell caching, and a GitHub Pages deployment workflow.
- Owner-only AI Edge Function scaffold for read-only sales, low-stock, order, and seller-application summaries. The endpoint does not execute writes.

**This is the foundation, not yet every requested marketplace screen.** Seller/owner dashboards, product editing/review screens, order tracking/review UI, refunds, and a customer account page remain follow-on modules. Online payments are not integrated; checkout only supports cash on delivery.

## Local setup

1. Create a Supabase project and open its **SQL Editor**.
2. Run [`supabase/schema.sql`](supabase/schema.sql), then [`supabase/seed.sql`](supabase/seed.sql).
3. Edit `config.js` and fill in the project URL and **anon/publishable key**:

   ```js
   window.HANZELUX_CONFIG = {
     supabaseUrl: "https://YOUR_PROJECT_ID.supabase.co",
     supabaseAnonKey: "YOUR_SUPABASE_ANON_KEY"
   };
   ```

   The anon key is intended for browser use; database access is constrained by RLS. **Never put the Supabase service-role key or an AI provider key in `config.js`.**
4. Serve the repository over HTTP(S), for example `python3 -m http.server 8000`, and open `http://localhost:8000`. Service workers do not run from `file://`.
5. In Supabase **Authentication → URL Configuration**, add your local URL and deployed site URL to the allowed redirect URLs. Configure email confirmation/delivery for the authentication behavior you want.

Sign-up creates customer accounts only. After creating your account and confirming your email, bootstrap the marketplace owner once from the Supabase SQL Editor (replace the email):

```sql
update public.profiles
set role = 'owner'
where id = (select id from auth.users where email = 'owner@example.com');
```

Run this using the trusted Supabase dashboard only. There is deliberately no public owner registration flow. Owner role changes thereafter are protected by database authorization.

## Supabase setup and security

- `profiles`, `categories`, `products`, `seller_requests`, `addresses`, `orders`, `order_items`, `reviews`, `cart_items`, `notifications`, and `store_settings` are created by the schema.
- All user data tables enable RLS. Public catalog reads are limited to active categories and approved products. Customers see their own account data/orders; sellers see their own listings and order lines; owner access is checked from the database role.
- `place_order(address_id, items)` validates the signed-in customer, address ownership, approved product status, and current stock inside one database transaction. It snapshots item names/prices and deducts stock atomically.
- New accounts cannot select their own role. Listing edits from sellers return to pending review. Use Supabase Auth email confirmation, rate limits, and production SMTP before launch.
- Product image uploads are limited to JPEG/PNG/WebP and 5 MB in the `product-images` bucket; sellers can write only under their own user-ID folder.
- The schema is a first migration and is intended to be run once on a new Supabase project. Back up existing data and create proper incremental migrations before changing a live schema.

## Owner-only AI function

Deploy `supabase/functions/hanzelux-ai/index.ts` as a Supabase Edge Function with JWT verification enabled (`supabase functions deploy hanzelux-ai`). Set these **server-side function secrets**:

```sh
supabase secrets set OPENAI_API_KEY=... APP_ORIGIN=https://YOUR_GITHUB_PAGES_HOST
```

Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions. Never expose them in browser code. The function verifies the user token, checks the `owner` role, only permits fixed read-only report scopes, and requires an AI provider key. Sensitive marketplace mutations are intentionally not supported by this AI endpoint.

## Publish with GitHub Pages

The public source repository is [hanzalakhan66009-stack/HANZELUX](https://github.com/hanzalakhan66009-stack/HANZELUX). To publish the site:

1. In repository **Settings → Pages**, choose **GitHub Actions** as the build and deployment source.
2. In **Settings → Secrets and variables → Actions → Variables**, add `SUPABASE_URL` and `SUPABASE_ANON_KEY` as repository variables. The anon key is public by design; keep service-role and AI keys only in Supabase secrets.
3. Push to `main` or run **Deploy HANZELUX to GitHub Pages** from the Actions tab. The Pages URL appears in the deployment job.
4. Add that URL to Supabase Auth's allowed site URLs.

Until Supabase variables are configured, the public site shows a setup notice and cannot load live products, authenticate users, or submit orders. GitHub Pages publishes the frontend only; Supabase hosts authentication, data, storage, and the AI Edge Function. Use HTTPS for the deployed PWA.

## PWA and future Android packaging

`manifest.webmanifest`, `assets/icon.svg`, and `sw.js` provide install metadata and an offline app shell. The same responsive web app can later be wrapped for Android with Capacitor; no native Android project or store release is included yet.

## Product image URLs

Store image paths in `products.image_url` using the Supabase Storage public URL for the `product-images` bucket. Uploaded object names should begin with the seller's authenticated UUID, for example `<user-uuid>/<product-uuid>.webp`.
