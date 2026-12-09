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
  suspended boolean not null default false,
  suspended_reason text,
  banned boolean not null default false,
  warning_message text,
  warning_at timestamptz,
  followers_list jsonb not null default '[]'::jsonb,
  following_list jsonb not null default '[]'::jsonb,
  connections jsonb not null default '[]'::jsonb,
  spotify_activity jsonb,
  status_bubble jsonb,
  bio_song jsonb,
  e2ee_public_key text,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists suspended boolean not null default false;
alter table public.profiles add column if not exists suspended_reason text;
alter table public.profiles add column if not exists banned boolean not null default false;
alter table public.profiles add column if not exists warning_message text;
alter table public.profiles add column if not exists warning_at timestamptz;
alter table public.profiles add column if not exists connections jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists spotify_activity jsonb;
alter table public.profiles add column if not exists status_bubble jsonb;
alter table public.profiles add column if not exists bio_song jsonb;
alter table public.profiles add column if not exists e2ee_public_key text;

create index if not exists idx_profiles_username on public.profiles (lower(username));
create index if not exists idx_profiles_email on public.profiles (lower(email));

-- Registro de contas banidas ou excluídas permanentemente (impede recriação automática ao atualizar página)
create table if not exists public.account_bans (
  id uuid primary key,
  email text,
  action_type text not null default 'banned' check (action_type in ('banned', 'deleted')),
  reason text,
  created_at timestamptz not null default now()
);

create index if not exists idx_account_bans_email on public.account_bans (lower(email));

alter table public.account_bans enable row level security;

drop policy if exists "Bloqueio visível ao próprio usuário ou Fundador" on public.account_bans;
create policy "Bloqueio visível ao próprio usuário ou Fundador"
on public.account_bans for select
using (
  auth.uid() = id
  or lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
  or exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.is_founder = true
        or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
      )
  )
);

drop policy if exists "Fundador ou Moderador gerencia bloqueios" on public.account_bans;
create policy "Fundador ou Moderador gerencia bloqueios"
on public.account_bans for all
using (
  lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
  or exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.is_founder = true
        or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
      )
  )
)
with check (
  lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
  or exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.is_founder = true
        or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
      )
  )
);

-- Regra Fixa do Fundador + Proteção de Campos de Moderação
create or replace function public.enforce_founder_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  founder_mail constant text := 'vandalizmu@gmail.com';
  jwt_email text := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
  bypass_mod boolean :=
    coalesce(current_setting('app.bypass_moderation', true), '') = 'on'
    or coalesce(auth.role(), '') = 'service_role'
    or jwt_email = founder_mail
    or exists (
      select 1 from public.profiles fp
      where fp.id = auth.uid()
        and (fp.is_founder = true or lower(trim(coalesce(fp.email, ''))) = founder_mail)
    );
  caller_is_mod boolean := exists (
    select 1 from public.profiles mp
    where mp.id = auth.uid()
      and mp.role = 'moderator'
      and not coalesce(mp.suspended, false)
      and not coalesce(mp.banned, false)
  );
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
    new.suspended := false;
    new.banned := false;
    new.suspended_reason := null;
    return new;
  end if;

  if lower(trim(coalesce(new.email, ''))) = founder_mail then
    new.email := founder_mail;
    new.is_founder := true;
    new.is_verified := true;
    new.badge_tier := 'platinum';
    new.role := 'owner';
    new.suspended := false;
    new.banned := false;
    new.suspended_reason := null;
  else
    new.is_founder := false;
    if new.badge_tier = 'platinum' and new.role <> 'official' then
      new.badge_tier := 'gold';
    end if;
    if new.role not in ('user', 'moderator', 'official') then
      new.role := 'user';
    end if;

    -- Usuários comuns não podem auto-remover suspensão/banimento ou alterar próprios selos/cargos via REST
    if tg_op = 'UPDATE' and not bypass_mod then
      if caller_is_mod
        and auth.uid() <> old.id
        and coalesce(old.is_founder, false) = false
        and coalesce(old.role, 'user') = 'user'
      then
        new.role := old.role;
        new.badge_tier := old.badge_tier;
        new.is_verified := old.is_verified;
      else
        new.suspended := old.suspended;
        new.banned := old.banned;
        new.suspended_reason := old.suspended_reason;
        new.warning_message := old.warning_message;
        new.warning_at := old.warning_at;
        new.role := old.role;
        new.badge_tier := old.badge_tier;
        new.is_verified := old.is_verified;
      end if;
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
  prior_ban record;
