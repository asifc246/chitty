-- =====================================================================
-- Chitty: your chit's details. OPTIONAL: you can instead set everything up
-- from the app (Admin panel -> Chit settings).
-- To use this file: edit the values marked EDIT, then run it in
-- Supabase: SQL Editor -> New query -> Run.
-- =====================================================================

-- 1. The chit. EDIT the name, monthly amount (in rupees) and number of months.
insert into public.chit (id, name, monthly_amount, total_months)
values (1, 'Shanthi Nagar Friends Chit', 5000, 20)          -- EDIT
on conflict (id) do update
  set name = excluded.name,
      monthly_amount = excluded.monthly_amount,
      total_months = excluded.total_months;

-- 2. The months. EDIT the first spin date/time and the first payment due date.
--    Each later month is one month after the first.
insert into public.cycles (month_no, spin_opens_at, pay_by)
select m,
       ((date '2027-01-05' + make_interval(months => m - 1))::date   -- EDIT first spin day
         + time '19:00') at time zone 'Asia/Kolkata',                -- EDIT spin time (IST)
       (date '2027-01-03' + make_interval(months => m - 1))::date    -- EDIT first pay-by day
from generate_series(1, (select total_months from public.chit)) as m
on conflict (month_no) do nothing;

-- 3. Make yourself the admin. First add yourself as a user in
--    Authentication -> Users -> Add user, then EDIT the email below and run:
--
-- insert into public.admins (user_id)
-- select id from auth.users where email = 'you@example.com'
-- on conflict do nothing;
