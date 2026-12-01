-- SYNQ Cloud Schema (Supabase Postgres + Auth + RLS + Realtime)
-- Proteção Permanente do Fundador vinculada a: vandalizmu@gmail.com
-- Script idempotente: pode ser executado mais de uma vez com segurança.

create extension if not exists pgcrypto;

-- 1. Tabela PROFILES
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique,
  username text unique not null,
  display_name text not null,
  avatar_url text,
  banner_url text,
  bio text not null default '',
  link text not null default '',
  is_verified boolean not null default false,
  is_founder boolean not null default false,
  badge_tier text not null default 'none',
  role text not null default 'user',
  followers_list jsonb not null default '[]'::jsonb,
  following_list jsonb not null default '[]'::jsonb,
  connections jsonb not null default '[]'::jsonb,
  spotify_activity jsonb,
  status_bubble jsonb,
  bio_song jsonb,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists connections jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists spotify_activity jsonb;
alter table public.profiles add column if not exists status_bubble jsonb;
alter table public.profiles add column if not exists bio_song jsonb;

create index if not exists idx_profiles_username on public.profiles (lower(username));
create index if not exists idx_profiles_email on public.profiles (lower(email));

-- Regra Fixa do Fundador: Trigger embutido no banco de dados
create or replace function public.enforce_founder_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  founder_mail constant text := 'vandalizmu@gmail.com';
begin
  if tg_op = 'DELETE' then
    if lower(trim(coalesce(old.email, ''))) = founder_mail or old.is_founder = true then
      raise exception 'A conta Fundador (%) é protegida e não pode ser apagada.', founder_mail;
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' and lower(trim(coalesce(old.email, ''))) = founder_mail then
    new.email := founder_mail;
    new.is_founder := true;
    new.is_verified := true;
    new.badge_tier := 'platinum';
    new.role := 'owner';
    return new;
  end if;

  if lower(trim(coalesce(new.email, ''))) = founder_mail then
    new.email := founder_mail;
    new.is_founder := true;
    new.is_verified := true;
    new.badge_tier := 'platinum';
    new.role := 'owner';
  else
    new.is_founder := false;
    if new.badge_tier = 'platinum' and new.role <> 'official' then
      new.badge_tier := 'gold';
    end if;
    if new.role = 'owner' then
      new.role := 'user';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_founder_upsert on public.profiles;
create trigger trg_enforce_founder_upsert
before insert or update on public.profiles
for each row execute function public.enforce_founder_profile();

drop trigger if exists trg_protect_founder_delete on public.profiles;
create trigger trg_protect_founder_delete
before delete on public.profiles
for each row execute function public.enforce_founder_profile();

-- Sincronização automática ao cadastrar no Supabase Auth (suporta contas normais e Ghost/anônimas)
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  raw_handle text;
  clean_email text;
  short_id text;
  is_founder_acc boolean;
  is_anon boolean;
begin
  clean_email := nullif(lower(trim(coalesce(new.email, ''))), '');
  short_id := left(replace(new.id::text, '-', ''), 6);
  is_anon := coalesce(new.is_anonymous, false) or clean_email is null;
  is_founder_acc := coalesce(clean_email, '') = 'vandalizmu@gmail.com';

  raw_handle := coalesce(
    nullif(trim(new.raw_user_meta_data->>'username'), ''),
    case
      when is_anon then '@ghost_' || short_id
      else '@' || nullif(regexp_replace(split_part(clean_email, '@', 1), '[^a-z0-9._]', '', 'g'), '')
    end,
    '@user_' || short_id
  );
  if left(raw_handle, 1) <> '@' then
    raw_handle := '@' || raw_handle;
  end if;
  raw_handle := lower(raw_handle);

  if exists (select 1 from public.profiles where lower(username) = raw_handle and id <> new.id) then
    raw_handle := raw_handle || '_' || left(short_id, 4);
  end if;

  insert into public.profiles (
    id, email, username, display_name, avatar_url, bio, is_verified, is_founder, badge_tier, role
  )
  values (
    new.id,
    clean_email,
    raw_handle,
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
      case when is_anon then 'Fantasma ' || upper(short_id) else split_part(clean_email, '@', 1) end
    ),
    new.raw_user_meta_data->>'avatar_url',
    coalesce(new.raw_user_meta_data->>'bio', ''),
    is_founder_acc,
    is_founder_acc,
    case when is_founder_acc then 'platinum' else 'none' end,
    case when is_founder_acc then 'owner' else 'user' end
  )
  on conflict (id) do update
    set email = coalesce(excluded.email, public.profiles.email),
        is_founder = case when excluded.email = 'vandalizmu@gmail.com' then true else public.profiles.is_founder end,
        is_verified = case when excluded.email = 'vandalizmu@gmail.com' then true else public.profiles.is_verified end,
        badge_tier = case when excluded.email = 'vandalizmu@gmail.com' then 'platinum' else public.profiles.badge_tier end,
        role = case when excluded.email = 'vandalizmu@gmail.com' then 'owner' else public.profiles.role end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