begin
  clean_email := nullif(lower(trim(coalesce(new.email, ''))), '');
  short_id := left(replace(new.id::text, '-', ''), 6);
  is_anon := coalesce(new.is_anonymous, false) or clean_email is null;
  is_founder_acc := coalesce(clean_email, '') = 'vandalizmu@gmail.com';

  if not is_founder_acc then
    select action_type, reason
      into prior_ban
    from public.account_bans b
    where b.id = new.id
       or (clean_email is not null and lower(b.email) = clean_email)
    limit 1;

    if prior_ban.action_type = 'deleted' then
      raise exception 'Esta conta ou e-mail foi excluída permanentemente pela administração.';
    end if;
  end if;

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
    id, email, username, display_name, avatar_url, bio, is_verified, is_founder, badge_tier, role,
    suspended, banned, suspended_reason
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
    case when is_founder_acc then 'owner' else 'user' end,
    (not is_founder_acc and prior_ban.action_type = 'banned'),
    (not is_founder_acc and prior_ban.action_type = 'banned'),
    case when (not is_founder_acc and prior_ban.action_type = 'banned') then coalesce(prior_ban.reason, 'Conta banida permanentemente.') else null end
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

drop policy if exists "Fundador atualiza perfis" on public.profiles;
create policy "Fundador atualiza perfis"
on public.profiles for update
using (
  lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
  or exists (
    select 1 from public.profiles fp
    where fp.id = auth.uid()
      and (fp.is_founder = true or lower(trim(coalesce(fp.email, ''))) = 'vandalizmu@gmail.com')
  )
  or (
    coalesce(is_founder, false) = false
    and coalesce(role, 'user') = 'user'
    and exists (
      select 1 from public.profiles mp
      where mp.id = auth.uid()
        and mp.role = 'moderator'
        and not coalesce(mp.suspended, false)
        and not coalesce(mp.banned, false)
    )
  )
)
with check (
  lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
  or exists (
    select 1 from public.profiles fp
    where fp.id = auth.uid()
      and (fp.is_founder = true or lower(trim(coalesce(fp.email, ''))) = 'vandalizmu@gmail.com')
  )
  or (
    coalesce(is_founder, false) = false
    and coalesce(role, 'user') = 'user'
    and exists (
      select 1 from public.profiles mp
      where mp.id = auth.uid()
        and mp.role = 'moderator'
        and not coalesce(mp.suspended, false)
        and not coalesce(mp.banned, false)
    )
  )
);

drop policy if exists "Bloqueia exclusão da conta Fundador" on public.profiles;
create policy "Bloqueia exclusão da conta Fundador"
on public.profiles for delete
using (
  lower(coalesce(email, '')) <> 'vandalizmu@gmail.com'
  and is_founder = false
  and (
    auth.uid() = id
    or lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles fp
      where fp.id = auth.uid()
        and (
          fp.is_founder = true
          or (
            fp.role = 'moderator'
            and not coalesce(fp.suspended, false)
            and not coalesce(fp.banned, false)
            and coalesce(public.profiles.role, 'user') = 'user'
          )
        )
    )
  )
);

-- RPCs administrativos exclusivos do Fundador (selos, cargos, avisos, suspensão, banimento e exclusão)
create or replace function public.admin_set_badge_tier(target_user_id uuid, new_tier text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_is_founder boolean;
  safe_tier text;
begin
  select (
    lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (p.is_founder = true or lower(trim(coalesce(p.email, ''))) = 'vandalizmu@gmail.com')
    )
  ) into caller_is_founder;

  if not coalesce(caller_is_founder, false) then
    raise exception 'Acesso restrito ao Fundador.';
  end if;

  safe_tier := case
    when new_tier in ('none', 'blue', 'monochrome', 'gold') then new_tier
    when new_tier = 'platinum' then 'gold'
    else 'none'
  end;

  perform set_config('app.bypass_moderation', 'on', true);

  update public.profiles
  set badge_tier = safe_tier,
      is_verified = (safe_tier <> 'none')
  where id = target_user_id
    and coalesce(is_founder, false) = false;
