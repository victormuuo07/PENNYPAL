-- PennyPal — offline field collection
-- Run in the Supabase SQL editor AFTER schema.sql, crm_schema.sql and
-- invoices_schema.sql (needs public.is_owner(), "ACTIVITIES" and
-- public.next_invoice_number()). Safe to re-run.
--
-- What this adds
--   1. GPS columns (latitude, longitude, gps_accuracy_m) + photo_path on
--      HOTELS and MAMA_MBOGAS, so every venue can carry its location.
--   2. FIELD_ENTRIES — the staging table the offline app syncs into. Every
--      entry has an id created ON THE PHONE, so a retried upload can never
--      create a duplicate row.
--   3. A private "field-photos" storage bucket for venue/shelf photos.
--   4. promote_field_entry() — turns a staged entry into the real records
--      (HOTELS / MAMA_MBOGAS + LOCATIONS, PROSPECTS, ACTIVITIES, or SALES +
--      refill/purchase + INVOICES) in ONE transaction.
--   5. PROSPECTS — outlets that don't stock SpiseUp yet (name, GPS, phone,
--      stage). Kept in their own table so they never pollute customer lists,
--      silent-hotel alerts or sales analytics. convert_prospect() moves one
--      into HOTELS / MAMA_MBOGAS when it becomes a customer.
--
-- Re-running this whole file is safe and is how you pick up updates.
--
-- Who gets what
--   New CUSTOMER venues -> wait in the Field Inbox until an owner approves
--                  them (your hotel scoring depends on clean venue records).
--   Prospects,  -> posted automatically when the phone syncs. Prospects go to
--   visits and     PROSPECTS; sales use the same
--   sales          rules as the normal Sales form (invoice number, VAT,
--                  hotel refill / mama purchase link). An owner can also
--                  approve them from the inbox if auto-posting failed.

-- 0. Who counts as staff ---------------------------------------------------
-- Owners and reps are "staff". Shop accounts (shopkeepers using the retail
-- side of PennyPal) are logged in too, but must never touch SpiseUp's own
-- records. Same definition as supabase/staff_security.sql, repeated here so
-- this file works whichever of the two you run first.
create or replace function public.is_staff()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('owner', 'rep'))
$$;
grant execute on function public.is_staff() to authenticated;

-- 1. GPS + photo on the venue tables ---------------------------------------
alter table public."HOTELS"       add column if not exists latitude        numeric;
alter table public."HOTELS"       add column if not exists longitude       numeric;
alter table public."HOTELS"       add column if not exists gps_accuracy_m  numeric;
alter table public."HOTELS"       add column if not exists photo_path      text;
alter table public."MAMA_MBOGAS"  add column if not exists latitude        numeric;
alter table public."MAMA_MBOGAS"  add column if not exists longitude       numeric;
alter table public."MAMA_MBOGAS"  add column if not exists gps_accuracy_m  numeric;
alter table public."MAMA_MBOGAS"  add column if not exists photo_path      text;

-- 2. Staging table ---------------------------------------------------------
create table if not exists public."FIELD_ENTRIES" (
  id                uuid primary key,              -- generated on the phone
  entry_type        text not null check (entry_type in ('venue', 'visit', 'sale')),
  payload           jsonb not null default '{}'::jsonb,
  latitude          numeric,
  longitude         numeric,
  accuracy_m        numeric,
  photo_path        text,
  collected_by      uuid default auth.uid() references auth.users(id) on delete set null,
  collected_by_name text,
  collected_at      timestamptz not null default now(),   -- when it happened in the field
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note       text,
  reviewed_by       uuid references auth.users(id) on delete set null,
  reviewed_at       timestamptz,
  promoted_to       text,                           -- id of the row it became
  created_at        timestamptz not null default now()   -- when it reached the server
);

create index if not exists field_entries_status_idx on public."FIELD_ENTRIES" (status, created_at desc);
create index if not exists field_entries_collector_idx on public."FIELD_ENTRIES" (collected_by);

