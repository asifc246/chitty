-- =====================================================================
-- Chitty: admin tools (add members, edit chit settings and schedule)
-- Run this once in Supabase: SQL Editor -> New query -> Run.
-- Safe to run again. (It's already included in schema.sql for new setups.)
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