alter table public.profiles enable row level security;

drop policy if exists "Perfis públicos para busca no Explore" on public.profiles;
create policy "Perfis públicos para busca no Explore"
on public.profiles for select using (true);

drop policy if exists "Usuário cria próprio perfil" on public.profiles;
create policy "Usuário cria próprio perfil"
on public.profiles for insert with check (auth.uid() = id);

drop policy if exists "Usuário atualiza próprio perfil preservando Fundador" on public.profiles;
create policy "Usuário atualiza próprio perfil preservando Fundador"
on public.profiles for update
using (auth.uid() = id)
with check (
  auth.uid() = id
  and (
    lower(coalesce(email, '')) <> 'vandalizmu@gmail.com'
    or (is_founder = true and is_verified = true and badge_tier = 'platinum')
  )
);

drop policy if exists "Bloqueia exclusão da conta Fundador" on public.profiles;
create policy "Bloqueia exclusão da conta Fundador"
on public.profiles for delete
using (
  auth.uid() = id
  and lower(coalesce(email, '')) <> 'vandalizmu@gmail.com'
  and is_founder = false
);

-- 2. Tabelas POSTS, LIKES e COMMENTS
create table if not exists public.posts (
  id text primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  caption text not null default '',
  kind text not null default 'post' check (kind in ('post', 'reel')),
  niche text,
  tags jsonb not null default '[]'::jsonb,
  media jsonb,
  music jsonb,
  audio_track text,
  saved_by_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.likes (
  post_id text not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id text primary key,
  post_id text not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null,
  author_handle text not null,
  text text not null,
  likes integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.posts enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;

drop policy if exists "Posts visíveis para todos" on public.posts;
create policy "Posts visíveis para todos" on public.posts for select using (true);
drop policy if exists "Autor cria post" on public.posts;
create policy "Autor cria post" on public.posts for insert with check (auth.uid() = author_id);
drop policy if exists "Usuários atualizam salvos/posts" on public.posts;
create policy "Usuários atualizam salvos/posts" on public.posts for update using (auth.uid() is not null);
drop policy if exists "Autor ou Fundador edita/apaga post" on public.posts;
create policy "Autor ou Fundador edita/apaga post" on public.posts for delete using (
  auth.uid() = author_id or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_founder = true
  )
);

drop policy if exists "Curtidas visíveis" on public.likes;
create policy "Curtidas visíveis" on public.likes for select using (true);
drop policy if exists "Usuário curte" on public.likes;
create policy "Usuário curte" on public.likes for insert with check (auth.uid() = user_id);
drop policy if exists "Usuário atualiza curtida" on public.likes;
create policy "Usuário atualiza curtida" on public.likes for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Usuário descurte" on public.likes;
create policy "Usuário descurte" on public.likes for delete using (auth.uid() = user_id);

alter table public.comments add column if not exists liked_by_ids jsonb not null default '[]'::jsonb;

drop policy if exists "Comentários visíveis" on public.comments;
create policy "Comentários visíveis" on public.comments for select using (true);
drop policy if exists "Usuário comenta" on public.comments;
create policy "Usuário comenta" on public.comments for insert with check (auth.uid() = author_id);
drop policy if exists "Usuários curtem comentários" on public.comments;
create policy "Usuários curtem comentários" on public.comments for update using (auth.uid() is not null);
drop policy if exists "Autor ou Fundador apaga comentário" on public.comments;
create policy "Autor ou Fundador apaga comentário" on public.comments for delete using (
  auth.uid() = author_id or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.is_founder = true
  )
);

-- 2b. Tabela FOLLOWS (Seguidores & Seguindo bidirecionais sincronizados)
create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  constraint follows_no_self check (follower_id <> following_id)
);

create index if not exists idx_follows_follower on public.follows (follower_id);
create index if not exists idx_follows_following on public.follows (following_id);

alter table public.follows enable row level security;