end;
$$;

grant execute on function public.admin_set_badge_tier(uuid, text) to authenticated;

create or replace function public.admin_set_user_role(target_user_id uuid, new_role text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_is_founder boolean;
  safe_role text;
begin
  select (
    lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (p.is_founder = true or lower(trim(coalesce(p.email, ''))) = 'vandalizmu@gmail.com')
    )
  ) into caller_is_founder;

  if not coalesce(caller_is_founder, false) then
    raise exception 'Acesso restrito ao Fundador.';
  end if;

  safe_role := case
    when new_role in ('user', 'moderator') then new_role
    else 'user'
  end;

  perform set_config('app.bypass_moderation', 'on', true);

  update public.profiles
  set role = safe_role
  where id = target_user_id
    and coalesce(is_founder, false) = false;
end;
$$;

grant execute on function public.admin_set_user_role(uuid, text) to authenticated;

create or replace function public.admin_moderate_user(
  target_user_id uuid,
  action_type text,
  reason text default ''
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_is_founder boolean;
  caller_is_mod boolean;
  target_email text;
  target_founder boolean;
  target_role text;
  clean_reason text;
begin
  select (
    lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (p.is_founder = true or lower(trim(coalesce(p.email, ''))) = 'vandalizmu@gmail.com')
    )
  ) into caller_is_founder;

  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and p.role = 'moderator'
      and not coalesce(p.suspended, false)
      and not coalesce(p.banned, false)
  ) into caller_is_mod;

  if not coalesce(caller_is_founder, false) and not coalesce(caller_is_mod, false) then
    raise exception 'Acesso restrito ao Fundador ou Moderadores ativos.';
  end if;

  select p.email, coalesce(p.is_founder, false), coalesce(p.role, 'user')
    into target_email, target_founder, target_role
  from public.profiles p
  where p.id = target_user_id;

  if target_founder or lower(trim(coalesce(target_email, ''))) = 'vandalizmu@gmail.com' then
    raise exception 'A conta Fundador é protegida.';
  end if;

  if not coalesce(caller_is_founder, false) and target_role <> 'user' then
    raise exception 'Moderadores não podem alterar contas da equipe ou oficiais.';
  end if;

  clean_reason := nullif(trim(coalesce(reason, '')), '');
  perform set_config('app.bypass_moderation', 'on', true);

  if action_type = 'suspend' then
    update public.profiles
    set suspended = true,
        banned = false,
        suspended_reason = coalesce(clean_reason, 'Conta suspensa pela administração.')
    where id = target_user_id and is_founder = false;

  elsif action_type = 'ban' then
    update public.profiles
    set suspended = true,
        banned = true,
        suspended_reason = coalesce(clean_reason, 'Conta banida permanentemente pelo Fundador.')
    where id = target_user_id and is_founder = false;

    insert into public.account_bans (id, email, action_type, reason)
    values (
      target_user_id,
      target_email,
      'banned',
      coalesce(clean_reason, 'Conta banida permanentemente pelo Fundador.')
    )
    on conflict (id) do update
      set email = coalesce(excluded.email, public.account_bans.email),
          action_type = 'banned',
          reason = excluded.reason,
          created_at = now();

  elsif action_type in ('unsuspend', 'unban') then
    update public.profiles
    set suspended = false,
        banned = false,
        suspended_reason = null
    where id = target_user_id and is_founder = false;

    delete from public.account_bans where id = target_user_id;

  elsif action_type = 'warn' then
    update public.profiles
    set warning_message = coalesce(clean_reason, 'Aviso oficial da administração SYNQ.'),
        warning_at = now()
    where id = target_user_id and is_founder = false;

  elsif action_type = 'delete' then
    insert into public.account_bans (id, email, action_type, reason)
    values (
      target_user_id,
      target_email,
      'deleted',
      coalesce(clean_reason, 'Conta excluída permanentemente pelo Fundador.')
    )
    on conflict (id) do update
      set email = coalesce(excluded.email, public.account_bans.email),
          action_type = 'deleted',
          reason = excluded.reason,
          created_at = now();

    delete from public.comments where author_id = target_user_id;
    delete from public.likes where user_id = target_user_id;
    delete from public.follows where follower_id = target_user_id or following_id = target_user_id;
    delete from public.stories where author_id = target_user_id;
    delete from public.chat_notes where user_id = target_user_id;
    delete from public.posts where author_id = target_user_id;
    delete from public.chat_messages where sender_id = target_user_id;
    delete from public.chats
    where is_group = false
      and is_official = false
      and participant_ids ? target_user_id::text;

    delete from public.profiles where id = target_user_id and is_founder = false;

    begin
      delete from auth.users where id = target_user_id;
    exception
      when others then null;
    end;
  else
    raise exception 'Ação de moderação desconhecida: %', action_type;
  end if;
