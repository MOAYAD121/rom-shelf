-- ROM Shelf — admin backend for Supabase (free plan friendly)
-- Run this whole file in Supabase → SQL Editor → New query → Run.
--
-- This database is NOT a user backup or sync service.
-- It stores:
--   * app_events   — anonymous usage diagnostics used to improve the app
--   * app_feedback — feedback messages sent by users to the app owner
--   * app_config   — public remote configuration (for example an announcement)
--
-- The browser only receives the public anon key. RLS allows anonymous INSERT
-- on events/feedback, public SELECT on config, and no anonymous reads of
-- events/feedback. The owner reads and moderates everything from the Supabase
-- dashboard, which uses the service role and bypasses RLS.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Remove the legacy user backup schema (7.6–8.2). This is intentionally not
-- a user-facing feature anymore; the app will not look for these tables.
-- ---------------------------------------------------------------------------

drop function if exists public.begin_rom_sync(jsonb);
drop function if exists public.finish_rom_sync(uuid);
drop function if exists public.get_rom_library();
drop table if exists public.rom_items cascade;
drop table if exists public.rom_roots cascade;
drop table if exists public.rom_libraries cascade;

-- ---------------------------------------------------------------------------
-- Anonymous product diagnostics
-- ---------------------------------------------------------------------------

create table if not exists public.app_events (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  event text not null check (char_length(event) between 1 and 64),
  version text not null default '' check (char_length(version) <= 32),
  locale text not null default '' check (char_length(locale) <= 20),
  platform text not null default '' check (char_length(platform) <= 32),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  created_at timestamptz not null default now()
);

create index if not exists app_events_created_idx on public.app_events (created_at desc);
create index if not exists app_events_event_idx on public.app_events (event, created_at desc);
create index if not exists app_events_client_idx on public.app_events (client_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Feedback inbox (managed from the Supabase dashboard)
-- ---------------------------------------------------------------------------

create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  category text not null default 'general'
    check (category in ('general', 'bug', 'idea', 'content', 'performance')),
  message text not null check (char_length(message) between 3 and 4000),
  version text not null default '' check (char_length(version) <= 32),
  locale text not null default '' check (char_length(locale) <= 20),
  platform text not null default '' check (char_length(platform) <= 32),
  status text not null default 'new'
    check (status in ('new', 'reviewing', 'resolved', 'archived')),
  created_at timestamptz not null default now()
);

create index if not exists app_feedback_created_idx on public.app_feedback (created_at desc);
create index if not exists app_feedback_status_idx on public.app_feedback (status, created_at desc);

-- ---------------------------------------------------------------------------
-- Public remote configuration
-- Admin edits this table in the dashboard; no app release is needed.
-- Set key = 'announcement' and value = {"text":"...", "url":"..."} to show
-- a banner. Only rows with is_public = true are readable by the browser.
-- ---------------------------------------------------------------------------

create table if not exists public.app_config (
  key text primary key check (key ~ '^[a-z0-9_]{1,48}$'),
  value jsonb not null default '{}'::jsonb,
  is_public boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.app_config (key, value, is_public)
values ('announcement', '{}'::jsonb, true)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.app_events enable row level security;
alter table public.app_feedback enable row level security;
alter table public.app_config enable row level security;

drop policy if exists "app_events insert anonymous" on public.app_events;
create policy "app_events insert anonymous" on public.app_events
  for insert to anon, authenticated with check (true);

drop policy if exists "app_feedback insert anonymous" on public.app_feedback;
create policy "app_feedback insert anonymous" on public.app_feedback
  for insert to anon, authenticated with check (true);

drop policy if exists "app_config public read" on public.app_config;
create policy "app_config public read" on public.app_config
  for select to anon, authenticated using (is_public = true);

-- Explicit least-privilege grants. No SELECT policies exist for events or
-- feedback, so the public key cannot read them even though INSERT is granted.
revoke all on public.app_events from anon, authenticated;
revoke all on public.app_feedback from anon, authenticated;
revoke all on public.app_config from anon, authenticated;

grant insert on public.app_events to anon, authenticated;
grant insert on public.app_feedback to anon, authenticated;
grant select on public.app_config to anon, authenticated;
grant usage on schema public to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Convenience view for the owner in the Supabase dashboard.
-- It is not exposed to the public key.
-- ---------------------------------------------------------------------------

create or replace view public.app_events_daily as
select
  date_trunc('day', created_at) as day,
  event,
  version,
  locale,
  platform,
  count(*) as events,
  count(distinct client_id) as clients
from public.app_events
group by 1, 2, 3, 4, 5;

revoke all on public.app_events_daily from anon, authenticated;

-- ===========================================================================
-- Abuse protection: anonymous inserts are rate limited per client_id so the
-- public anon key cannot be used to spam or fill the free-plan database.
-- ===========================================================================

create or replace function public.enforce_anonymous_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  recent integer;
begin
  if tg_table_name = 'app_events' then
    select count(*) into recent
      from public.app_events
     where client_id = new.client_id
       and created_at > now() - interval '1 hour';
    if recent >= 300 then
      raise exception 'rate limit exceeded' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'app_feedback' then
    select count(*) into recent
      from public.app_feedback
     where client_id = new.client_id
       and created_at > now() - interval '1 hour';
    if recent >= 10 then
      raise exception 'rate limit exceeded' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_anonymous_rate_limit() from anon, authenticated;

drop trigger if exists app_events_rate_limit on public.app_events;
create trigger app_events_rate_limit
  before insert on public.app_events
  for each row execute function public.enforce_anonymous_rate_limit();

drop trigger if exists app_feedback_rate_limit on public.app_feedback;
create trigger app_feedback_rate_limit
  before insert on public.app_feedback
  for each row execute function public.enforce_anonymous_rate_limit();

-- ===========================================================================
-- Shared game metadata cache (filled on demand by /api/game-data).
-- Each game a user opens is fetched once from SteamGridDB / TheGamesDB and
-- stored here (metadata + artwork/video URLs, never image bytes) so every
-- later user gets it instantly without spending provider quota.
-- Only the serverless API (service_role key, server-side env var) may touch
-- this table; the browser anon key has no access at all.
-- ===========================================================================

create table if not exists public.game_cache (
  cache_key text primary key,
  title text not null default '',
  platform text not null default '',
  platform_name text not null default '',
  year integer not null default 0,
  payload jsonb not null default '{}'::jsonb,
  providers text[] not null default '{}'::text[],
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '45 days'
);

create index if not exists game_cache_expires_idx on public.game_cache (expires_at);
create index if not exists game_cache_platform_idx on public.game_cache (platform);

alter table public.game_cache enable row level security;

revoke all on public.game_cache from anon, authenticated;
grant select, insert, update, delete on public.game_cache to service_role;

-- ---------------------------------------------------------------------------
-- Optional housekeeping (run manually or schedule with pg_cron on a paid
-- plan; the free plan can run this from the dashboard whenever storage nears
-- its limit):
--   delete from public.app_events where created_at < now() - interval '90 days';
--   delete from public.app_feedback where status = 'archived';
-- ---------------------------------------------------------------------------
