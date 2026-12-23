-- stormMe schema: accounts, OTP codes, rooms, memberships, channels, questions, answers.

create table if not exists public.accounts (
  email text primary key,
  name text not null,
  password_hash text,
  role text not null default 'member' check (role in ('member', 'superadmin')),
  email_verified boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.otp_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null references public.accounts(email) on delete cascade,
  purpose text not null check (purpose in ('verify', 'reset')),
  code_hash text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists otp_codes_email_purpose_idx
  on public.otp_codes (email, purpose, created_at desc);

create table if not exists public.rooms (
  id text primary key,
  name text not null,
  description text not null,
  icon text not null default 'sparkles',
  accent text not null default 'from-indigo-500 to-purple-500',
  invite_code text not null unique,
  created_by text references public.accounts(email) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.room_members (
  room_id text not null references public.rooms(id) on delete cascade,
  email text not null references public.accounts(email) on delete cascade,
  is_admin boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_id, email)
);

create index if not exists room_members_email_idx on public.room_members (email);

create table if not exists public.channels (
  id text primary key,
  room_id text not null references public.rooms(id) on delete cascade,
  name text not null,
  description text not null default '',
  icon text not null default 'hash',
  accent text not null default 'from-sky-500 to-indigo-500',
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (room_id, name)
);

create table if not exists public.questions (
  id text primary key,
  channel_id text not null references public.channels(id) on delete cascade,
  author_id text not null references public.accounts(email) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);

create index if not exists questions_channel_idx on public.questions (channel_id, created_at);

create table if not exists public.answers (
  id text primary key,
  question_id text not null references public.questions(id) on delete cascade,
  author_id text not null references public.accounts(email) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);

create index if not exists answers_question_idx on public.answers (question_id, created_at);

-- The API talks to Postgres with the service-role key (which bypasses RLS).
-- Enabling RLS without policies keeps the tables closed to anon/authenticated keys.
alter table public.accounts enable row level security;
alter table public.otp_codes enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.channels enable row level security;
alter table public.questions enable row level security;
alter table public.answers enable row level security;