end;
$$;

create or replace function public.acknowledge_my_warning()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('app.bypass_moderation', 'on', true);
  update public.profiles
  set warning_message = null,
      warning_at = null
  where id = auth.uid();
end;
$$;

grant execute on function public.admin_set_badge_tier(uuid, text) to authenticated, service_role;
grant execute on function public.admin_set_user_role(uuid, text) to authenticated, service_role;
grant execute on function public.admin_moderate_user(uuid, text, text) to authenticated, service_role;
grant execute on function public.acknowledge_my_warning() to authenticated, service_role;

create or replace function public.is_founder_or_mod()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(auth.role(), '') = 'service_role'
    or lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.is_founder = true
          or lower(trim(coalesce(p.email, ''))) = 'vandalizmu@gmail.com'
          or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
        )
    );
$$;

create or replace function public.resolve_login_email(p_handle text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select lower(trim(email))
  from public.profiles
  where lower(username) = lower(
    case
      when left(trim(coalesce(p_handle, '')), 1) = '@' then trim(coalesce(p_handle, ''))
      else '@' || trim(coalesce(p_handle, ''))
    end
  )
    and email is not null
  limit 1;
$$;

grant execute on function public.resolve_login_email(text) to anon, authenticated, service_role;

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
create policy "Usuários atualizam salvos/posts" on public.posts
  for update
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create or replace function public.guard_post_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_founder_or_mod() or auth.uid() = old.author_id then
    new.id := old.id;
    new.author_id := old.author_id;
    return new;
  end if;
  new.id := old.id;
  new.author_id := old.author_id;
  new.caption := old.caption;
  new.kind := old.kind;
  new.niche := old.niche;
  new.tags := old.tags;
  new.media := old.media;
  new.music := old.music;
  new.audio_track := old.audio_track;
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists trg_guard_post_update on public.posts;
create trigger trg_guard_post_update
before update on public.posts
for each row execute function public.guard_post_update();

drop policy if exists "Autor ou Fundador edita/apaga post" on public.posts;
create policy "Autor ou Fundador edita/apaga post" on public.posts for delete using (
  auth.uid() = author_id or public.is_founder_or_mod()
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
create policy "Usuários curtem comentários" on public.comments
  for update
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create or replace function public.guard_comment_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_founder_or_mod() or auth.uid() = old.author_id then
    new.id := old.id;
    new.post_id := old.post_id;
    new.author_id := old.author_id;
    return new;
  end if;
  new.id := old.id;
  new.post_id := old.post_id;
  new.author_id := old.author_id;
  new.author_name := old.author_name;
  new.author_handle := old.author_handle;
  new.text := old.text;
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists trg_guard_comment_update on public.comments;
create trigger trg_guard_comment_update
before update on public.comments
for each row execute function public.guard_comment_update();

drop policy if exists "Autor ou Fundador apaga comentário" on public.comments;
create policy "Autor ou Fundador apaga comentário" on public.comments for delete using (
  auth.uid() = author_id or public.is_founder_or_mod()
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
create policy "Autor apaga story" on public.stories for delete using (
  auth.uid() = author_id or exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.is_founder = true
        or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
      )
  )
);
drop policy if exists "Usuários marcam story como visto" on public.stories;
create policy "Usuários marcam story como visto" on public.stories
  for update
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create or replace function public.guard_story_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_founder_or_mod() or auth.uid() = old.author_id then
    new.id := old.id;
    new.author_id := old.author_id;
    return new;
  end if;
  new.id := old.id;
  new.author_id := old.author_id;
  new.caption := old.caption;
  new.media := old.media;
  new.music := old.music;
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists trg_guard_story_update on public.stories;
create trigger trg_guard_story_update
before update on public.stories
for each row execute function public.guard_story_update();

-- 3b. Destaques Permanentes de Perfil (Highlights)
create table if not exists public.highlights (
  id text primary key,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  cover_url text not null default '',
  music jsonb,
  items jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_highlights_owner on public.highlights (owner_id, created_at desc);

alter table public.highlights enable row level security;

drop policy if exists "Destaques visíveis para todos" on public.highlights;
create policy "Destaques visíveis para todos" on public.highlights for select using (true);
drop policy if exists "Dono cria destaque" on public.highlights;
create policy "Dono cria destaque" on public.highlights for insert with check (auth.uid() = owner_id);
drop policy if exists "Dono atualiza destaque" on public.highlights;
create policy "Dono atualiza destaque" on public.highlights for update using (
  auth.uid() = owner_id or exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.is_founder = true
        or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
      )
  )
);
drop policy if exists "Dono apaga destaque" on public.highlights;
create policy "Dono apaga destaque" on public.highlights for delete using (
  auth.uid() = owner_id or exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (
        p.is_founder = true
        or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
      )
  )
);