alter table public."FIELD_ENTRIES" enable row level security;

-- Owners see everything; a rep sees only what they collected themselves.
drop policy if exists "field entries read" on public."FIELD_ENTRIES";
create policy "field entries read" on public."FIELD_ENTRIES" for select
  using (public.is_owner() or collected_by = auth.uid());

-- Any staff member can submit, but only as themselves and only as 'pending'
-- (a rep can't mark their own entry approved; a shop account can't submit).
drop policy if exists "field entries insert own" on public."FIELD_ENTRIES";
create policy "field entries insert own" on public."FIELD_ENTRIES" for insert
  with check (collected_by = auth.uid() and status = 'pending' and public.is_staff());

-- Only owners edit / review / delete.
drop policy if exists "owners update field entries" on public."FIELD_ENTRIES";
create policy "owners update field entries" on public."FIELD_ENTRIES" for update
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists "owners delete field entries" on public."FIELD_ENTRIES";
create policy "owners delete field entries" on public."FIELD_ENTRIES" for delete
  using (public.is_owner());

-- 2b. Prospects ------------------------------------------------------------
create table if not exists public."PROSPECTS" (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  outlet_type        text not null default 'shop'
                       check (outlet_type in ('hotel', 'restaurant', 'mama_mboga', 'shop', 'other')),
  stage              text not null default 'new'
                       check (stage in ('new', 'contacted', 'interested', 'sampled', 'not_interested', 'customer')),
  location           text,
  latitude           numeric,
  longitude          numeric,
  gps_accuracy_m     numeric,
  contact_person     text,
  phone              text,
  decision_maker     text,
  best_visit_day     text,
  competitor         text,          -- what they stock instead of SpiseUp, if anything
  stock_notes        text,
  notes              text,
  photo_path         text,
  collected_by       uuid references auth.users(id) on delete set null,
  collected_by_name  text,
  collected_at       timestamptz not null default now(),
  field_entry_id     uuid unique,   -- the phone entry it came from (makes re-posting harmless)
  duplicate_of       uuid,          -- set when a prospect with the same name already existed
  converted_to_type  text,          -- 'hotel' | 'shop' once it becomes a customer
  converted_to_id    uuid,
  converted_at       timestamptz,
  created_at         timestamptz not null default now()
);

create index if not exists prospects_stage_idx on public."PROSPECTS" (stage);
create index if not exists prospects_collector_idx on public."PROSPECTS" (collected_by);

alter table public."PROSPECTS" enable row level security;

-- Owners manage everything. A rep can see the prospects they collected
-- themselves (rows are only ever created through promote_field_entry).
drop policy if exists "owners manage prospects" on public."PROSPECTS";
create policy "owners manage prospects" on public."PROSPECTS" for all
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists "reps read own prospects" on public."PROSPECTS";
create policy "reps read own prospects" on public."PROSPECTS" for select
  using (collected_by = auth.uid());

