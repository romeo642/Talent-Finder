-- Skills Connect. Paste this once into the Supabase SQL editor and press Run.
-- Safe to run again. It does not drop tables or rename columns that already exist:
--   profiles (id, full_name, skill, town, description, country_code, talent_id, role)
--   work_items (id, owner_id, title, description, category, media_url, link_url, status)
--   reports (id, reporter_id, reported_profile_id, work_item_id, reason, details, status)
--   moderators (user_id)

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  talent_user_id uuid not null references auth.users(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now(),
  constraint messages_body_length check (char_length(body) between 2 and 500),
  constraint messages_not_self check (sender_id <> talent_user_id)
);
create index if not exists messages_talent_idx on public.messages (talent_user_id, created_at desc);
alter table public.messages enable row level security;

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'reviewer',
  constraint admins_role_check check (role in ('reviewer', 'admin', 'owner'))
);
alter table public.admins enable row level security;

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reference text not null unique,
  amount integer not null check (amount > 0),
  currency text not null check (currency in ('GHS', 'ZMW', 'NGN')),
  status text not null check (status in ('paid', 'failed')),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists payments_user_idx on public.payments (user_id, created_at desc);
alter table public.payments enable row level security;
alter table public.payments drop constraint if exists payments_currency_check;
alter table public.payments add constraint payments_currency_check check (currency in ('GHS', 'ZMW', 'NGN'));

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;

create or replace function public.is_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare r text;
begin
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    return false;
  end if;
  select role into r from public.admins where user_id = auth.uid();
  return r in ('admin', 'owner');
end;
$$;

create or replace function public.is_owner()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    return false;
  end if;
  return exists (
    select 1 from public.admins where user_id = auth.uid() and role = 'owner'
  );
end;
$$;

