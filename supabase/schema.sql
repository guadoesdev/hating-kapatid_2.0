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