drop policy if exists "Seguidores visíveis" on public.follows;
create policy "Seguidores visíveis" on public.follows for select using (true);
drop policy if exists "Usuário segue" on public.follows;
create policy "Usuário segue" on public.follows for insert with check (auth.uid() = follower_id);
drop policy if exists "Usuário deixa de seguir ou remove seguidor" on public.follows;
create policy "Usuário deixa de seguir ou remove seguidor" on public.follows for delete using (
  auth.uid() = follower_id or auth.uid() = following_id
);

create or replace function public.sync_profile_follow_lists()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_follower uuid;
  v_following uuid;
begin
  v_follower := coalesce(new.follower_id, old.follower_id);
  v_following := coalesce(new.following_id, old.following_id);

  update public.profiles
  set following_list = coalesce(
    (select jsonb_agg(f.following_id::text order by f.created_at asc)
     from public.follows f
     where f.follower_id = v_follower),
    '[]'::jsonb
  )
  where id = v_follower;

  update public.profiles
  set followers_list = coalesce(
    (select jsonb_agg(f.follower_id::text order by f.created_at asc)
     from public.follows f
     where f.following_id = v_following),
    '[]'::jsonb
  )
  where id = v_following;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sync_profile_follows on public.follows;
create trigger trg_sync_profile_follows
after insert or delete on public.follows
for each row execute function public.sync_profile_follow_lists();

-- 3. Stories e Notas com Música
create table if not exists public.stories (
  id text primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  caption text not null default '',
  media jsonb not null,
  music jsonb,
  viewed_by_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_notes (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  text text not null default '',
  music jsonb,
  updated_at timestamptz not null default now()
);

alter table public.stories enable row level security;
alter table public.chat_notes enable row level security;

drop policy if exists "Stories visíveis" on public.stories;
create policy "Stories visíveis" on public.stories for select using (true);
drop policy if exists "Autor cria story" on public.stories;
create policy "Autor cria story" on public.stories for insert with check (auth.uid() = author_id);
drop policy if exists "Autor apaga story" on public.stories;
create policy "Autor apaga story" on public.stories for delete using (auth.uid() = author_id);

drop policy if exists "Notas visíveis" on public.chat_notes;
create policy "Notas visíveis" on public.chat_notes for select using (true);
drop policy if exists "Usuário gerencia própria nota" on public.chat_notes;
create policy "Usuário gerencia própria nota" on public.chat_notes for all using (auth.uid() = user_id);

-- 4. Chat e Watch Party em Tempo Real
create table if not exists public.chats (
  id text primary key,
  is_group boolean not null default false,
  is_official boolean not null default false,
  owner_id uuid references public.profiles(id) on delete set null,
  title text not null,
  participant_ids jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id text primary key,
  chat_id text not null references public.chats(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  sender_name text not null,
  text text not null default '',
  media jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.watch_party_rooms (
  room_id text primary key,
  video_url text not null default '',
  title text not null default 'Sala Cinema SYNQ',
  playing boolean not null default false,
  playback_time double precision not null default 0,
  owner_id uuid references public.profiles(id) on delete set null,
  room_shutdown boolean not null default false,
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.chats enable row level security;
alter table public.chat_messages enable row level security;
alter table public.watch_party_rooms enable row level security;

drop policy if exists "Chats visíveis" on public.chats;
create policy "Chats visíveis" on public.chats for select using (true);
drop policy if exists "Usuários criam chats" on public.chats;
create policy "Usuários criam chats" on public.chats for insert with check (auth.uid() is not null);
drop policy if exists "Participantes atualizam chats" on public.chats;
create policy "Participantes atualizam chats" on public.chats for update using (auth.uid() is not null);
drop policy if exists "Mensagens visíveis" on public.chat_messages;
create policy "Mensagens visíveis" on public.chat_messages for select using (true);
drop policy if exists "Usuário envia mensagem" on public.chat_messages;
create policy "Usuário envia mensagem" on public.chat_messages for insert with check (auth.uid() = sender_id);
drop policy if exists "Watch Party visível" on public.watch_party_rooms;
create policy "Watch Party visível" on public.watch_party_rooms for select using (true);
drop policy if exists "Participantes atualizam Watch Party" on public.watch_party_rooms;
create policy "Participantes atualizam Watch Party" on public.watch_party_rooms for all using (auth.uid() is not null);

-- 5. Habilita Realtime (idempotente)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'profiles',
    'follows',
    'posts',
    'likes',
    'comments',
    'stories',
    'chat_notes',
    'chats',
    'chat_messages',
    'watch_party_rooms'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_table then null;
    end;
  end loop;
end $$;