-- 3. Photo storage ---------------------------------------------------------
-- Private bucket, JPEG only, 5 MB cap. Each user can only write inside a
-- folder named after their own user id; owners can read everything.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('field-photos', 'field-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "field photos upload own" on storage.objects;
create policy "field photos upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'field-photos' and (storage.foldername(name))[1] = auth.uid()::text and public.is_staff());

drop policy if exists "field photos read" on storage.objects;
create policy "field photos read" on storage.objects for select to authenticated
  using (bucket_id = 'field-photos' and (public.is_owner() or (storage.foldername(name))[1] = auth.uid()::text));

-- 4. Promote a staged entry into the real tables ---------------------------
-- p_force only matters for venues: without it, a venue whose name already
-- exists is refused (so the same shop isn't added twice); the inbox offers
-- "Approve anyway" which passes p_force = true.
create or replace function public.promote_field_entry(p_id uuid, p_force boolean default false)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  e            public."FIELD_ENTRIES"%rowtype;
  p            jsonb;
  v_date       date;
  v_new_id     uuid;
  v_result     text;
  v_name       text;
  v_vtype      text;
  v_notes      text;
  v_location   text;
  v_phone_raw  text;
  v_phone_dig  text;
  v_qty        int;
  v_price      numeric;
  v_sub        numeric;
  v_vat        numeric;
  v_total      numeric;
  v_credit     boolean;
  v_paid       numeric;
  v_sp_id      uuid;
  v_sp_name    text;
  v_hotel_id   uuid;
  v_mama_id    uuid;
  v_hotel_name text;
  v_mama_name  text;
  v_product    text;
  v_status     text;
  v_inv_no     text;
  v_sale_id    uuid;
  v_is_prospect boolean;
  v_dup_id     uuid;
  v_dup_cust   text;
  v_stage      text;
begin
  if not public.is_staff() then
    raise exception 'Only staff can post field entries';
  end if;

  select * into e from public."FIELD_ENTRIES" where id = p_id for update;
  if not found then
    raise exception 'Field entry not found';
  end if;

  -- Already posted: succeed quietly so a retried sync is harmless.
  if e.status = 'approved' then
    return e.promoted_to;
  end if;
  if e.status = 'rejected' then
    raise exception 'This entry was rejected';
  end if;

  p := e.payload;
  v_is_prospect := e.entry_type = 'venue' and coalesce(p ->> 'relationship', 'customer') = 'prospect';

  if not (public.is_owner()
          or (e.collected_by = auth.uid() and (e.entry_type in ('visit', 'sale') or v_is_prospect))) then
    raise exception 'Only an owner can approve this entry';
  end if;

  v_date := coalesce(nullif(p ->> 'date', '')::date, (e.collected_at at time zone 'Africa/Nairobi')::date);

  -- ---------------------------------------------------------------- venue
  if e.entry_type = 'venue' then
    v_name  := btrim(coalesce(p ->> 'name', ''));
    v_vtype := coalesce(p ->> 'venue_type', 'hotel');
    if v_name = '' then
      raise exception 'Venue name is missing';
    end if;

    v_notes := concat_ws(' | ',
      case when btrim(coalesce(p ->> 'stock_notes', '')) <> '' then 'Stock: ' || btrim(p ->> 'stock_notes') end,
      nullif(btrim(coalesce(p ->> 'notes', '')), ''),
      'Collected in the field by ' || coalesce(e.collected_by_name, 'the team')
    );
    v_location := nullif(btrim(coalesce(p ->> 'location', '')), '');

    if v_is_prospect then
      v_stage := coalesce(nullif(p ->> 'stage', ''), 'new');
      if v_stage not in ('new', 'contacted', 'interested', 'sampled', 'not_interested') then
        v_stage := 'new';
      end if;
      if v_vtype not in ('hotel', 'restaurant', 'mama_mboga', 'shop', 'other') then
        v_vtype := 'shop';
      end if;

      -- Never blocks a sync: a repeat name is saved but flagged for you to look at.
      select id into v_dup_id from public."PROSPECTS"
        where lower(btrim(name)) = lower(v_name) order by created_at limit 1;
      select hotel_name into v_dup_cust from public."HOTELS" where lower(btrim(hotel_name)) = lower(v_name) limit 1;
      if v_dup_cust is null then
        select shop_name into v_dup_cust from public."MAMA_MBOGAS" where lower(btrim(shop_name)) = lower(v_name) limit 1;
      end if;

      insert into public."PROSPECTS"
        (name, outlet_type, stage, location, latitude, longitude, gps_accuracy_m, contact_person, phone,
         decision_maker, best_visit_day, competitor, stock_notes, notes, photo_path,
         collected_by, collected_by_name, collected_at, field_entry_id, duplicate_of)
      values
        (v_name, v_vtype, v_stage, v_location, e.latitude, e.longitude, e.accuracy_m,
         nullif(btrim(coalesce(p ->> 'contact_person', '')), ''),
         nullif(btrim(coalesce(p ->> 'phone', '')), ''),
         nullif(btrim(coalesce(p ->> 'decision_maker', '')), ''),
         nullif(btrim(coalesce(p ->> 'best_visit_day', '')), ''),
         nullif(btrim(coalesce(p ->> 'competitor', '')), ''),
         nullif(btrim(coalesce(p ->> 'stock_notes', '')), ''),
         concat_ws(' | ',
           nullif(btrim(coalesce(p ->> 'notes', '')), ''),
           case when v_dup_cust is not null then 'Possible existing customer: ' || v_dup_cust end),
         e.photo_path, e.collected_by, e.collected_by_name, e.collected_at, e.id, v_dup_id)
      on conflict (field_entry_id) do nothing
      returning id into v_new_id;

      if v_new_id is null then
        select id into v_new_id from public."PROSPECTS" where field_entry_id = e.id;
      end if;

    elsif v_vtype in ('hotel', 'restaurant') then
      if not p_force and exists (select 1 from public."HOTELS" where lower(btrim(hotel_name)) = lower(v_name)) then
        raise exception 'DUPLICATE: a hotel/restaurant named "%" already exists', v_name;
      end if;
      insert into public."HOTELS"
        (hotel_name, location, contact_phone, contact_person, joined_date, status, notes,
         latitude, longitude, gps_accuracy_m, photo_path)
      values
        (v_name, v_location, nullif(btrim(coalesce(p ->> 'phone', '')), ''),
         nullif(btrim(coalesce(p ->> 'contact_person', '')), ''), v_date, 'Active', v_notes,
         e.latitude, e.longitude, e.accuracy_m, e.photo_path)
      returning id into v_new_id;
    else
      if not p_force and exists (select 1 from public."MAMA_MBOGAS" where lower(btrim(shop_name)) = lower(v_name)) then
        raise exception 'DUPLICATE: a shop named "%" already exists', v_name;
      end if;
      insert into public."MAMA_MBOGAS"
        (shop_name, location, contact_phone, joined_date, status, notes,
         latitude, longitude, gps_accuracy_m, photo_path)
      values
        (v_name, v_location, nullif(btrim(coalesce(p ->> 'phone', '')), ''), v_date, 'Active', v_notes,
         e.latitude, e.longitude, e.accuracy_m, e.photo_path)
      returning id into v_new_id;
    end if;

    -- Also keep a row in LOCATIONS (the table meant for map coordinates).
    -- Customers only: prospects keep their coordinates in PROSPECTS.
    if not v_is_prospect and e.latitude is not null and e.longitude is not null then
      insert into public."LOCATIONS" (id, location_name, latitude, longitude, area, customer_type, address, notes)
      values (
        gen_random_uuid(), v_name, e.latitude, e.longitude, v_location,
        case when v_vtype in ('hotel', 'restaurant') then 'Hotel/Restaurant' else 'Shop/Mama Mboga (B2B)' end,
        v_location,
        'Accuracy ±' || coalesce(round(e.accuracy_m)::text, '?') || ' m. Captured in the field.'
      );
    end if;

    v_result := v_new_id::text;

  -- ---------------------------------------------------------------- visit
  elsif e.entry_type = 'visit' then
    insert into public."ACTIVITIES"
      (entity_type, entity_id, entity_label, activity_type, notes, follow_up_date,
       logged_by, logged_by_name, created_at)
    values
      (coalesce(p ->> 'entity_type', 'hotel'), p ->> 'entity_id', coalesce(p ->> 'entity_label', 'Unknown'),
       coalesce(p ->> 'activity_type', 'visit'), nullif(btrim(coalesce(p ->> 'notes', '')), ''),
       nullif(p ->> 'follow_up_date', '')::date, e.collected_by, e.collected_by_name, e.collected_at)
    returning id into v_new_id;
    v_result := v_new_id::text;

  -- ----------------------------------------------------------------- sale
  elsif e.entry_type = 'sale' then
    v_qty     := greatest(coalesce(nullif(p ->> 'quantity', '')::int, 1), 1);
    v_price   := coalesce(nullif(p ->> 'unit_price', '')::numeric, 0);
    v_product := p ->> 'product';
    if v_product is null or v_price <= 0 then
      raise exception 'Sale is missing a product or price';
    end if;
    v_sub     := v_qty * v_price;
    v_vat     := round(v_sub * 0.16);
    v_total   := v_sub + v_vat;
    v_credit  := (p ->> 'payment_status') = 'Credit';
    v_paid    := case when v_credit
                      then least(greatest(coalesce(nullif(p ->> 'amount_paid', '')::numeric, 0), 0), v_total)
                      else v_total end;
    v_status  := case when v_credit then 'Credit' else 'Paid' end;

    select sales_person_id into v_sp_id from public.profiles where id = e.collected_by;
    select coalesce(full_name, e.collected_by_name) into v_sp_name from public."SALES_PEOPLE" where id = v_sp_id;
    v_sp_name := coalesce(v_sp_name, e.collected_by_name);

    -- Tracked hotel / mama: look the name up here rather than trusting the phone.
    if nullif(p ->> 'hotel_id', '') is not null then
      select id, hotel_name into v_hotel_id, v_hotel_name from public."HOTELS" where id = (p ->> 'hotel_id')::uuid;
    end if;
    if nullif(p ->> 'mama_id', '') is not null then
      select id, shop_name into v_mama_id, v_mama_name from public."MAMA_MBOGAS" where id = (p ->> 'mama_id')::uuid;
    end if;

    v_phone_raw := coalesce(p ->> 'phone', '');
    v_phone_dig := nullif(left(regexp_replace(v_phone_raw, '\D', '', 'g'), 15), '');

    insert into public."SALES"
      ("Date", "Name", "Phone", "Location", "Product", "Product_Type", "Customer_Type", "Quantity",
       "Price_per_Unit", "Total", "Payment_Status", amount_paid, due_date, sales_person_id,
       "Tracking_Hotel", "Tracking_Mama")
    values
      (v_date, coalesce(nullif(btrim(p ->> 'customer_name'), ''), 'Walk-in'),
       case when v_phone_dig is null then null else v_phone_dig::bigint end,
       nullif(btrim(coalesce(p ->> 'location', '')), ''), v_product, v_product,
       coalesce(p ->> 'customer_type', 'Consumer (B2C)'), v_qty, v_price, v_total, v_status, v_paid,
       case when v_credit then nullif(p ->> 'due_date', '')::date else null end, v_sp_id,
       v_hotel_name, v_mama_name)
    returning id into v_sale_id;

    -- One entry feeds Distribution too (same as the normal Sales form).
    if v_hotel_id is not null then
      insert into public."HOTEL_REFILLS" (hotel_id, refill_date, product_type, quantity, amount_paid, payment_status, notes)
      values (v_hotel_id, v_date, v_product, v_qty, v_total, v_status,
              'Auto-logged from field sale (sold by ' || coalesce(v_sp_name, 'owner') || ')');
    end if;
    if v_mama_id is not null then
      insert into public."MAMA_MBOGAS_PURCHASES" (mama_id, purchase_date, product_type, quantity, unit_price, total_amount, payment_status)
      values (v_mama_id, v_date, v_product, v_qty, v_price, v_total, v_status);
    end if;

    v_inv_no := public.next_invoice_number();
    insert into public."INVOICES"
      (invoice_number, sale_id, customer_name, customer_phone, invoice_date, due_date, subtotal, vat, total,
       status, payment_date, notes, items)
    values
      (v_inv_no, v_sale_id, coalesce(nullif(btrim(p ->> 'customer_name'), ''), 'Walk-in'), v_phone_raw, v_date,
       case when v_credit then nullif(p ->> 'due_date', '')::date else v_date end,
       v_sub, v_vat, v_total,
       case when v_credit then 'Unpaid' else 'Paid' end,
       case when v_credit then null else v_date end,
       case when v_sp_name is not null then 'Sold by ' || v_sp_name || ' (field sale)' else 'Field sale' end,
       jsonb_build_array(jsonb_build_object(
         'product', v_product, 'quantity', v_qty, 'unit_price', v_price, 'line_total', v_sub, 'sale_id', v_sale_id)));

    v_result := v_sale_id::text;
  end if;

  update public."FIELD_ENTRIES"
     set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), promoted_to = v_result
   where id = p_id;

  return v_result;
end;
$$;

grant execute on function public.promote_field_entry(uuid, boolean) to authenticated;

-- 5. Turn a prospect into a customer ---------------------------------------
-- Owner only. Copies everything useful (GPS, photo, contact, notes) into
-- HOTELS or MAMA_MBOGAS, records where it went, and marks the prospect as a
-- customer so it drops off the "to win" list. p_force skips the same-name check.
create or replace function public.convert_prospect(p_id uuid, p_force boolean default false)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  r        public."PROSPECTS"%rowtype;
  v_id     uuid;
  v_kind   text;
  v_notes  text;
begin
  if not public.is_owner() then
    raise exception 'Only an owner can convert a prospect';
  end if;

  select * into r from public."PROSPECTS" where id = p_id for update;
  if not found then
    raise exception 'Prospect not found';
  end if;
  if r.converted_to_id is not null then
    return r.converted_to_id::text;   -- already done; harmless to call again
  end if;

  v_notes := concat_ws(' | ',
    case when r.stock_notes is not null then 'Stock: ' || r.stock_notes end,
    r.notes,
    case when r.competitor is not null then 'Previously stocked: ' || r.competitor end,
    'Converted from prospect (found by ' || coalesce(r.collected_by_name, 'the team') || ')');

  if r.outlet_type in ('hotel', 'restaurant') then
    v_kind := 'hotel';
    if not p_force and exists (select 1 from public."HOTELS" where lower(btrim(hotel_name)) = lower(btrim(r.name))) then
      raise exception 'DUPLICATE: a hotel/restaurant named "%" already exists', r.name;
    end if;
    insert into public."HOTELS"
      (hotel_name, location, contact_phone, contact_person, joined_date, status, notes,
       latitude, longitude, gps_accuracy_m, photo_path)
    values
      (r.name, r.location, r.phone, r.contact_person, (now() at time zone 'Africa/Nairobi')::date, 'Active', v_notes,
       r.latitude, r.longitude, r.gps_accuracy_m, r.photo_path)
    returning id into v_id;
  else
    v_kind := 'shop';
    if not p_force and exists (select 1 from public."MAMA_MBOGAS" where lower(btrim(shop_name)) = lower(btrim(r.name))) then
      raise exception 'DUPLICATE: a shop named "%" already exists', r.name;
    end if;
    insert into public."MAMA_MBOGAS"
      (shop_name, location, contact_phone, joined_date, status, notes,
       latitude, longitude, gps_accuracy_m, photo_path)
    values
      (r.name, r.location, r.phone, (now() at time zone 'Africa/Nairobi')::date, 'Active', v_notes,
       r.latitude, r.longitude, r.gps_accuracy_m, r.photo_path)
    returning id into v_id;
  end if;

  if r.latitude is not null and r.longitude is not null then
    insert into public."LOCATIONS" (id, location_name, latitude, longitude, area, customer_type, address, notes)
    values (gen_random_uuid(), r.name, r.latitude, r.longitude, r.location,
            case when v_kind = 'hotel' then 'Hotel/Restaurant' else 'Shop/Mama Mboga (B2B)' end,
            r.location, 'Accuracy ±' || coalesce(round(r.gps_accuracy_m)::text, '?') || ' m. Converted from prospect.');
  end if;

  update public."PROSPECTS"
     set stage = 'customer', converted_to_type = v_kind, converted_to_id = v_id, converted_at = now()
   where id = p_id;

  return v_id::text;
end;
$$;

grant execute on function public.convert_prospect(uuid, boolean) to authenticated;
