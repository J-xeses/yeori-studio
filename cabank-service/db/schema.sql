-- CA_BANK 1차 과금/인증 스키마
create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  password_hash text not null,
  credits integer not null default 3, -- 가입 시 체험용 3크레딧 지급
  created_at timestamptz not null default now()
);

create table if not exists credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  kind text not null, -- 'top_up' | 'generation' | 'refund'
  amount integer not null, -- top_up/refund는 양수, generation은 음수
  stripe_session_id text,
  created_at timestamptz not null default now()
);

create table if not exists generations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id),
  character_code text not null,
  scene_code text not null,
  image_url text,
  status text not null default 'pending', -- pending | completed | failed
  higgsfield_request_id text,
  created_at timestamptz not null default now()
);