create or replace function public.grant_role(target_email text, next_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid;
begin
  if next_role not in ('reviewer', 'admin', 'owner') then
    raise exception 'Unknown role';
  end if;
  if next_role = 'reviewer' then
    if not public.is_admin() then
      raise exception 'Admin code required';
    end if;
  elsif not public.is_owner() then
    raise exception 'Only the owner can grant an admin or an owner';
  end if;
  select id into uid from auth.users where lower(email) = lower(target_email);
  if uid is null then
    raise exception 'No account with that email';
  end if;
  insert into public.admins (user_id, role) values (uid, next_role)
  on conflict (user_id) do update set role = excluded.role;
end;
$$;

create or replace function public.revoke_role(target_email text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid;
declare current_role text;
begin
  select id into uid from auth.users where lower(email) = lower(target_email);
  if uid is null then
    raise exception 'No account with that email';
  end if;
  if uid = auth.uid() then
    raise exception 'You cannot remove your own role';
  end if;
  select role into current_role from public.admins where user_id = uid;
  if current_role is null then
    raise exception 'That account has no staff role';
  end if;
  if public.is_owner() then
    delete from public.admins where user_id = uid;
    return;
  end if;
  if public.is_admin() and current_role = 'reviewer' then
    delete from public.admins where user_id = uid;
    return;
  end if;
  raise exception 'You cannot remove that role';
end;
$$;

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null then
    raise exception 'Sign in first';
  end if;
  delete from public.messages where sender_id = me or talent_user_id = me;
  delete from public.payments where user_id = me;
  delete from public.subscriptions where user_id = me;
  delete from public.reports where reporter_id = me or reported_profile_id = me;
  delete from public.work_items where owner_id = me;
  delete from public.profiles where id = me;
  delete from public.admins where user_id = me;
  delete from public.moderators where user_id = me;
  delete from auth.users where id = me;
end;
$$;

create or replace function public.block_contact_in_message()
returns trigger
language plpgsql
as $$
begin
  if new.body ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
     or new.body ~ '[0-9]([ -]?[0-9]){9,}' then
    raise exception 'Do not put an email address or a phone number in a message.';
  end if;
  return new;
end;
$$;

drop trigger if exists block_contact_in_message on public.messages;
create trigger block_contact_in_message
before insert or update on public.messages
for each row execute function public.block_contact_in_message();

drop policy if exists "Send a message" on public.messages;
create policy "Send a message" on public.messages
for insert to authenticated
with check (auth.uid() = sender_id and sender_id <> talent_user_id);

drop policy if exists "Read own messages" on public.messages;
create policy "Read own messages" on public.messages
for select to authenticated
using (auth.uid() = sender_id or auth.uid() = talent_user_id or public.is_admin());

drop policy if exists "Admins remove messages" on public.messages;
create policy "Admins remove messages" on public.messages
for delete to authenticated
using (public.is_admin());

drop policy if exists "See own admin row" on public.admins;
create policy "See own admin row" on public.admins
for select to authenticated
using (user_id = auth.uid());

drop policy if exists "Read own payments" on public.payments;
create policy "Read own payments" on public.payments
for select to authenticated
using (user_id = auth.uid());

drop policy if exists "Read own subscription" on public.subscriptions;
create policy "Read own subscription" on public.subscriptions
for select to authenticated
using (user_id = auth.uid());

grant select, insert, delete on public.messages to authenticated;
grant select on public.admins to authenticated;
grant select on public.payments to authenticated;
grant select on public.subscriptions to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_owner() to authenticated;
grant execute on function public.grant_role(text, text) to authenticated;
grant execute on function public.revoke_role(text) to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- After this script succeeds, make your own account the owner.
-- Replace the email, then run that one line by itself:
-- insert into public.admins (user_id, role)
-- select id, 'owner' from auth.users where email = 'you@example.com'
-- on conflict (user_id) do update set role = 'owner';

create index if not exists profiles_country_skill_idx on public.profiles (country_code, skill);
create index if not exists profiles_country_created_idx on public.profiles (country_code, created_at desc);
create index if not exists profiles_skill_prefix_idx on public.profiles (skill text_pattern_ops);
create index if not exists work_items_owner_idx on public.work_items (owner_id, created_at desc);
create index if not exists reports_profile_idx on public.reports (reported_profile_id);

do $$
declare r record;
begin
  for r in select policyname from pg_policies where schemaname = 'public' and tablename = 'reports'
  loop
    execute format('drop policy %I on public.reports', r.policyname);
  end loop;
end $$;

alter table public.reports enable row level security;

drop policy if exists "Send a report" on public.reports;
create policy "Send a report" on public.reports
for insert to authenticated
with check (reporter_id = auth.uid() and reported_profile_id is not null and reported_profile_id <> auth.uid());

drop policy if exists "Staff read reports" on public.reports;
create policy "Staff read reports" on public.reports
for select to authenticated
using (
  exists (select 1 from public.moderators m where m.user_id = auth.uid())
  or public.is_admin()
);

create or replace function public.limit_reports()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many reports. Wait and try again.';
  end if;
  return new;
end $$;
drop trigger if exists limit_reports on public.reports;
create trigger limit_reports before insert on public.reports
for each row execute function public.limit_reports();

create or replace function public.limit_messages()
returns trigger language plpgsql as $$
begin
  if (select count(*) from public.messages where sender_id = new.sender_id and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many messages. Wait and try again.';
  end if;
  return new;
end $$;
drop trigger if exists limit_messages on public.messages;
create trigger limit_messages before insert on public.messages
for each row execute function public.limit_messages();

create or replace function public.reject_underage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare born date;
begin
  begin
    born := make_date(
      (new.raw_user_meta_data->>'birth_year')::int,
      (new.raw_user_meta_data->>'birth_month')::int,
      (new.raw_user_meta_data->>'birth_day')::int
    );
  exception when others then
    raise exception 'Sign up is closed. A date of birth under 18 cannot create an account.';
  end;
  if born > (current_date - interval '18 years') then
    raise exception 'Sign up is closed. A date of birth under 18 cannot create an account.';
  end if;
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'birth_year' - 'birth_month' - 'birth_day';
  return new;
end $$;
drop trigger if exists reject_underage on auth.users;
create trigger reject_underage before insert on auth.users
for each row execute function public.reject_underage();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('work-photos', 'work-photos', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "work photo upload own" on storage.objects;
create policy "work photo upload own" on storage.objects
for insert to authenticated
with check (bucket_id = 'work-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "work photo read" on storage.objects;
create policy "work photo read" on storage.objects
for select to public
using (bucket_id = 'work-photos');

drop policy if exists "work photo delete own" on storage.objects;
create policy "work photo delete own" on storage.objects
for delete to authenticated
using (bucket_id = 'work-photos' and owner = auth.uid());

create table if not exists public.roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('super_admin', 'content_admin', 'support')),
  created_at timestamptz not null default now()
);
alter table public.roles enable row level security;
drop policy if exists "roles self read aal2" on public.roles;
create policy "roles self read aal2" on public.roles
for select to authenticated
using (user_id = auth.uid() and coalesce(auth.jwt()->>'aal', '') = 'aal2');

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  created_at timestamptz not null default now()
);
alter table public.audit_logs enable row level security;
drop policy if exists "audit owner read" on public.audit_logs;
create policy "audit owner read" on public.audit_logs
for select to authenticated
using (public.is_owner());

-- Stage 1. Roles, phone check, trial state, contact requests, saved talents, notifications.
-- A user can read only their own private rows. Admin reads still require the authenticator (aal2).

create table if not exists public.account_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('talent', 'recruiter')),
  created_at timestamptz not null default now()
);
alter table public.account_roles enable row level security;
drop policy if exists "read own account role" on public.account_roles;
create policy "read own account role" on public.account_roles
for select to authenticated
using (user_id = auth.uid() or public.is_admin());
drop policy if exists "choose own account role once" on public.account_roles;
create policy "choose own account role once" on public.account_roles
for insert to authenticated
with check (user_id = auth.uid());
revoke update, delete on public.account_roles from authenticated, anon;

