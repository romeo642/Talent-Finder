-- Talent Finder. Paste this once into the Supabase SQL editor and press Run.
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

notify pgrst, 'reload schema';
