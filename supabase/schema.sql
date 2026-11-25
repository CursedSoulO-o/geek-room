-- Geek Room: database schema. Paste into Supabase -> SQL Editor -> Run. Safe to re-run.
-- The Node server talks to this with your SECRET key (full access, server-side only).
-- The PUBLISHABLE key is only used for public reads, and RLS below limits it to public data.

create extension if not exists pgcrypto;

create table if not exists public.members (
  id            uuid primary key default gen_random_uuid(),
  username      text not null unique check (username ~ '^[a-z0-9][a-z0-9._-]{2,23}$'),
  display_name  text not null,
  role          text not null default 'Member',
  bio           text not null default '',
  avatar_url    text not null default '',
  github        text not null default '',
  linkedin      text not null default '',
  links         jsonb not null default '[]'::jsonb,
  sort_order    int  not null default 100,
  is_public     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- club role: president / vice_president / general_secretary / editor have no department; head and member belong to one
alter table public.members add column if not exists member_type text not null default 'member';
alter table public.members add column if not exists department  text not null default '';
alter table public.members drop constraint if exists members_type_chk;
alter table public.members add constraint members_type_chk check (member_type in ('president','vice_president','general_secretary','editor','head','member'));
alter table public.members drop constraint if exists members_dept_chk;
alter table public.members add constraint members_dept_chk check (department in ('','technical','designing','social_media'));

-- password hashes live in their own table so they can never be reached through the public API
create table if not exists public.member_credentials (
  member_id     uuid primary key references public.members(id) on delete cascade,
  password_hash text not null,
  must_change   boolean not null default true,
  updated_at    timestamptz not null default now()
);

create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  member_id   uuid references public.members(id) on delete cascade, -- null = a chapter (club) project
  title       text not null,
  description text not null default '',
  tags        text[] not null default '{}',
  url         text not null default '',
  repo_url    text not null default '',
  image_url   text not null default '',
  featured    boolean not null default false,  -- shown on the home page
  sort_order  int not null default 100,
  created_at  timestamptz not null default now()
);

create table if not exists public.events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  type        text not null default 'Event',
  event_date  date,
  sort_order  int not null default 100,
  created_at  timestamptz not null default now()
);

create table if not exists public.site_settings (
  key   text primary key,
  value jsonb not null default '{}'::jsonb
);

create index if not exists projects_member_idx on public.projects(member_id);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists members_touch on public.members;
create trigger members_touch before update on public.members for each row execute function public.touch_updated_at();

-- Row Level Security: the publishable (anon) key can ONLY read public content, never write.
alter table public.members            enable row level security;
alter table public.member_credentials enable row level security;  -- no policies => unreachable by anon
alter table public.projects           enable row level security;
alter table public.events             enable row level security;
alter table public.site_settings      enable row level security;

drop policy if exists "public read members"  on public.members;
drop policy if exists "public read projects" on public.projects;
drop policy if exists "public read events"   on public.events;
drop policy if exists "public read settings" on public.site_settings;

create policy "public read members"  on public.members for select to anon, authenticated using (is_public);
create policy "public read projects" on public.projects for select to anon, authenticated
  using (member_id is null or exists (select 1 from public.members m where m.id = member_id and m.is_public));
create policy "public read events"   on public.events for select to anon, authenticated using (true);
create policy "public read settings" on public.site_settings for select to anon, authenticated using (true);

-- ============ v2: event registration, news, calendar, social feed ============

-- events: registration settings (safe to re-run)
alter table public.events add column if not exists description       text    not null default '';
alter table public.events add column if not exists venue             text    not null default '';
alter table public.events add column if not exists start_time        text    not null default '';
alter table public.events add column if not exists capacity          int;                       -- null = unlimited
alter table public.events add column if not exists registration_open boolean not null default false;
alter table public.events add column if not exists reg_deadline      date;                      -- last day to register (null = until the event)
alter table public.events add column if not exists team_max          int     not null default 1; -- 1 = individual, 2+ = teams up to this size

-- one row per person (or team lead) per event. Holds personal data: NO public policy, server (secret key) only.
create table if not exists public.registrations (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events(id) on delete cascade,
  user_id       uuid,                                              -- Supabase Auth user (public sign-ups)
  member_id     uuid references public.members(id) on delete set null, -- Geek Room member (logged in with User ID)
  name          text not null,
  email         text not null,
  phone         text not null default '',
  enrollment    text not null default '',
  course        text not null default '',
  team_name     text not null default '',
  team_members  jsonb not null default '[]'::jsonb,
  note          text not null default '',
  status        text not null default 'registered' check (status in ('registered','waitlist','attended','cancelled')),
  admin_note    text not null default '',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists registrations_event_idx on public.registrations(event_id);
create unique index if not exists registrations_one_per_user   on public.registrations(event_id, user_id)   where user_id is not null;
create unique index if not exists registrations_one_per_member on public.registrations(event_id, member_id) where member_id is not null;
drop trigger if exists registrations_touch on public.registrations;
create trigger registrations_touch before update on public.registrations for each row execute function public.touch_updated_at();

create table if not exists public.announcements (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  body        text not null default '',
  link_url    text not null default '',
  link_label  text not null default '',
  published   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.important_dates (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  note        text not null default '',
  date_on     date not null,
  kind        text not null default 'Date',
  created_at  timestamptz not null default now()
);

create table if not exists public.social_posts (
  id          uuid primary key default gen_random_uuid(),
  url         text not null,                 -- instagram.com/p/… or /reel/…
  code        text not null,                 -- the short code from the link
  kind        text not null default 'post' check (kind in ('post','reel')),
  caption     text not null default '',
  cover_url   text not null default '',
  sort_order  int  not null default 100,
  created_at  timestamptz not null default now()
);

alter table public.registrations   enable row level security;  -- no policies => unreachable by anon
alter table public.announcements   enable row level security;
alter table public.important_dates enable row level security;
alter table public.social_posts    enable row level security;

drop policy if exists "public read announcements"   on public.announcements;
drop policy if exists "public read important dates" on public.important_dates;
drop policy if exists "public read social"          on public.social_posts;
create policy "public read announcements"   on public.announcements   for select to anon, authenticated using (published);
create policy "public read important dates" on public.important_dates for select to anon, authenticated using (true);
create policy "public read social"          on public.social_posts    for select to anon, authenticated using (true);

-- Public image bucket for profile pictures and project images (uploads happen server-side with the secret key)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
