-- Crate Debate database. Paste this whole file into Supabase > SQL Editor and press Run.
-- Safe to run again: it never deletes anyone's rankings.
--
-- The website can't touch these tables directly. Everything goes through the four
-- cd_ functions at the bottom, which check the crew code, PIN or sign-in token.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists cd_settings (
  one boolean primary key default true check (one),
  crew_code text not null
);
-- Starts as a random code. Set your own with:
--   update cd_settings set crew_code = 'your-code';
insert into cd_settings (crew_code)
  values (substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  on conflict do nothing;

create table if not exists cd_people (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  color text not null,
  pin_hash text not null,
  fails int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists cd_people_name on cd_people (lower(name));

create table if not exists cd_sessions (
  token_hash text primary key,
  person_id uuid not null references cd_people on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists cd_items (
  id text primary key,
  data jsonb not null
);

create table if not exists cd_lists (
  person_id uuid not null references cd_people on delete cascade,
  key text not null,
  title text not null,
  entries jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (person_id, key)
);

create table if not exists cd_reactions (
  person_id uuid not null references cd_people on delete cascade,
  item_id text not null,
  kind text not null check (kind in ('deserved', 'robbery')),
  primary key (person_id, item_id)
);

create table if not exists cd_comments (
  id bigint generated always as identity primary key,
  person_id uuid not null references cd_people on delete cascade,
  item_id text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists cd_genres (
  person_id uuid not null references cd_people on delete cascade,
  item_id text not null,
  genre text not null,
  primary key (person_id, item_id)
);

alter table cd_settings enable row level security;
alter table cd_people enable row level security;
alter table cd_sessions enable row level security;
alter table cd_items enable row level security;
alter table cd_lists enable row level security;
alter table cd_reactions enable row level security;
alter table cd_comments enable row level security;
alter table cd_genres enable row level security;
revoke all on cd_settings, cd_people, cd_sessions, cd_items, cd_lists, cd_reactions, cd_comments, cd_genres
  from anon, authenticated;

-- Internal: start a session and return its token. Only a hash of the token is kept.
create or replace function cd_start_session(p uuid) returns text
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare t text := encode(gen_random_bytes(24), 'hex');
begin
  insert into cd_sessions (token_hash, person_id) values (encode(digest(t, 'sha256'), 'hex'), p);
  return t;
end $$;

-- 1. Everything the app shows. No PINs, tokens or crew code.
create or replace function cd_state() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color) order by created_at) from cd_people), '[]'),
    'items', coalesce((select jsonb_object_agg(id, data) from cd_items), '{}'),
    'lists', coalesce((select jsonb_agg(jsonb_build_object('person', person_id, 'key', key, 'title', title, 'entries', entries, 'at', updated_at)) from cd_lists), '[]'),
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('person', person_id, 'item', item_id, 'kind', kind)) from cd_reactions), '[]'),
    'comments', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'person', person_id, 'item', item_id, 'body', body, 'at', created_at) order by id) from cd_comments), '[]'),
    'genres', coalesce((select jsonb_agg(jsonb_build_object('person', person_id, 'item', item_id, 'genre', genre)) from cd_genres), '[]')
  );
$$;