create table if not exists public.phone_verifications (
  user_id uuid primary key references auth.users (id) on delete cascade,
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  verified_at timestamptz not null default now()
);
create unique index if not exists phone_verifications_phone_uidx on public.phone_verifications (phone_e164);
alter table public.phone_verifications enable row level security;
drop policy if exists "read own phone" on public.phone_verifications;
create policy "read own phone" on public.phone_verifications
for select to authenticated
using (user_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.phone_verifications from authenticated, anon;

alter table public.subscriptions add column if not exists status text;
alter table public.subscriptions add column if not exists trial_ends_at timestamptz;
alter table public.subscriptions add column if not exists trial_phone text;
alter table public.subscriptions add column if not exists cancelled_at timestamptz;
alter table public.subscriptions add column if not exists channel text;
update public.subscriptions
set status = case when expires_at > now() then 'active' else 'expired' end
where status is null;
alter table public.subscriptions alter column status set default 'expired';
alter table public.subscriptions alter column status set not null;
alter table public.subscriptions drop constraint if exists subscriptions_status_check;
alter table public.subscriptions add constraint subscriptions_status_check
  check (status in ('trial', 'active', 'payment_failed', 'cancelled', 'expired'));
alter table public.subscriptions drop constraint if exists subscriptions_channel_check;
alter table public.subscriptions add constraint subscriptions_channel_check
  check (channel is null or channel in ('card', 'mobile_money'));
create unique index if not exists subscriptions_trial_phone_uidx
  on public.subscriptions (trial_phone) where trial_phone is not null;
revoke insert, update, delete on public.subscriptions from authenticated, anon;

create or replace function public.keep_paid_status()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' and new.status = 'expired' and new.expires_at > now() then
    new.status := 'active';
  end if;
  return new;
end;
$$;
drop trigger if exists keep_paid_status on public.subscriptions;
create trigger keep_paid_status
before insert on public.subscriptions
for each row execute function public.keep_paid_status();

create table if not exists public.contact_requests (
  id uuid primary key default gen_random_uuid(),
  recruiter_id uuid not null references auth.users (id) on delete cascade,
  talent_user_id uuid not null references auth.users (id) on delete cascade,
  note text not null check (char_length(note) between 2 and 500),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'reported')),
  created_at timestamptz not null default now(),
  constraint contact_not_self check (recruiter_id <> talent_user_id)
);
create index if not exists contact_requests_talent_idx on public.contact_requests (talent_user_id, created_at desc);
create index if not exists contact_requests_recruiter_idx on public.contact_requests (recruiter_id, created_at desc);
alter table public.contact_requests enable row level security;
drop policy if exists "read own contact requests" on public.contact_requests;
create policy "read own contact requests" on public.contact_requests
for select to authenticated
using (recruiter_id = auth.uid() or talent_user_id = auth.uid() or public.is_admin());
drop policy if exists "send contact request" on public.contact_requests;
create policy "send contact request" on public.contact_requests
for insert to authenticated
with check (recruiter_id = auth.uid());
drop policy if exists "talent answers contact request" on public.contact_requests;
create policy "talent answers contact request" on public.contact_requests
for update to authenticated
using (talent_user_id = auth.uid())
with check (talent_user_id = auth.uid() and status in ('accepted', 'declined', 'reported'));
revoke delete on public.contact_requests from authenticated, anon;

create or replace function public.guard_contact_request()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.contact_requests
        where recruiter_id = new.recruiter_id and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'Too many contact requests. Try again in an hour.';
    end if;
    return new;
  end if;
  if new.recruiter_id is distinct from old.recruiter_id
     or new.talent_user_id is distinct from old.talent_user_id
     or new.note is distinct from old.note then
    raise exception 'You can only change the answer.';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_contact_request on public.contact_requests;