drop policy if exists "Notas visíveis" on public.chat_notes;
create policy "Notas visíveis" on public.chat_notes for select using (true);
drop policy if exists "Usuário gerencia própria nota" on public.chat_notes;
create policy "Usuário gerencia própria nota" on public.chat_notes for all using (auth.uid() = user_id);

-- 4. Chat em Tempo Real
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

alter table public.chats enable row level security;
alter table public.chat_messages enable row level security;

drop policy if exists "Chats visíveis" on public.chats;
create policy "Chats visíveis" on public.chats
  for select using (
    is_official = true
    or (
      auth.uid() is not null
      and (
        owner_id = auth.uid()
        or (participant_ids @> jsonb_build_array(auth.uid()::text))
        or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_founder = true)
      )
    )
  );
drop policy if exists "Usuários criam chats" on public.chats;
create policy "Usuários criam chats" on public.chats
  for insert with check (
    auth.uid() is not null
    and (
      not is_official
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_founder = true)
    )
    and (
      owner_id = auth.uid()
      or (participant_ids @> jsonb_build_array(auth.uid()::text))
    )
  );
drop policy if exists "Participantes atualizam chats" on public.chats;
create policy "Participantes atualizam chats" on public.chats
  for update using (
    auth.uid() is not null
    and (
      (
        not is_official
        and (
          owner_id = auth.uid()
          or (participant_ids @> jsonb_build_array(auth.uid()::text))
        )
      )
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_founder = true)
    )
  );
drop policy if exists "Participantes apagam chats" on public.chats;
create policy "Participantes apagam chats" on public.chats
  for delete using (
    not is_official
    and auth.uid() is not null
    and (
      owner_id = auth.uid()
      or (participant_ids @> jsonb_build_array(auth.uid()::text))
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_founder = true)
    )
  );
drop policy if exists "Mensagens visíveis" on public.chat_messages;
create policy "Mensagens visíveis" on public.chat_messages
  for select using (
    exists (
      select 1 from public.chats c
      where c.id = chat_id
        and (
          c.is_official = true
          or (
            auth.uid() is not null
            and (
              c.owner_id = auth.uid()
              or (c.participant_ids @> jsonb_build_array(auth.uid()::text))
              or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_founder = true)
            )
          )
        )
    )
  );
drop policy if exists "Usuário envia mensagem" on public.chat_messages;
create policy "Usuário envia mensagem" on public.chat_messages for insert with check (auth.uid() = sender_id);
drop policy if exists "Participantes apagam mensagens" on public.chat_messages;
create policy "Participantes apagam mensagens" on public.chat_messages
  for delete using (
    auth.uid() is not null
    and (
      sender_id = auth.uid()
      or exists (
        select 1 from public.chats c
        where c.id = chat_id
          and not c.is_official
          and (
            c.owner_id = auth.uid()
            or (c.participant_ids @> jsonb_build_array(auth.uid()::text))
          )
      )
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_founder = true)
    )
  );
