-- Run once in the Supabase SQL Editor. RLS has no policies: only the server's secret key has access.
do $$
declare t text;
begin
  foreach t in array array['portfolios','submissions','messages','knowledge_docs','action_logs','registered_accounts','referral_invites','meta']
  loop
    execute format('create table if not exists public.%I (id text primary key, data jsonb not null)', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

insert into storage.buckets (id, name, public) values ('uploads', 'uploads', false)
on conflict (id) do nothing;

create table if not exists public.household_members (
  email text primary key check (email = lower(email)),
  member_id text not null unique,
  created_at timestamptz not null default now()
);
alter table public.household_members enable row level security;
revoke all on public.household_members from anon, authenticated;
grant all on public.household_members to service_role;

-- Members are identified by user ID; single-use invite codes are stored only as hashes.
alter table public.household_members
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists user_id uuid unique,
  add column if not exists role text not null default 'member' check (role in ('admin','member')),
  add column if not exists status text not null default 'active' check (status in ('active','revoked'));
alter table public.household_members drop constraint household_members_pkey;
alter table public.household_members add primary key (id);
alter table public.household_members alter column email drop not null;
alter table public.household_members add constraint household_members_email_key unique (email);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  member_id text not null references public.household_members(member_id) on delete cascade,
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  used_by uuid,
  revoked_at timestamptz
);
alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated;
grant all on public.invites to service_role;