create trigger guard_contact_request
before insert or update on public.contact_requests
for each row execute function public.guard_contact_request();

create table if not exists public.saved_talents (
  recruiter_id uuid not null references auth.users (id) on delete cascade,
  talent_user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (recruiter_id, talent_user_id),
  constraint save_not_self check (recruiter_id <> talent_user_id)
);
alter table public.saved_talents enable row level security;
drop policy if exists "read own saved talents" on public.saved_talents;
create policy "read own saved talents" on public.saved_talents
for select to authenticated
using (recruiter_id = auth.uid() or public.is_admin());
drop policy if exists "save a talent" on public.saved_talents;
create policy "save a talent" on public.saved_talents
for insert to authenticated
with check (recruiter_id = auth.uid());
drop policy if exists "remove a saved talent" on public.saved_talents;
create policy "remove a saved talent" on public.saved_talents
for delete to authenticated
using (recruiter_id = auth.uid());

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('contact_request', 'contact_answer', 'trial', 'payment', 'reminder')),
  body text not null check (char_length(body) between 2 and 240),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
drop policy if exists "read own notifications" on public.notifications;
create policy "read own notifications" on public.notifications
for select to authenticated
using (user_id = auth.uid() or public.is_admin());
drop policy if exists "mark own notification read" on public.notifications;
create policy "mark own notification read" on public.notifications
for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());
revoke insert, delete on public.notifications from authenticated, anon;

create or replace function public.guard_notification()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.kind is distinct from old.kind
     or new.body is distinct from old.body
     or new.created_at is distinct from old.created_at then
    raise exception 'You can only mark a notification as read.';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_notification on public.notifications;
create trigger guard_notification
before update on public.notifications
for each row execute function public.guard_notification();

create or replace function public.push_notification(target uuid, kind text, body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, kind, body) values (target, kind, left(body, 240));
end;
$$;
revoke all on function public.push_notification(uuid, text, text) from public, anon, authenticated;

create or replace function public.notify_contact_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.push_notification(new.talent_user_id, 'contact_request', 'A recruiter sent you a contact request.');
  elsif new.status is distinct from old.status then
    perform public.push_notification(new.recruiter_id, 'contact_answer', 'Your contact request was ' || new.status || '.');
  end if;
  return new;
end;
$$;
drop trigger if exists notify_contact_request on public.contact_requests;
create trigger notify_contact_request
after insert or update on public.contact_requests
for each row execute function public.notify_contact_request();

create or replace function public.claim_verified_phone()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare phone text;
begin
  phone := nullif(auth.jwt() ->> 'phone', '');
  if phone is null or coalesce(auth.jwt() ->> 'phone_confirmed_at', '') = '' then
    raise exception 'Verify your phone number first.';
  end if;
  if phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Use the phone number in international form.';
  end if;
  insert into public.phone_verifications (user_id, phone_e164)
  values (auth.uid(), phone)
  on conflict (user_id) do update set phone_e164 = excluded.phone_e164, verified_at = now();
  return phone;
end;
$$;
revoke all on function public.claim_verified_phone() from public, anon;
grant execute on function public.claim_verified_phone() to authenticated;

create or replace function public.start_my_trial()
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare account_email text;
declare confirmed timestamptz;
declare ends_at timestamptz := now() + interval '3 months';
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  select lower(email), email_confirmed_at into account_email, confirmed
  from auth.users
  where id = auth.uid();
  if account_email is null or account_email = '' then
    raise exception 'Sign in with an email address first.';
  end if;
  if confirmed is null then
    raise exception 'Confirm your email first, then start the trial.';
  end if;
  if exists (select 1 from public.subscriptions where user_id = auth.uid() and trial_ends_at is not null) then
    raise exception 'This email already used its free trial.';
  end if;
  if exists (select 1 from public.subscriptions where lower(trial_email) = account_email) then
    raise exception 'This email already used its free trial.';
  end if;
  insert into public.subscriptions (user_id, status, plan, email, expires_at, trial_ends_at, trial_email, updated_at)
  values (auth.uid(), 'trial', 'trial', account_email, ends_at, ends_at, account_email, now())
  on conflict (user_id) do update
    set status = 'trial', plan = 'trial', email = excluded.email, expires_at = excluded.expires_at,
        trial_ends_at = excluded.trial_ends_at, trial_email = excluded.trial_email, updated_at = now()
    where public.subscriptions.trial_ends_at is null
      and public.subscriptions.status in ('expired', 'payment_failed');
  if not exists (
    select 1 from public.subscriptions
    where user_id = auth.uid() and status = 'trial' and lower(trial_email) = account_email
  ) then
    raise exception 'This email already has access, or the trial was already used.';
  end if;
  insert into public.audit_logs (actor_id, action) values (auth.uid(), 'trial_started');
  perform public.push_notification(auth.uid(), 'trial', 'Your free trial ends on ' || to_char(ends_at, 'YYYY-MM-DD') || '.');
  return ends_at;
