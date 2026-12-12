-- =====================================================================
-- Chitty: database setup for Supabase
-- Run this whole file once in Supabase: SQL Editor -> New query -> Run.
-- Then run seed.sql (after editing it with your own chit details).
-- =====================================================================

-- ---------- Tables ----------------------------------------------------

-- One row: the chit itself.
create table if not exists public.chit (
  id             integer primary key default 1 check (id = 1),
  name           text    not null,
  monthly_amount integer not null check (monthly_amount > 0),
  total_months   integer not null check (total_months > 0)
);

-- One row per person who can sign in. Created automatically when you add
-- a user in Supabase (Authentication -> Users -> Add user).
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null,
  phone      text,
  active     boolean not null default true,   -- false = removed from the chit
  created_at timestamptz not null default now()
);

-- Who is an admin. Nobody can read this table directly, so members
-- never see who the admin is. The app asks is_admin() for the signed-in user.
create table if not exists public.admins (
  user_id uuid primary key references public.profiles (id) on delete cascade
);

-- One row per month of the chit.
create table if not exists public.cycles (
  month_no      integer primary key,
  spin_opens_at timestamptz not null,           -- members can spin from this time
  pay_by        date not null,                  -- contribution due date
  status        text not null default 'open' check (status in ('open', 'done')),
  winner_id     uuid references public.profiles (id),
  spun_by       uuid references public.profiles (id),
  spun_at       timestamptz
);

-- Admin-only details for each month: the winner the admin set (if any)
-- and how the winner was chosen. Only admins can read this table.
create table if not exists public.cycle_admin (
  month_no         integer primary key references public.cycles (month_no) on delete cascade,
  preset_winner_id uuid references public.profiles (id),
  method           text check (method in ('member_spin', 'admin_random', 'admin_set')),
  updated_at       timestamptz not null default now()
);

-- Monthly contributions. Members add their own; the admin confirms or rejects.
create table if not exists public.payments (
  id          bigint generated always as identity primary key,
  month_no    integer not null references public.cycles (month_no) on delete cascade,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  amount      integer not null check (amount > 0),
  pay_method  text not null check (pay_method in ('upi', 'cash', 'bank')),
  reference   text,
  proof_path  text,
  status      text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  reviewed_by uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);
create index if not exists payments_month_idx on public.payments (month_no);

-- ---------- Helper functions -------------------------------------------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid());
$$;

create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and active);
$$;

