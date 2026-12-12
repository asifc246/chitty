-- =====================================================================
-- Chitty update 2: past months, marking payments, full reset
-- Run this once in Supabase: SQL Editor -> New query -> Run.
-- Safe to run again. (Already included in schema.sql for new setups.)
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
