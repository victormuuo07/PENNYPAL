-- PennyPal: staff-only access -------------------------------------------------
-- Run this in the Supabase SQL editor BEFORE creating any shop (retail)
-- accounts. Safe to re-run.
--
-- Why: until now every logged-in person was SpiseUp staff, so many tables were
-- protected only by "any logged-in user may read/write" (policies like
-- auth.role() = 'authenticated'). Shop accounts are logged in too, so those
-- policies would let a shopkeeper read SpiseUp's hotels, customers' phone
-- numbers and invoices straight from the API, whatever the screens hide.
--
-- What this does:
--   1. Allows profiles.role = 'shop' (alongside 'owner' and 'rep').
--   2. Adds public.is_staff()  = owner or rep.
--   3. Finds every policy in the public schema that is open to any logged-in
--      user (auth.role() = 'authenticated', auth.uid() is not null, or true)
--      and narrows it with "AND is_staff()". It works on what is really in
--      your database, including policies created by hand.
--   4. Makes next_invoice_number() staff-only.
--   5. Ends with a review list (see the last query) of anything else that
--      could still be open to a shop account. An empty "needs review" part
--      means nothing is.
--
-- Owners and reps lose nothing: they pass is_staff(), so every screen keeps
-- working exactly as before.

-- 1. Allow the 'shop' role --------------------------------------------------
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.profiles drop constraint %I', c.conname);
  end loop;
  alter table public.profiles add constraint profiles_role_check check (role in ('owner', 'rep', 'shop'));
end $$;

-- 2. Staff = owner or rep ---------------------------------------------------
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

-- 3. Narrow every "any logged-in user" policy to staff ----------------------
do $$
declare
  r record;
  new_q text;
  new_c text;
  open_pat constant text := $p$(^\(?true\)?$)|(auth\.role\(\)\s*=\s*'authenticated')|(auth\.uid\(\)\s+is\s+not\s+null)$p$;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check, roles
    from pg_policies
    where schemaname = 'public'
      and tablename <> 'profiles'
      and roles && array['public', 'authenticated', 'anon']::name[]
  loop
    new_q := null;
    new_c := null;
    if r.qual is not null and r.qual !~* 'is_staff|is_owner' and r.qual ~* open_pat then
      new_q := format('(%s) and public.is_staff()', r.qual);
    end if;
    if r.with_check is not null and r.with_check !~* 'is_staff|is_owner' and r.with_check ~* open_pat then
      new_c := format('(%s) and public.is_staff()', r.with_check);
    end if;
    if new_q is not null or new_c is not null then
      execute format(
        'alter policy %I on %I.%I %s %s',
        r.policyname, r.schemaname, r.tablename,
        case when new_q is not null then 'using (' || new_q || ')' else '' end,
        case when new_c is not null then 'with check (' || new_c || ')' else '' end
      );
    end if;
  end loop;
end $$;

-- 4. Invoice numbers: staff only (shop accounts must not burn numbers) ------
create or replace function public.next_invoice_number()
returns text
language plpgsql
as $$
begin
  if not public.is_staff() then
    raise exception 'Only staff can create invoice numbers';
  end if;
  return 'INV-' || to_char(now() at time zone 'Africa/Nairobi', 'YYYYMM') || '-' || lpad(nextval('public.invoice_number_seq')::text, 5, '0');
end;
$$;
grant execute on function public.next_invoice_number() to authenticated;

-- 5. Review list -------------------------------------------------------------
-- Read this result. "needs review" rows are things this script does NOT change
-- because it can't tell whether they are meant to be open. Send them to me.
select 'done' as status, 'policy narrowed to staff' as kind, tablename || ' / ' || policyname as item, '' as detail
from pg_policies
where schemaname = 'public' and tablename <> 'profiles' and (coalesce(qual, '') ~* 'is_staff' or coalesce(with_check, '') ~* 'is_staff')
union all
select 'needs review', 'table without row-level security', c.relname, 'anyone logged in (and the public API key) can read and write it'
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
union all
select 'needs review', 'policy open to logged-in users', tablename || ' / ' || policyname, 'uses: ' || left(coalesce(qual, with_check, ''), 120)
from pg_policies
where (schemaname = 'public' or (schemaname = 'storage' and tablename = 'objects'))
  and tablename <> 'profiles'
  and roles && array['public', 'authenticated', 'anon']::name[]
  and coalesce(qual, '') !~* 'is_staff|is_owner|auth\.uid\(\)'
  and coalesce(with_check, '') !~* 'is_staff|is_owner|auth\.uid\(\)'
union all
select 'needs review', 'database function that bypasses row-level security', p.proname, 'security definer with no staff/owner check'
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef and p.prosrc !~* 'is_staff|is_owner|auth\.uid|current_sales_person_id'
  and p.proname not in ('is_owner', 'is_staff', 'current_sales_person_id')
union all
select 'needs review', 'login with no profile (will be locked out of staff screens)', coalesce(to_jsonb(u) ->> 'email', u.id::text), 'add a row in profiles for this user, or delete the account if it is unused'
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
order by 1 desc, 2, 3;
