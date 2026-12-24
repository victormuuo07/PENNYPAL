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
--      (HOTELS / MAMA_MBOGAS + LOCATIONS, ACTIVITIES, or SALES + refill/
--      purchase + INVOICES) in ONE transaction.
--
-- Who gets what
--   New venues  -> wait in the Field Inbox until an owner approves them
--                  (field data is messy; your hotel scoring depends on clean
--                  venue records).
--   Visits and  -> posted automatically when the phone syncs, using the same
--   sales          rules as the normal Sales form (invoice number, VAT,
--                  hotel refill / mama purchase link). An owner can also
--                  approve them from the inbox if auto-posting failed.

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

-- Anyone logged in can submit, but only as themselves and only as 'pending'
-- (a rep can't mark their own entry approved).
drop policy if exists "field entries insert own" on public."FIELD_ENTRIES";
create policy "field entries insert own" on public."FIELD_ENTRIES" for insert
  with check (collected_by = auth.uid() and status = 'pending');

-- Only owners edit / review / delete.
drop policy if exists "owners update field entries" on public."FIELD_ENTRIES";
create policy "owners update field entries" on public."FIELD_ENTRIES" for update
  using (public.is_owner()) with check (public.is_owner());
drop policy if exists "owners delete field entries" on public."FIELD_ENTRIES";
create policy "owners delete field entries" on public."FIELD_ENTRIES" for delete
  using (public.is_owner());

-- 3. Photo storage ---------------------------------------------------------
-- Private bucket, JPEG only, 5 MB cap. Each user can only write inside a
-- folder named after their own user id; owners can read everything.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('field-photos', 'field-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists "field photos upload own" on storage.objects;
create policy "field photos upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'field-photos' and (storage.foldername(name))[1] = auth.uid()::text);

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
begin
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

  if not (public.is_owner() or (e.collected_by = auth.uid() and e.entry_type in ('visit', 'sale'))) then
    raise exception 'Only an owner can approve this entry';
  end if;

  p := e.payload;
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

    if v_vtype in ('hotel', 'restaurant') then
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
    if e.latitude is not null and e.longitude is not null then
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