-- 5. RPC para exclusão completa da própria conta pelo usuário autenticado
create or replace function public.delete_own_account()
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_is_founder boolean;
  v_is_official boolean;
begin
  if v_uid is null then
    raise exception 'Usuário não autenticado.';
  end if;

  select email, is_founder, is_official
    into v_email, v_is_founder, v_is_official
  from public.profiles
  where id = v_uid;

  if coalesce(v_is_founder, false) or coalesce(v_is_official, false) or lower(coalesce(v_email, '')) = 'vandalizmu@gmail.com' then
    raise exception 'Contas Fundador ou Oficiais são protegidas contra exclusão.';
  end if;

  insert into public.account_bans (id, email, action_type, reason)
  values (v_uid, nullif(lower(trim(coalesce(v_email, ''))), ''), 'deleted', 'Conta excluída pelo próprio usuário.')
  on conflict (id) do update
    set email = excluded.email,
        action_type = 'deleted',
        reason = excluded.reason,
        created_at = now();

  delete from public.likes where user_id = v_uid;
  delete from public.comments where author_id = v_uid;
  delete from public.follows where follower_id = v_uid or following_id = v_uid;
  delete from public.chat_messages where sender_id = v_uid;
  delete from public.chat_notes where user_id = v_uid;
  delete from public.stories where author_id = v_uid;
  delete from public.highlights where owner_id = v_uid;
  delete from public.posts where author_id = v_uid;
  delete from public.notifications where recipient_id = v_uid;
  delete from public.profiles where id = v_uid;

  begin
    delete from auth.users where id = v_uid;
  exception
    when others then null;
  end;

  return true;
end;
$$;

grant execute on function public.delete_own_account() to authenticated;

-- 6. Denúncias, Pedidos da Comunidade, Anúncios Oficiais, Notificações & Sentinela
create table if not exists public.reports (
  id text primary key,
  reporter_id uuid references public.profiles(id) on delete set null,
  reporter_handle text not null default '',
  target_type text not null,
  target_id text not null,
  target_user_id text not null,
  target_handle text not null default '',
  reason text not null,
  content_preview text not null default '',
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

alter table public.reports enable row level security;

drop policy if exists "Denúncias visíveis para autor ou moderação" on public.reports;
create policy "Denúncias visíveis para autor ou moderação" on public.reports
  for select using (
    auth.uid() = reporter_id
    or lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.is_founder = true
          or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
        )
    )
  );
drop policy if exists "Usuário envia denúncia" on public.reports;
create policy "Usuário envia denúncia" on public.reports
  for insert with check (
    auth.uid() is not null
    and (reporter_id is null or reporter_id = auth.uid())
    and status = 'open'
  );
drop policy if exists "Moderação atualiza denúncia" on public.reports;
create policy "Moderação atualiza denúncia" on public.reports
  for update using (
    lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.is_founder = true
          or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
        )
    )
  );

create table if not exists public.community_requests (
  id text primary key,
  title text not null,
  category text not null,
  note text not null default '',
  author_id uuid references public.profiles(id) on delete set null,
  author_handle text not null default '',
  upvoter_ids jsonb not null default '[]'::jsonb,
  status text not null default 'Pending',
  created_at timestamptz not null default now()
);

alter table public.community_requests enable row level security;

drop policy if exists "Pedidos visíveis para todos" on public.community_requests;
create policy "Pedidos visíveis para todos" on public.community_requests for select using (true);
drop policy if exists "Usuário cria pedido" on public.community_requests;
create policy "Usuário cria pedido" on public.community_requests
  for insert with check (
    auth.uid() is not null
    and (author_id is null or author_id = auth.uid())
  );
drop policy if exists "Usuários atualizam votos ou status de pedido" on public.community_requests;
create policy "Usuários atualizam votos ou status de pedido" on public.community_requests
  for update
  using (auth.uid() is not null)
  with check (auth.uid() is not null);

create or replace function public.guard_community_request_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_founder_or_mod() then
    new.id := old.id;
    return new;
  end if;
  new.id := old.id;
  new.title := old.title;
  new.category := old.category;
  new.note := old.note;
  new.author_id := old.author_id;
  new.author_handle := old.author_handle;
  new.status := old.status;
  new.created_at := old.created_at;
  return new;