-- 2. Make a new avatar. Needs the crew code, so strangers can't join.
create or replace function cd_join(p_name text, p_color text, p_pin text, p_crew text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid; v_name text := btrim(p_name);
begin
  if lower(btrim(coalesce(p_crew, ''))) <> (select lower(crew_code) from cd_settings) then
    perform pg_sleep(1);
    return jsonb_build_object('error', 'That crew code isn''t right. Ask whoever sent you the link.');
  end if;
  if v_name is null or char_length(v_name) not between 1 and 20 then
    return jsonb_build_object('error', 'Pick a name up to 20 characters long.');
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('error', 'Your PIN needs to be 4 digits.');
  end if;
  if p_color is null or p_color !~ '^#[0-9A-Fa-f]{6}$' then
    return jsonb_build_object('error', 'Pick a color.');
  end if;
  begin
    insert into cd_people (name, color, pin_hash)
      values (v_name, p_color, crypt(p_pin, gen_salt('bf', 8))) returning id into v_id;
  exception when unique_violation then
    return jsonb_build_object('error', 'Someone already has that name.');
  end;
  return jsonb_build_object('id', v_id, 'token', cd_start_session(v_id));
end $$;

-- 3. Sign back in on another device. Five wrong PINs locks that avatar for 15 minutes.
create or replace function cd_login(p_person uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v cd_people;
begin
  select * into v from cd_people where id = p_person for update;
  if not found then return jsonb_build_object('error', 'That avatar doesn''t exist any more.'); end if;
  if v.locked_until > now() then
    return jsonb_build_object('error', 'Too many wrong PINs. Try again in 15 minutes.');
  end if;
  if p_pin is null or v.pin_hash <> crypt(p_pin, v.pin_hash) then
    update cd_people set
      fails = case when fails >= 4 then 0 else fails + 1 end,
      locked_until = case when fails >= 4 then now() + interval '15 minutes' end
      where id = v.id;
    return jsonb_build_object('error', 'Wrong PIN.');
  end if;
  update cd_people set fails = 0, locked_until = null where id = v.id;
  return jsonb_build_object('id', v.id, 'token', cd_start_session(v.id));
end $$;

-- 4. Every change someone makes. The token decides whose data it touches.
create or replace function cd_act(p_token text, p_action text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare me uuid; it jsonb;
begin
  select person_id into me from cd_sessions where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if me is null then return jsonb_build_object('error', 'Please sign in again.', 'signedOut', true); end if;
  if pg_column_size(p) > 600000 then return jsonb_build_object('error', 'That list is too big to save.'); end if;

  if p_action = 'list' then
    if jsonb_typeof(p->'entries') is distinct from 'array' or jsonb_array_length(p->'entries') not between 1 and 500
       or jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') > 500
       or char_length(p->>'key') not between 4 and 300 or p->>'title' is null then
      return jsonb_build_object('error', 'That list couldn''t be saved.');
    end if;
    -- The first version of an item wins, so nobody can rewrite one that others have ranked.
    for it in select * from jsonb_array_elements(p->'items') loop
      if char_length(it->>'id') between 3 and 300 and pg_column_size(it) < 4000 then
        insert into cd_items (id, data) values (it->>'id', it) on conflict do nothing;
      end if;
    end loop;
    insert into cd_lists (person_id, key, title, entries)
      values (me, p->>'key', left(p->>'title', 200), p->'entries')
      on conflict (person_id, key) do update set title = excluded.title, entries = excluded.entries, updated_at = now();
  elsif p_action = 'dropList' then
    delete from cd_lists where person_id = me and key = p->>'key';
  elsif p_action = 'react' then
    delete from cd_reactions where person_id = me and item_id = p->>'item';
    if p->>'kind' in ('deserved', 'robbery') and exists (select 1 from cd_items where id = p->>'item') then
      insert into cd_reactions values (me, p->>'item', p->>'kind');
    end if;
  elsif p_action = 'comment' then
    if char_length(btrim(coalesce(p->>'body', ''))) not between 1 and 500 or not exists (select 1 from cd_items where id = p->>'item') then
      return jsonb_build_object('error', 'Comments can be up to 500 characters.');
    end if;
    insert into cd_comments (person_id, item_id, body) values (me, p->>'item', btrim(p->>'body'));
  elsif p_action = 'dropComment' then
    delete from cd_comments where person_id = me and id = (p->>'id')::bigint;
  elsif p_action = 'genre' then
    if char_length(btrim(coalesce(p->>'genre', ''))) not between 1 and 40 or char_length(p->>'item') not between 3 and 300 then
      return jsonb_build_object('error', 'Genres can be up to 40 characters.');
    end if;
    insert into cd_genres values (me, p->>'item', btrim(p->>'genre'))
      on conflict (person_id, item_id) do update set genre = excluded.genre;
  elsif p_action = 'signOut' then
    delete from cd_sessions where token_hash = encode(digest(p_token, 'sha256'), 'hex');
  else
    return jsonb_build_object('error', 'Unknown action.');
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function cd_start_session(uuid) from public, anon, authenticated;
revoke all on function cd_state(), cd_join(text, text, text, text), cd_login(uuid, text), cd_act(text, text, jsonb) from public;
grant execute on function cd_state(), cd_join(text, text, text, text), cd_login(uuid, text), cd_act(text, text, jsonb) to anon, authenticated;

-- Shows your crew code when the script finishes.
select crew_code as "Your crew code" from cd_settings;
