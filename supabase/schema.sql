-- Vima library (run once in Supabase SQL editor)
create table if not exists public.generations (
  id uuid primary key default gen_random_uuid(),
  prompt text not null default '',
  preset text not null default '',
  model text not null default 'local',
  mode text not null default 'free' check (mode in ('free','ai')),
  aspect_ratio text not null default '9:16',
  duration_seconds int not null default 5,
  created_at timestamptz not null default now()
);
-- Locked down: only the server (service role) touches this table.
-- No anon/authenticated policies on purpose; the Next.js API route
-- is the only door, so your library is not publicly readable/writable.
alter table public.generations enable row level security;
-- Per user library sync (run once): 
-- alter table public.generations add column if not exists user_id uuid references auth.users(id);
-- create policy "own rows read" on public.generations for select using (auth.uid() = user_id);
-- create policy "own rows insert" on public.generations for insert with check (auth.uid() = user_id);