end;
$$;

drop trigger if exists trg_guard_community_request_update on public.community_requests;
create trigger trg_guard_community_request_update
before update on public.community_requests
for each row execute function public.guard_community_request_update();

create table if not exists public.official_announcements (
  id text primary key,
  title text not null,
  body text not null,
  tag text not null default 'Announcement',
  video_url text,
  created_at timestamptz not null default now()
);

alter table public.official_announcements enable row level security;

drop policy if exists "Anúncios oficiais visíveis" on public.official_announcements;
create policy "Anúncios oficiais visíveis" on public.official_announcements for select using (true);
drop policy if exists "Fundador ou Moderador publica anúncio" on public.official_announcements;
create policy "Fundador ou Moderador publica anúncio" on public.official_announcements
  for all using (
    lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.is_founder = true
          or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
        )
    )
  );

create table if not exists public.notifications (
  id text primary key,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id text not null,
  actor_handle text not null default '',
  actor_name text not null default '',
  category text not null default 'system',
  text text not null default '',
  target_id text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_recipient on public.notifications (recipient_id, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "Usuário lê próprias notificações" on public.notifications;
create policy "Usuário lê próprias notificações" on public.notifications
  for select using (auth.uid() = recipient_id);
drop policy if exists "Usuários geram notificações" on public.notifications;
create policy "Usuários geram notificações" on public.notifications
  for insert with check (
    auth.uid() is not null
    and (actor_id = auth.uid()::text or public.is_founder_or_mod())
  );
drop policy if exists "Usuário marca notificações como lidas" on public.notifications;
create policy "Usuário marca notificações como lidas" on public.notifications
  for update using (auth.uid() = recipient_id);
drop policy if exists "Usuário apaga notificações" on public.notifications;
create policy "Usuário apaga notificações" on public.notifications
  for delete using (auth.uid() = recipient_id);

create table if not exists public.sentinela_alerts (
  id text primary key,
  code text not null default 'CRITICAL_CSAM',
  timestamp text not null default '',
  room_id text not null,
  room_title text not null,
  offending_link text not null default '',
  detected_trigger text not null default 'link',
  reason text not null default '',
  room_owner jsonb not null default '{}'::jsonb,
  uploader jsonb not null default '{}'::jsonb,
  participants jsonb not null default '[]'::jsonb,
  status text not null default 'active_freeze',
  created_at timestamptz not null default now()
);

alter table public.sentinela_alerts enable row level security;

drop policy if exists "Moderação lê alertas Sentinela" on public.sentinela_alerts;
create policy "Moderação lê alertas Sentinela" on public.sentinela_alerts
  for select using (
    lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.is_founder = true
          or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
        )
    )
  );
drop policy if exists "Sistema registra alerta Sentinela" on public.sentinela_alerts;
create policy "Sistema registra alerta Sentinela" on public.sentinela_alerts
  for insert with check (auth.uid() is not null);
drop policy if exists "Moderação atualiza alerta Sentinela" on public.sentinela_alerts;
create policy "Moderação atualiza alerta Sentinela" on public.sentinela_alerts
  for update using (
    lower(trim(coalesce(auth.jwt() ->> 'email', ''))) = 'vandalizmu@gmail.com'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and (
          p.is_founder = true
          or (p.role = 'moderator' and not coalesce(p.suspended, false) and not coalesce(p.banned, false))
        )
    )
  );

-- 7. Habilita Realtime (idempotente) & remove tabelas legadas de Cinema
drop trigger if exists trg_guard_watch_party_update on public.watch_party_rooms;
drop function if exists public.guard_watch_party_update();
drop table if exists public.watch_party_rooms cascade;
drop table if exists public.cinema_state cascade;
drop table if exists public.user_addons cascade;

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'profiles',
    'account_bans',
    'follows',
    'posts',
    'likes',
    'comments',
    'stories',
    'highlights',
    'chat_notes',
    'chats',
    'chat_messages',
    'reports',
    'community_requests',
    'official_announcements',
    'notifications',
    'sentinela_alerts'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    exception
      when duplicate_object then null;
      when undefined_table then null;
    end;
  end loop;
end $$;

notify pgrst, 'reload schema';