-- Members still on the wheel for a month (everyone active who has not won
-- in an earlier month). Ordered the same way for everyone, so every screen
-- draws the same wheel.
create or replace function public.eligible_members(p_month integer)
returns table (id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name
  from profiles p
  where public.is_member()
    and p.active
    and not exists (
      select 1 from cycles c where c.winner_id = p.id and c.month_no < p_month
    )
  order by p.full_name, p.id;
$$;

-- Used by the keep-alive job so the free Supabase project is not paused.
create or replace function public.ping()
returns integer language sql stable as $$ select 1; $$;

-- Create a profile automatically for every new user.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''),
             split_part(coalesce(new.email, new.phone, 'member'), '@', 1)),
    new.phone
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- The spin ---------------------------------------------------
-- Any member (or the admin) calls this. The database locks the month so only
-- one spin can ever happen, then picks the winner:
--   * if the admin set a winner, that person wins (method 'admin_set')
--   * otherwise a random eligible member wins
create or replace function public.spin_wheel(p_month integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c        cycles%rowtype;
  v_preset uuid;
  v_winner uuid;
  v_method text;
begin
  if not is_member() then
    raise exception 'You are not a member of this chit';
  end if;

  select * into c from cycles where month_no = p_month for update;
  if not found then
    raise exception 'That month does not exist';
  end if;
  if c.status <> 'open' then
    raise exception 'Someone has already spun this month';
  end if;
  if exists (select 1 from cycles where month_no < p_month and status = 'open') then
    raise exception 'An earlier month has not been spun yet';
  end if;
  if now() < c.spin_opens_at and not is_admin() then
    raise exception 'The spin has not opened yet';
  end if;

  select preset_winner_id into v_preset from cycle_admin where month_no = p_month;

  if v_preset is not null
     and exists (select 1 from eligible_members(p_month) e where e.id = v_preset) then
    v_winner := v_preset;
    v_method := 'admin_set';
  else
    select e.id into v_winner from eligible_members(p_month) e order by random() limit 1;
    v_method := case when is_admin() then 'admin_random' else 'member_spin' end;
  end if;

  if v_winner is null then
    raise exception 'There is nobody left on the wheel';
  end if;

  update cycles
     set status = 'done', winner_id = v_winner, spun_by = auth.uid(), spun_at = now()
   where month_no = p_month;

  insert into cycle_admin (month_no, preset_winner_id, method)
  values (p_month, v_preset, v_method)
  on conflict (month_no) do update
    set method = excluded.method, updated_at = now();

  return v_winner;
end;
$$;

-- ---------- Admin actions ----------------------------------------------

create or replace function public.admin_set_winner(p_month integer, p_member uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if (select status from cycles where month_no = p_month) is distinct from 'open' then
    raise exception 'This month is not open';
  end if;
  if not exists (select 1 from eligible_members(p_month) e where e.id = p_member) then
    raise exception 'That member is not on the wheel this month';
  end if;
  insert into cycle_admin (month_no, preset_winner_id)
  values (p_month, p_member)
  on conflict (month_no) do update
    set preset_winner_id = excluded.preset_winner_id, updated_at = now();
end;
$$;

create or replace function public.admin_clear_winner(p_month integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  update cycle_admin set preset_winner_id = null, updated_at = now()
   where month_no = p_month and method is null;
end;
$$;

-- Undo a spin (only the latest finished month can be reopened).
create or replace function public.admin_reopen(p_month integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if exists (select 1 from cycles where month_no > p_month and status = 'done') then
    raise exception 'Only the latest finished month can be reopened';
  end if;
  update cycles
     set status = 'open', winner_id = null, spun_by = null, spun_at = null
   where month_no = p_month;
  delete from cycle_admin where month_no = p_month;
end;
$$;

create or replace function public.admin_review_payment(p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if p_status not in ('confirmed', 'rejected') then raise exception 'Bad status'; end if;
  update payments set status = p_status, reviewed_by = auth.uid() where id = p_id;
end;
$$;

-- Only signed-in users may call the functions (each one checks roles itself).
revoke execute on function public.is_admin(), public.is_member(),
  public.eligible_members(integer), public.spin_wheel(integer),
  public.admin_set_winner(integer, uuid), public.admin_clear_winner(integer),
  public.admin_reopen(integer), public.admin_review_payment(bigint, text)
  from public, anon;
grant execute on function public.is_admin(), public.is_member(),
  public.eligible_members(integer), public.spin_wheel(integer),
  public.admin_set_winner(integer, uuid), public.admin_clear_winner(integer),
  public.admin_reopen(integer), public.admin_review_payment(bigint, text)
  to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.ping() to anon, authenticated;

-- ---------- Table access -------------------------------------------------
-- Newer Supabase projects don't grant table access automatically.
-- These grants let signed-in users reach the tables; the Row Level Security
-- rules below still decide exactly which rows each person can see or change.
-- (No grant on `admins`, so nobody can find out who the admin is.)
grant usage on schema public to anon, authenticated;
grant select on public.chit, public.profiles, public.cycles,
                public.cycle_admin, public.payments to authenticated;
grant insert, update, delete on public.chit, public.cycles to authenticated;
grant update on public.profiles to authenticated;
grant insert on public.payments to authenticated;
grant usage, select on sequence public.payments_id_seq to authenticated;

-- ---------- Row Level Security -------------------------------------------

alter table public.chit        enable row level security;
alter table public.profiles    enable row level security;
alter table public.admins      enable row level security;
alter table public.cycles      enable row level security;
alter table public.cycle_admin enable row level security;
alter table public.payments    enable row level security;

drop policy if exists "members read chit" on public.chit;
create policy "members read chit" on public.chit
  for select to authenticated using (public.is_member() or public.is_admin());
drop policy if exists "admin edits chit" on public.chit;
create policy "admin edits chit" on public.chit
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "members read profiles" on public.profiles;
create policy "members read profiles" on public.profiles
  for select to authenticated using (public.is_member() or public.is_admin());
drop policy if exists "admin edits profiles" on public.profiles;
create policy "admin edits profiles" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- admins: no policies on purpose (nobody can read it through the API).

drop policy if exists "members read cycles" on public.cycles;
create policy "members read cycles" on public.cycles
  for select to authenticated using (public.is_member() or public.is_admin());
drop policy if exists "admin edits cycles" on public.cycles;
create policy "admin edits cycles" on public.cycles
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin only" on public.cycle_admin;
create policy "admin only" on public.cycle_admin
  for select to authenticated using (public.is_admin());

drop policy if exists "members read payments" on public.payments;
create policy "members read payments" on public.payments
  for select to authenticated using (public.is_member() or public.is_admin());
drop policy if exists "members add own payment" on public.payments;
create policy "members add own payment" on public.payments
  for insert to authenticated
  with check (public.is_member() and member_id = auth.uid()
              and status = 'pending' and reviewed_by is null);

-- ---------- Payment screenshots (Storage) -------------------------------

insert into storage.buckets (id, name, public)
values ('proofs', 'proofs', false)
on conflict (id) do nothing;

drop policy if exists "upload own proof" on storage.objects;
create policy "upload own proof" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'proofs' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "read own proof or admin" on storage.objects;
create policy "read own proof or admin" on storage.objects
  for select to authenticated
  using (bucket_id = 'proofs'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---------- Live updates ----------------------------------------------------
-- So every open screen sees the spin and payment changes immediately.
do $$
begin
  begin
    alter publication supabase_realtime add table public.cycles;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.payments;
  exception when duplicate_object then null;
  end;
end $$;


-- =====================================================================
-- Admin tools (same as admin-tools.sql). These replace eligible_members and
-- spin_wheel above with versions that also work for an admin who is not
-- taking part in the chit.
-- =====================================================================
-- ---------- Let the admin stay out of the chit ---------------------------
-- An admin whose profile is not "active" can still manage everything,
-- but isn't on the wheel and doesn't pay.

create or replace function public.eligible_members(p_month integer)
returns table (id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name
  from profiles p
  where (public.is_member() or public.is_admin())
    and p.active
    and not exists (
      select 1 from cycles c where c.winner_id = p.id and c.month_no < p_month
    )
  order by p.full_name, p.id;
$$;

create or replace function public.spin_wheel(p_month integer)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c        cycles%rowtype;
  v_preset uuid;
  v_winner uuid;
  v_method text;
begin
  if not (is_member() or is_admin()) then
    raise exception 'You are not a member of this chit';
  end if;

  select * into c from cycles where month_no = p_month for update;
  if not found then
    raise exception 'That month does not exist';
  end if;
  if c.status <> 'open' then
    raise exception 'Someone has already spun this month';
  end if;
  if exists (select 1 from cycles where month_no < p_month and status = 'open') then
    raise exception 'An earlier month has not been spun yet';
  end if;
  if now() < c.spin_opens_at and not is_admin() then
    raise exception 'The spin has not opened yet';
  end if;

  select preset_winner_id into v_preset from cycle_admin where month_no = p_month;

  if v_preset is not null
     and exists (select 1 from eligible_members(p_month) e where e.id = v_preset) then
    v_winner := v_preset;
    v_method := 'admin_set';
  else
    select e.id into v_winner from eligible_members(p_month) e order by random() limit 1;
    v_method := case when is_admin() then 'admin_random' else 'member_spin' end;
  end if;

  if v_winner is null then
    raise exception 'There is nobody left on the wheel';
  end if;

  update cycles
     set status = 'done', winner_id = v_winner, spun_by = auth.uid(), spun_at = now()
   where month_no = p_month;

  insert into cycle_admin (month_no, preset_winner_id, method)
  values (p_month, v_preset, v_method)
  on conflict (month_no) do update
    set method = excluded.method, updated_at = now();

  return v_winner;
end;
$$;

-- ---------- Members ------------------------------------------------------

-- Everyone, with their sign-in email (admin only).
create or replace function public.admin_list_members()
returns table (id uuid, full_name text, email text, phone text, active boolean,
               is_admin boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  return query
    select p.id, p.full_name, u.email::text, p.phone, p.active,
           exists (select 1 from admins a where a.user_id = p.id), p.created_at
    from profiles p
    join auth.users u on u.id = p.id
    order by p.active desc, p.full_name;
end;
$$;

-- Add a member who can sign in straight away with this email and password.
create or replace function public.admin_create_member(
  p_email text, p_password text, p_full_name text, p_phone text default null)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_id    uuid := gen_random_uuid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name  text := trim(coalesce(p_full_name, ''));
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if v_name = '' then raise exception 'Enter a name'; end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'That email doesn''t look right';
  end if;
  if length(coalesce(p_password, '')) < 6 then
    raise exception 'The password must be at least 6 characters';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Someone with that email is already added';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    v_email, crypt(p_password, gen_salt('bf')),
    now(), '{"provider":"email","providers":["email"]}',
    jsonb_build_object('full_name', v_name),
    now(), now(), '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider_id, provider, identity_data,
    last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), v_id, v_id::text, 'email',
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
    now(), now(), now()
  );

  insert into profiles (id, full_name, phone, active)
  values (v_id, v_name, nullif(trim(coalesce(p_phone, '')), ''), true)
  on conflict (id) do update
    set full_name = excluded.full_name, phone = excluded.phone, active = true;

  return v_id;
end;
$$;

-- Edit name / phone, or remove (active = false) / restore a member.
create or replace function public.admin_update_member(
  p_id uuid, p_full_name text, p_phone text, p_active boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if trim(coalesce(p_full_name, '')) = '' then raise exception 'Enter a name'; end if;
  update profiles
     set full_name = trim(p_full_name),
         phone = nullif(trim(coalesce(p_phone, '')), ''),
         active = coalesce(p_active, active)
   where id = p_id;
  if not found then raise exception 'Member not found'; end if;
end;
$$;

-- Set a new password for a member (e.g. they forgot it).
create or replace function public.admin_set_password(p_id uuid, p_password text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if length(coalesce(p_password, '')) < 6 then
    raise exception 'The password must be at least 6 characters';
  end if;
  update auth.users
     set encrypted_password = crypt(p_password, gen_salt('bf')),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         updated_at = now()
   where id = p_id;
  if not found then raise exception 'Member not found'; end if;
end;
$$;

-- ---------- Chit settings and schedule ----------------------------------

-- Save the chit details and (re)build the schedule for months not yet spun.
create or replace function public.admin_save_chit(
  p_name text, p_monthly_amount integer, p_total_months integer,
  p_first_spin timestamptz, p_first_pay_by date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_last_done integer;
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if trim(coalesce(p_name, '')) = '' then raise exception 'Enter the chit name'; end if;
  if coalesce(p_monthly_amount, 0) < 1 then raise exception 'Enter the monthly amount'; end if;
  if coalesce(p_total_months, 0) < 1 or p_total_months > 120 then
    raise exception 'Number of months must be between 1 and 120';
  end if;
  if p_first_spin is null or p_first_pay_by is null then
    raise exception 'Enter the first spin date and the first payment due date';
  end if;

  select coalesce(max(month_no), 0) into v_last_done from cycles where status = 'done';
  if p_total_months < v_last_done then
    raise exception '% months have already been spun, so the chit can''t be shorter than that', v_last_done;
  end if;

  insert into chit (id, name, monthly_amount, total_months)
  values (1, trim(p_name), p_monthly_amount, p_total_months)
  on conflict (id) do update
    set name = excluded.name,
        monthly_amount = excluded.monthly_amount,
        total_months = excluded.total_months;

  -- Month m is m-1 months after the first one. Finished months are left alone.
  insert into cycles (month_no, spin_opens_at, pay_by)
  select m,
         p_first_spin + make_interval(months => m - 1),
         (p_first_pay_by + make_interval(months => m - 1))::date
  from generate_series(1, p_total_months) as m
  on conflict (month_no) do update
    set spin_opens_at = excluded.spin_opens_at,
        pay_by = excluded.pay_by
    where cycles.status = 'open';

  delete from cycles where month_no > p_total_months and status = 'open';
end;
$$;

-- Change the dates of one month that hasn't been spun yet.
create or replace function public.admin_update_cycle(
  p_month integer, p_spin_opens_at timestamptz, p_pay_by date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if p_spin_opens_at is null or p_pay_by is null then raise exception 'Enter both dates'; end if;
  update cycles set spin_opens_at = p_spin_opens_at, pay_by = p_pay_by
   where month_no = p_month and status = 'open';
  if not found then raise exception 'Only months that haven''t been spun can be changed'; end if;
end;
$$;

-- ---------- Who may call these -----------------------------------------
revoke execute on function public.admin_list_members(),
  public.admin_create_member(text, text, text, text),
  public.admin_update_member(uuid, text, text, boolean),
  public.admin_set_password(uuid, text),
  public.admin_save_chit(text, integer, integer, timestamptz, date),
  public.admin_update_cycle(integer, timestamptz, date)
  from public, anon;
grant execute on function public.admin_list_members(),
  public.admin_create_member(text, text, text, text),
  public.admin_update_member(uuid, text, text, boolean),
  public.admin_set_password(uuid, text),
  public.admin_save_chit(text, integer, integer, timestamptz, date),
  public.admin_update_cycle(integer, timestamptz, date)
  to authenticated;


-- =====================================================================
-- Update 2 (same as update-2.sql): past months, marking payments, reset
-- =====================================================================
-- New values: a winner "recorded" by the admin for a month that happened
-- before the app, and a payment "marked" as paid by the admin.
alter table public.cycle_admin drop constraint if exists cycle_admin_method_check;
alter table public.cycle_admin add constraint cycle_admin_method_check
  check (method in ('member_spin', 'admin_random', 'admin_set', 'recorded'));

alter table public.payments drop constraint if exists payments_pay_method_check;
alter table public.payments add constraint payments_pay_method_check
  check (pay_method in ('upi', 'cash', 'bank', 'marked'));

-- ---------- Record a winner for a month that already happened ----------
-- Months must be recorded in order (month 1, then 2, ...). No spin happens.
create or replace function public.admin_record_winner(
  p_month integer, p_member uuid, p_on date default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  c cycles%rowtype;
begin
  if not is_admin() then raise exception 'Not allowed'; end if;

  select * into c from cycles where month_no = p_month for update;
  if not found then raise exception 'That month does not exist'; end if;
  if c.status <> 'open' then raise exception 'Month % already has a winner', p_month; end if;
  if exists (select 1 from cycles where month_no < p_month and status = 'open') then
    raise exception 'Record the earlier months first';
  end if;
  if not exists (select 1 from eligible_members(p_month) e where e.id = p_member) then
    raise exception 'That member has already won or is not in the chit';
  end if;

  update cycles
     set status = 'done',
         winner_id = p_member,
         spun_by = null,
         spun_at = case
           when p_on is null then c.spin_opens_at
           else (p_on + (c.spin_opens_at at time zone 'Asia/Kolkata')::time) at time zone 'Asia/Kolkata'
         end
   where month_no = p_month;

  insert into cycle_admin (month_no, preset_winner_id, method)
  values (p_month, null, 'recorded')
  on conflict (month_no) do update
    set preset_winner_id = null, method = 'recorded', updated_at = now();
end;
$$;

-- ---------- Edit the dates of any month (finished ones too) --------------
create or replace function public.admin_update_cycle(
  p_month integer, p_spin_opens_at timestamptz, p_pay_by date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if p_spin_opens_at is null or p_pay_by is null then raise exception 'Enter both dates'; end if;
  update cycles set spin_opens_at = p_spin_opens_at, pay_by = p_pay_by
   where month_no = p_month;
  if not found then raise exception 'That month does not exist'; end if;
end;
$$;

-- ---------- Mark a member's contribution as paid / not paid ---------------
-- Paid: confirms what the member sent, or adds a payment if they sent nothing.
-- Not paid: removes admin-marked payments and rejects anything else.
create or replace function public.admin_mark_paid(p_month integer, p_member uuid, p_paid boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id     bigint;
  v_amount integer;
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if not exists (select 1 from cycles where month_no = p_month) then
    raise exception 'That month does not exist';
  end if;
  if not exists (select 1 from profiles where id = p_member) then
    raise exception 'Member not found';
  end if;

  if p_paid then
    select id into v_id from payments
     where month_no = p_month and member_id = p_member and status <> 'rejected'
     order by created_at desc limit 1;
    if v_id is not null then
      update payments set status = 'confirmed', reviewed_by = auth.uid() where id = v_id;
    else
      select monthly_amount into v_amount from chit where id = 1;
      insert into payments (month_no, member_id, amount, pay_method, status, reviewed_by)
      values (p_month, p_member, coalesce(v_amount, 1), 'marked', 'confirmed', auth.uid());
    end if;
  else
    delete from payments
     where month_no = p_month and member_id = p_member and pay_method = 'marked';
    update payments set status = 'rejected', reviewed_by = auth.uid()
     where month_no = p_month and member_id = p_member and status <> 'rejected';
  end if;
end;
$$;

-- ---------- Reset the whole chit ------------------------------------------
-- Deletes the chit details, every month, every winner and every payment.
-- Members and their logins are kept.
create or replace function public.admin_reset_chit(p_confirm text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Not allowed'; end if;
  if p_confirm is distinct from 'RESET' then raise exception 'Type RESET to confirm'; end if;
  delete from payments where true;
  delete from cycle_admin where true;
  delete from cycles where true;
  delete from chit where true;
end;
$$;

revoke execute on function public.admin_record_winner(integer, uuid, date),
  public.admin_mark_paid(integer, uuid, boolean),
  public.admin_reset_chit(text)
  from public, anon;
grant execute on function public.admin_record_winner(integer, uuid, date),
  public.admin_mark_paid(integer, uuid, boolean),
  public.admin_reset_chit(text)
  to authenticated;