end;
$$;
revoke all on function public.start_my_trial() from public, anon;
grant execute on function public.start_my_trial() to authenticated;

create or replace function public.cancel_my_subscription()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.subscriptions
  set status = 'cancelled', cancelled_at = now(), updated_at = now()
  where user_id = auth.uid() and status in ('trial', 'active');
  if not found then
    raise exception 'There is no trial or paid period to cancel.';
  end if;
  insert into public.audit_logs (actor_id, action) values (auth.uid(), 'subscription_cancelled');
end;
$$;
revoke all on function public.cancel_my_subscription() from public, anon;
grant execute on function public.cancel_my_subscription() to authenticated;

create or replace function public.talent_is_public(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.subscriptions s
    join public.account_roles r on r.user_id = s.user_id
    where s.user_id = target
      and r.role = 'talent'
      and s.status in ('trial', 'active', 'cancelled')
      and s.expires_at > now()
  );
$$;
revoke all on function public.talent_is_public(uuid) from public, anon;
grant execute on function public.talent_is_public(uuid) to authenticated, anon;

grant select, insert on public.account_roles to authenticated;
grant select on public.phone_verifications to authenticated;
grant select, insert, update on public.contact_requests to authenticated;
grant select, insert, delete on public.saved_talents to authenticated;
grant select, update on public.notifications to authenticated;

alter table public.subscriptions add column if not exists plan text;
alter table public.subscriptions add column if not exists email text;
alter table public.subscriptions add column if not exists trial_email text;
alter table public.subscriptions drop constraint if exists subscriptions_plan_check;
alter table public.subscriptions add constraint subscriptions_plan_check
  check (plan is null or plan in ('trial', 'two_months', 'four_months', 'three_months', 'six_months', 'year'));
create unique index if not exists subscriptions_trial_email_uidx
  on public.subscriptions (lower(trial_email)) where trial_email is not null;

-- Jobs, applications, and the shortlist already stored in saved_talents.
-- A job never stores a phone number or an email address.
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  employer_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 4 and 80),
  skill text not null check (char_length(skill) between 2 and 60),
  town text not null check (char_length(town) between 2 and 80),
  country text not null check (country in ('Ghana', 'Zambia', 'Nigeria')),
  details text not null check (char_length(details) between 8 and 500),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);
create index if not exists jobs_open_idx on public.jobs (status, created_at desc);
create index if not exists jobs_employer_idx on public.jobs (employer_id, created_at desc);
alter table public.jobs enable row level security;
drop policy if exists "read open jobs" on public.jobs;
create policy "read open jobs" on public.jobs
for select to anon, authenticated
using (status = 'open' or employer_id = (select auth.uid()));
drop policy if exists "post own job" on public.jobs;
create policy "post own job" on public.jobs
for insert to authenticated
with check (employer_id = auth.uid());
drop policy if exists "close own job" on public.jobs;
create policy "close own job" on public.jobs
for update to authenticated
using (employer_id = auth.uid())
with check (employer_id = auth.uid());

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs (id) on delete cascade,
  talent_user_id uuid not null references auth.users (id) on delete cascade,
  note text not null check (char_length(note) between 8 and 300),
  created_at timestamptz not null default now(),
  unique (job_id, talent_user_id)
);
create index if not exists applications_job_idx on public.applications (job_id, created_at desc);
create index if not exists applications_talent_idx on public.applications (talent_user_id, created_at desc);
alter table public.applications enable row level security;
drop policy if exists "read own applications" on public.applications;
create policy "read own applications" on public.applications
for select to authenticated
using (
  talent_user_id = auth.uid()
  or public.is_admin()
  or exists (
    select 1 from public.jobs j
    where j.id = job_id and j.employer_id = auth.uid()
  )
);
drop policy if exists "apply to a job" on public.applications;
create policy "apply to a job" on public.applications
for insert to authenticated
with check (talent_user_id = auth.uid());

grant select, insert, update on public.jobs to authenticated;
grant select on public.jobs to anon;
grant select, insert on public.applications to authenticated;

notify pgrst, 'reload schema';
