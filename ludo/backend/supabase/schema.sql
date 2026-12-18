-- Ludo Adda backend for Supabase (free tier).
-- Run this whole file once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- It is safe to run again after an update: it only adds what is missing and replaces functions.
--
-- Coins are virtual. They are never paid out, can't be sent to other players and
-- can't be bet on a game. Every coin change goes through a function below and is
-- written to coin_tx, so the admin panel can see where each coin came from.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  code text unique not null,                       -- friend code, 6 letters/digits
  name text not null default 'খেলোয়াড়',
  avatar text not null default '🐯',
  coins bigint not null default 0 check (coins >= 0),
  xp int not null default 0,
  played int not null default 0,
  won int not null default 0,
  daily_last date,
  daily_streak int not null default 0,
  ad_day date,
  ad_count int not null default 0,
  ad_last timestamptz,
  game_day date,
  game_count int not null default 0,
  last_game timestamptz,
  last_seen timestamptz not null default now(),
  banned boolean not null default false,
  platform text,
  push_token text,
  created_at timestamptz not null default now()
);

create table if not exists public.coin_tx (
  id bigserial primary key,
  user_id uuid not null references public.profiles on delete cascade,
  delta bigint not null,
  balance bigint not null,
  reason text not null,          -- start, daily, game, ad, purchase, admin, event
  ref text,
  created_at timestamptz not null default now()
);
create index if not exists coin_tx_user on public.coin_tx (user_id, created_at desc);

create table if not exists public.app_config (
  key text primary key,
  value jsonb not null,
  note text
);

create table if not exists public.events (
  id bigserial primary key,
  title text not null,
  body text not null default '',
  emoji text not null default '🎉',
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '7 days',
  coin_multiplier numeric not null default 1 check (coin_multiplier between 1 and 5),
  daily_bonus_extra int not null default 0 check (daily_bonus_extra between 0 and 1000),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.offers (
  id bigserial primary key,
  product_id text not null,      -- the in-app product id in Google Play Console
  title text not null,
  coins int not null check (coins > 0),
  bonus int not null default 0 check (bonus >= 0),
  badge text not null default '',
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.purchases (
  order_id text primary key,
  user_id uuid not null references public.profiles on delete cascade,
  product_id text not null,
  coins int not null,
  purchase_token text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.friendships (
  id bigserial primary key,
  requester uuid not null references public.profiles on delete cascade,
  addressee uuid not null references public.profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  check (requester <> addressee)
);
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));

create table if not exists public.notifications (
  id bigserial primary key,
  user_id uuid references public.profiles on delete cascade,   -- null = everyone
  from_user uuid references public.profiles on delete set null,
  kind text not null default 'admin' check (kind in ('admin', 'invite', 'friend', 'reward', 'event', 'offer')),
  title text not null,
  body text not null default '',
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on public.notifications (user_id, created_at desc);

create table if not exists public.rooms (
  code text primary key,
  host uuid not null references public.profiles on delete cascade,
  mode text not null default '1v1',
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'ended')),
  players jsonb not null default '[]',   -- [{uid, name, avatar, color, kind}]
  state jsonb,                           -- live board, sent by the host while playing
  closed boolean not null default false,
  close_reason text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.rooms add column if not exists entry int not null default 0;   -- coins each player puts in (0 = free table)

-- entry coins held while a table game runs; the winner side gets the pot minus the admin fee
create table if not exists public.stakes (
  room text not null,            -- room code and the game's start time, e.g. AB12C:1766062800 (a rematch is a new table)
  user_id uuid not null references public.profiles on delete cascade,
  entry int not null check (entry > 0),
  team int not null,
  status text not null default 'held' check (status in ('held', 'won', 'lost', 'refunded')),
  report int,                    -- the winning team this player's app saw
  reported_at timestamptz,
  paid int not null default 0,   -- coins paid back to this player
  fee int not null default 0,    -- admin fee kept from this table (on one row per table)
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  primary key (room, user_id)
);
create index if not exists stakes_open on public.stakes (status, created_at) where status = 'held';

create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

-- default numbers; change them in the admin panel (Settings tab)
insert into public.app_config (key, value, note) values
  ('start_coins', '500', 'নতুন খেলোয়াড়ের শুরুর কয়েন'),
  ('daily_base', '50', 'ডেইলি বোনাস, প্রথম দিন'),
  ('daily_step', '10', 'টানা প্রতিদিন যত বাড়বে'),
  ('daily_max', '150', 'ডেইলি বোনাস সর্বোচ্চ'),
  ('play_coins', '10', 'প্রতি খেলা শেষ করলে'),
  ('win_coins', '40', 'জিতলে বাড়তি'),
  ('capture_coins', '5', 'প্রতি গুটি কাটলে'),
  ('home_coins', '2', 'প্রতি গুটি ঘরে তুললে'),
  ('offline_factor', '0.5', 'AI বা এক ফোনের খেলায় কয়েনের ভাগ'),
  ('games_per_day', '40', 'দিনে সর্বোচ্চ কত খেলায় কয়েন'),
  ('min_online_sec', '120', 'অনলাইন খেলা অন্তত কত সেকেন্ড চললে কয়েন'),
  ('ad_coins', '30', 'বিজ্ঞাপন দেখলে কয়েন'),
  ('ads_per_day', '10', 'দিনে সর্বোচ্চ কয়টা বিজ্ঞাপনে কয়েন'),
  ('ad_gap_sec', '30', 'দুই বিজ্ঞাপনের মাঝে কমপক্ষে'),
  ('interstitial_every', '3', 'কয়টা খেলা পর পর পুরো-পর্দার বিজ্ঞাপন (০ = বন্ধ)'),
  ('ads_enabled', 'true', 'অ্যাপে বিজ্ঞাপন চালু'),
  ('shop_enabled', 'true', 'অ্যাপে কয়েন কেনা চালু'),
  ('turn_seconds', '30', 'অনলাইনে প্রতি চালের সময় (সেকেন্ড, ১০ থেকে ১২০)'),
  ('rejoin_seconds', '60', 'অনলাইনে বেরিয়ে গেলে ফেরার সময় (সেকেন্ড, ১০ থেকে ৬০০); না ফিরলে অন্যরা জেতে'),
  ('ai_players', '[]', 'AI খেলোয়াড়দের তালিকা (অ্যাডমিনের AI ট্যাব থেকে বদলাও)'),
  ('ai_mode_enabled', 'true', 'হোমে "AI-এর সাথে" খেলা চালু'),
  ('local_mode_enabled', 'true', 'হোমে "এক ফোনে সবাই" খেলা চালু'),
  ('ai_players_enabled', 'true', 'কম্পিউটার (AI) খেলোয়াড় চালু: বন্ধ করলে কোনো খেলায় AI বসে না'),
  ('coins_online_only', 'true', 'কয়েন শুধু অনলাইনে মানুষের সাথে খেলায় (AI বা এক ফোনের খেলায় কয়েন নেই)'),
  ('stakes_enabled', 'true', 'কয়েনের টেবিল চালু: অনলাইনে খেলোয়াড় নিজে প্রবেশ ফি বেছে খেলে'),
  ('stake_min', '10', 'টেবিলের সবচেয়ে কম প্রবেশ ফি (কয়েন)'),
  ('stake_max', '5000', 'টেবিলের সবচেয়ে বেশি প্রবেশ ফি (কয়েন)'),
  ('stake_fee_pct', '10', 'অ্যাডমিন ফি: প্রতিটা টেবিলের মোট কয়েনের কত % কেটে রাখা হবে (০ থেকে ৫০)')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- helpers
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create or replace function public.cfg(k text) returns jsonb
language sql stable security definer set search_path = public as $$
  select value from public.app_config where key = k;
$$;
create or replace function public.cfgn(k text, d numeric) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::numeric from public.app_config where key = k), d);
$$;

create or replace function public.cfgb(k text, d boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (value #>> '{}')::boolean from public.app_config where key = k and jsonb_typeof(value) = 'boolean'), d);
$$;

create or replace function public.today_bd() returns date
language sql stable as $$ select (now() at time zone 'Asia/Dhaka')::date; $$;

-- the best running event (highest multiplier), or nulls
create or replace function public.event_now(out multiplier numeric, out daily_extra int, out title text)
language sql stable security definer set search_path = public as $$
  select coalesce(max(coin_multiplier), 1), coalesce(max(daily_bonus_extra), 0), (array_agg(title order by coin_multiplier desc))[1]
  from public.events where active and now() between starts_at and ends_at;
$$;

-- every coin change goes through here
create or replace function public.add_coins(p_user uuid, p_delta bigint, p_reason text, p_ref text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare bal bigint;
begin
  update public.profiles set coins = greatest(0, coins + p_delta) where id = p_user returning coins into bal;
  if bal is null then raise exception 'no profile'; end if;
  insert into public.coin_tx (user_id, delta, balance, reason, ref) values (p_user, p_delta, bal, p_reason, p_ref);
  return bal;
end $$;

create or replace function public.me_checked() returns public.profiles
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from public.profiles where id = auth.uid() for update;
  if p.id is null then raise exception 'no profile'; end if;
  if p.banned then raise exception 'banned'; end if;
  return p;
end $$;

create or replace function public.profile_json(p public.profiles) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'avatar', p.avatar, 'coins', p.coins, 'xp', p.xp,
    'played', p.played, 'won', p.won, 'daily_last', p.daily_last, 'daily_streak', p.daily_streak, 'banned', p.banned,
    'daily_ready', p.daily_last is distinct from public.today_bd());
$$;

-- ---------------------------------------------------------------- player functions
create or replace function public.ensure_profile(p_name text default null, p_avatar text default null, p_platform text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; c text; tries int := 0;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into p from public.profiles where id = auth.uid();
  if p.id is null then
    loop
      c := upper(substr(translate(encode(gen_random_bytes(8), 'base64'), '+/=0O1IL', ''), 1, 6));
      exit when length(c) = 6 and not exists (select 1 from public.profiles where code = c);
      tries := tries + 1; if tries > 20 then raise exception 'code'; end if;
    end loop;
    insert into public.profiles (id, code, name, avatar, platform)
      values (auth.uid(), c, coalesce(nullif(left(trim(p_name), 16), ''), 'খেলোয়াড়'), coalesce(nullif(left(p_avatar, 8), ''), '🐯'), left(p_platform, 12))
      returning * into p;
    perform public.add_coins(p.id, public.cfgn('start_coins', 500)::bigint, 'start');
    select * into p from public.profiles where id = p.id;
  else
    update public.profiles set last_seen = now(),
      name = coalesce(nullif(left(trim(p_name), 16), ''), name),
      avatar = coalesce(nullif(left(p_avatar, 8), ''), avatar),
      platform = coalesce(left(p_platform, 12), platform)
      where id = p.id returning * into p;
  end if;
  return public.profile_json(p);
end $$;

create or replace function public.heartbeat() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  update public.profiles set last_seen = now() where id = auth.uid() returning * into p;
  return public.profile_json(p);
end $$;

create or replace function public.set_push_token(p_token text) returns void
language sql security definer set search_path = public as $$
  update public.profiles set push_token = nullif(left(p_token, 400), '') where id = auth.uid();
$$;

create or replace function public.claim_daily() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; streak int; reward int; ev record; bal bigint;
begin
  p := public.me_checked();
  if p.daily_last = public.today_bd() then return jsonb_build_object('ok', false, 'reason', 'already', 'coins', p.coins); end if;
  streak := case when p.daily_last = public.today_bd() - 1 then p.daily_streak + 1 else 1 end;
  select * into ev from public.event_now();
  reward := least(public.cfgn('daily_base', 50) + (streak - 1) * public.cfgn('daily_step', 10), public.cfgn('daily_max', 150))::int + ev.daily_extra;
  update public.profiles set daily_last = public.today_bd(), daily_streak = streak where id = p.id;
  bal := public.add_coins(p.id, reward, 'daily', 'day ' || streak);
  return jsonb_build_object('ok', true, 'reward', reward, 'streak', streak, 'coins', bal);
end $$;

-- A finished game. Ludo here runs player-to-player, so the server can't watch the
-- dice; it limits what a report can earn instead: capped numbers, a daily cap, a
-- minimum gap between games, and online wins only from a room that really ran.
create or replace function public.report_game(p_room text, p_mode text, p_won boolean, p_captures int, p_homes int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; r public.rooms; base numeric; reward int; gain_xp int; ev record; bal bigint; online boolean := p_mode = 'online'; day_count int; pays boolean;
begin
  p := public.me_checked();
  day_count := case when p.game_day = public.today_bd() then p.game_count else 0 end;
  if online then
    select * into r from public.rooms where code = upper(p_room);
    if r.code is null or r.started_at is null or now() - r.started_at < make_interval(secs => public.cfgn('min_online_sec', 120))
       or not (r.players @> jsonb_build_array(jsonb_build_object('uid', p.id::text)))
       or jsonb_array_length(coalesce(r.players, '[]'::jsonb)) < 2 then
      online := false;  -- not a game against real people: paid like an offline one
    end if;
  end if;
  -- with coins_online_only on, AI and one-phone games earn no coins and don't use up the daily game limit
  pays := online or not public.cfgb('coins_online_only', true);
  if pays and p.last_game is not null and now() - p.last_game < interval '45 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'too_fast', 'coins', p.coins);
  end if;
  select * into ev from public.event_now();
  base := public.cfgn('play_coins', 10)
        + case when p_won then public.cfgn('win_coins', 40) else 0 end
        + least(greatest(coalesce(p_captures, 0), 0), 12) * public.cfgn('capture_coins', 5)
        + least(greatest(coalesce(p_homes, 0), 0), 8) * public.cfgn('home_coins', 2);
  if not pays then base := 0; elsif not online then base := base * public.cfgn('offline_factor', 0.5); end if;
  reward := case when not pays or day_count >= public.cfgn('games_per_day', 40) then 0 else round(base * ev.multiplier)::int end;
  gain_xp := 20 + case when p_won then 50 else 0 end + least(greatest(coalesce(p_captures, 0), 0), 12) * 5;
  update public.profiles set played = played + 1, won = won + (case when p_won then 1 else 0 end), xp = profiles.xp + gain_xp,
    last_game = case when pays then now() else profiles.last_game end, game_day = public.today_bd(), game_count = day_count + (case when pays then 1 else 0 end) where id = p.id;
  bal := case when reward > 0 then public.add_coins(p.id, reward, 'game', p_mode || coalesce(':' || upper(p_room), '')) else p.coins end;
  return jsonb_build_object('ok', true, 'reward', reward, 'xp', gain_xp, 'coins', bal, 'online', online, 'pays', pays, 'capped', pays and day_count >= public.cfgn('games_per_day', 40), 'event', ev.title);
end $$;

-- ---------------------------------------------------------------- coin tables
-- Coins are only for fun inside the game: they can't be cashed out, sold or sent to another player.
create or replace function public.stake_hold(p_room text, p_entry int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; r public.rooms; me jsonb; my_team int; humans int; bal bigint; k text;
begin
  p := public.me_checked();
  if not public.cfgb('stakes_enabled', true) then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  select * into r from public.rooms where code = upper(p_room);
  if r.code is null or r.status <> 'playing' or r.closed then return jsonb_build_object('ok', false, 'reason', 'no_room'); end if;
  if r.entry <= 0 or r.entry <> p_entry then return jsonb_build_object('ok', false, 'reason', 'entry'); end if;
  if r.entry < public.cfgn('stake_min', 10) or r.entry > public.cfgn('stake_max', 5000) then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  k := r.code || ':' || floor(extract(epoch from r.started_at))::bigint;
  if exists (select 1 from public.stakes where room = k and user_id = p.id) then return jsonb_build_object('ok', true, 'coins', p.coins, 'already', true); end if;
  select x into me from jsonb_array_elements(r.players) x where x->>'uid' = p.id::text and x->>'kind' = 'human' limit 1;
  if me is null then return jsonb_build_object('ok', false, 'reason', 'not_in_room'); end if;
  select count(*) into humans from jsonb_array_elements(r.players) x where x->>'kind' = 'human' and coalesce(x->>'uid', '') <> '';
  if humans < 2 or exists (select 1 from jsonb_array_elements(r.players) x where x->>'kind' = 'bot') then
    return jsonb_build_object('ok', false, 'reason', 'people_only');
  end if;
  if now() - r.started_at > interval '3 minutes' then return jsonb_build_object('ok', false, 'reason', 'late'); end if;
  my_team := (r.state->'teams'->>(me->>'color'))::int;   -- the board the host uploads says which side each colour is on
  if my_team is null then return jsonb_build_object('ok', false, 'reason', 'no_state'); end if;
  if p.coins < r.entry then return jsonb_build_object('ok', false, 'reason', 'coins', 'coins', p.coins); end if;
  insert into public.stakes (room, user_id, entry, team) values (k, p.id, r.entry, my_team);
  bal := public.add_coins(p.id, -r.entry, 'table', k);
  return jsonb_build_object('ok', true, 'coins', bal);
end $$;

-- pays a table out once the players' apps agree on the winner; on any disagreement everyone gets their entry back
create or replace function public.stake_settle(p_room text, p_force boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare n int; nrep int; kinds int; win int; pot int; v_fee int; winners int; share int; rest int; st record; r public.rooms; first_rep timestamptz;
begin
  select count(*), count(report), count(distinct report), min(report), coalesce(sum(entry), 0), min(reported_at)
    into n, nrep, kinds, win, pot, first_rep from public.stakes where room = p_room and status = 'held';
  if n = 0 then return; end if;
  select * into r from public.rooms where code = split_part(p_room, ':', 1)
    and p_room = code || ':' || floor(extract(epoch from started_at))::bigint;
  if kinds > 1 or (r.code is not null and r.state->>'phase' = 'over' and nrep > 0 and (r.state->>'winnerTeam')::int <> win) then
    for st in select * from public.stakes where room = p_room and status = 'held' for update loop
      perform public.add_coins(st.user_id, st.entry, 'table_refund', p_room);
      update public.stakes set status = 'refunded', paid = st.entry, settled_at = now() where room = p_room and user_id = st.user_id;
    end loop;
    return;
  end if;
  if nrep = 0 then
    if p_force then   -- nobody reported for hours: give everyone their entry back
      for st in select * from public.stakes where room = p_room and status = 'held' for update loop
        perform public.add_coins(st.user_id, st.entry, 'table_refund', p_room);
        update public.stakes set status = 'refunded', paid = st.entry, settled_at = now() where room = p_room and user_id = st.user_id;
      end loop;
    end if;
    return;
  end if;
  -- wait for everyone, or two minutes after the first report (a player who left doesn't hold up the table)
  if nrep < n and now() - first_rep < interval '2 minutes' and not p_force then return; end if;
  select count(*) into winners from public.stakes where room = p_room and status = 'held' and team = win;
  if winners = 0 then
    for st in select * from public.stakes where room = p_room and status = 'held' for update loop
      perform public.add_coins(st.user_id, st.entry, 'table_refund', p_room);
      update public.stakes set status = 'refunded', paid = st.entry, settled_at = now() where room = p_room and user_id = st.user_id;
    end loop;
    return;
  end if;
  v_fee := floor(pot * least(greatest(public.cfgn('stake_fee_pct', 10), 0), 50) / 100.0);
  share := (pot - v_fee) / winners;
  rest := (pot - v_fee) - share * winners;   -- an odd coin left over goes to the fee
  v_fee := v_fee + rest;
  for st in select * from public.stakes where room = p_room and status = 'held' order by user_id for update loop
    if st.team = win then
      perform public.add_coins(st.user_id, share, 'table_win', p_room);
      update public.stakes set status = 'won', paid = share, settled_at = now() where room = p_room and user_id = st.user_id;
    else
      update public.stakes set status = 'lost', paid = 0, settled_at = now() where room = p_room and user_id = st.user_id;
    end if;
  end loop;
  update public.stakes set fee = v_fee
    where room = p_room and user_id = (select user_id from public.stakes where room = p_room order by user_id limit 1);
end $$;

create or replace function public.stake_sweep() returns void
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  for x in select room from public.stakes where status = 'held' group by room
           having min(reported_at) < now() - interval '2 minutes' or min(created_at) < now() - interval '3 hours' limit 20 loop
    perform public.stake_settle(x.room, (select min(created_at) < now() - interval '3 hours' from public.stakes where room = x.room and status = 'held'));
  end loop;
end $$;

create or replace function public.stake_report(p_room text, p_winner int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; st public.stakes; bal bigint;
begin
  p := public.me_checked();
  -- this player's latest table in the room
  select * into st from public.stakes where split_part(room, ':', 1) = upper(p_room) and user_id = p.id order by created_at desc limit 1;
  if st.room is not null then
    update public.stakes set report = p_winner, reported_at = now()
      where room = st.room and user_id = p.id and status = 'held' and report is null;
    perform public.stake_settle(st.room);
  end if;
  perform public.stake_sweep();
  select * into st from public.stakes where room = st.room and user_id = p.id;
  select coins into bal from public.profiles where id = p.id;
  if st.room is null then return jsonb_build_object('ok', false, 'reason', 'no_stake', 'coins', bal); end if;
  return jsonb_build_object('ok', true, 'status', st.status, 'entry', st.entry, 'paid', st.paid, 'coins', bal);
end $$;

create or replace function public.claim_ad_reward() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; n int; reward int; bal bigint;
begin
  p := public.me_checked();
  n := case when p.ad_day = public.today_bd() then p.ad_count else 0 end;
  if n >= public.cfgn('ads_per_day', 10) then return jsonb_build_object('ok', false, 'reason', 'limit', 'coins', p.coins); end if;
  if p.ad_last is not null and now() - p.ad_last < make_interval(secs => public.cfgn('ad_gap_sec', 30)) then
    return jsonb_build_object('ok', false, 'reason', 'too_fast', 'coins', p.coins);
  end if;
  reward := public.cfgn('ad_coins', 30)::int;
  update public.profiles set ad_day = public.today_bd(), ad_count = n + 1, ad_last = now() where id = p.id;
  bal := public.add_coins(p.id, reward, 'ad');
  return jsonb_build_object('ok', true, 'reward', reward, 'coins', bal, 'left', public.cfgn('ads_per_day', 10) - n - 1);
end $$;

-- called only by the verify-purchase Edge Function (service role), after Google confirmed the purchase
create or replace function public.credit_purchase(p_user uuid, p_order text, p_product text, p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.offers; total int; bal bigint;
begin
  if exists (select 1 from public.purchases where order_id = p_order) then
    return jsonb_build_object('ok', true, 'duplicate', true, 'coins', (select coins from public.profiles where id = p_user));
  end if;
  select * into o from public.offers where product_id = p_product order by active desc, sort, id limit 1;   -- a pack switched off after it was paid for still pays
  if o.id is null then raise exception 'unknown product %', p_product; end if;
  total := o.coins + o.bonus;
  insert into public.purchases (order_id, user_id, product_id, coins, purchase_token) values (p_order, p_user, p_product, total, p_token);
  bal := public.add_coins(p_user, total, 'purchase', p_order);
  insert into public.notifications (user_id, kind, title, body) values (p_user, 'reward', 'কয়েন যোগ হয়েছে', total || ' কয়েন তোমার একাউন্টে যোগ হয়েছে।');
  return jsonb_build_object('ok', true, 'added', total, 'coins', bal);
end $$;

-- what the game needs on start: settings, running events and offers
create or replace function public.get_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'config', (select jsonb_object_agg(key, value) from public.app_config),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.starts_at) from public.events e where e.active and now() between e.starts_at and e.ends_at), '[]'),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('product_id', o.product_id, 'title', o.title, 'coins', o.coins, 'bonus', o.bonus, 'badge', o.badge, 'ends_at', o.ends_at) order by o.sort, o.id)
                        from public.offers o where o.active and now() >= o.starts_at and (o.ends_at is null or now() < o.ends_at)), '[]'));
$$;

-- ---------------------------------------------------------------- friends
create or replace function public.send_friend_request(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; other public.profiles; f public.friendships;
begin
  p := public.me_checked();
  select * into other from public.profiles where code = upper(trim(p_code));
  if other.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if other.id = p.id then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  select * into f from public.friendships where least(requester, addressee) = least(p.id, other.id) and greatest(requester, addressee) = greatest(p.id, other.id);
  if f.id is not null then
    if f.status = 'pending' and f.addressee = p.id then
      update public.friendships set status = 'accepted' where id = f.id;
      return jsonb_build_object('ok', true, 'accepted', true, 'name', other.name);
    end if;
    return jsonb_build_object('ok', false, 'reason', case when f.status = 'accepted' then 'already' else 'pending' end, 'name', other.name);
  end if;
  if (select count(*) from public.friendships where requester = p.id and created_at > now() - interval '1 day') >= 50 then
    return jsonb_build_object('ok', false, 'reason', 'limit');
  end if;
  insert into public.friendships (requester, addressee) values (p.id, other.id);
  insert into public.notifications (user_id, from_user, kind, title, body, data)
    values (other.id, p.id, 'friend', 'বন্ধুত্বের অনুরোধ', p.name || ' তোমাকে বন্ধু হিসেবে যোগ করতে চায়।', jsonb_build_object('code', p.code));
  return jsonb_build_object('ok', true, 'name', other.name);
end $$;

create or replace function public.respond_friend(p_other uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  p := public.me_checked();
  if p_accept then
    update public.friendships set status = 'accepted' where requester = p_other and addressee = p.id and status = 'pending';
  else
    delete from public.friendships where least(requester, addressee) = least(p.id, p_other) and greatest(requester, addressee) = greatest(p.id, p_other);
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.list_friends() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'avatar', o.avatar, 'code', o.code, 'status', f.status,
           'incoming', f.status = 'pending' and f.addressee = auth.uid(),
           'online', o.last_seen > now() - interval '2 minutes', 'last_seen', o.last_seen)
         order by (f.status = 'pending' and f.addressee = auth.uid()) desc, o.last_seen desc), '[]')
  from public.friendships f
  join public.profiles o on o.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee);
$$;

create or replace function public.invite_friend(p_friend uuid, p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  p := public.me_checked();
  if not exists (select 1 from public.friendships where status = 'accepted' and least(requester, addressee) = least(p.id, p_friend) and greatest(requester, addressee) = greatest(p.id, p_friend)) then
    return jsonb_build_object('ok', false, 'reason', 'not_friend');
  end if;
  if exists (select 1 from public.notifications where from_user = p.id and user_id = p_friend and kind = 'invite' and created_at > now() - interval '20 seconds') then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  insert into public.notifications (user_id, from_user, kind, title, body, data)
    values (p_friend, p.id, 'invite', p.name || ' খেলতে ডাকছে', 'রুম ' || upper(left(p_room, 5)) || '-এ যোগ দাও', jsonb_build_object('room', upper(left(p_room, 5)), 'avatar', p.avatar));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- rooms (live games)
-- The host's game keeps its room row up to date. The server, not the host, sets
-- when the game started, and only an admin can close or reopen a room.
create or replace function public.rooms_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.closed := false; new.close_reason := null;
    new.started_at := case when new.status = 'playing' then now() end;
  else
    if not public.is_admin() then new.closed := old.closed; new.close_reason := old.close_reason; new.host := old.host; new.code := old.code; end if;
    if new.status = 'playing' and (old.status <> 'playing' or old.started_at is null) then new.started_at := now();
    elsif new.status <> 'playing' and new.status <> 'ended' then new.started_at := null;
    else new.started_at := old.started_at; end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists rooms_guard on public.rooms;
create trigger rooms_guard before insert or update on public.rooms for each row execute function public.rooms_guard();

drop function if exists public.room_sync(text, text, text, jsonb, jsonb);
create or replace function public.room_sync(p_code text, p_mode text, p_status text, p_players jsonb, p_state jsonb, p_entry int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; r public.rooms;
begin
  p := public.me_checked();
  select * into r from public.rooms where code = upper(p_code);
  if r.code is not null and r.host <> p.id then
    if r.updated_at > now() - interval '10 minutes' then return jsonb_build_object('ok', false, 'reason', 'taken'); end if;
    delete from public.rooms where code = r.code;  -- an old room with the same code
    r := null;
  end if;
  if r.code is null then
    insert into public.rooms (code, host, mode, status, players, state, entry) values (upper(p_code), p.id, p_mode, p_status, coalesce(p_players, '[]'), p_state, greatest(coalesce(p_entry, 0), 0)) returning * into r;
  else
    -- the entry can't change once the game has started
    update public.rooms set mode = p_mode, status = p_status, players = coalesce(p_players, players), state = p_state,
      entry = case when r.status = 'lobby' then greatest(coalesce(p_entry, 0), 0) else r.entry end where code = r.code returning * into r;
  end if;
  return jsonb_build_object('ok', true, 'closed', r.closed, 'reason', r.close_reason);
end $$;

-- ---------------------------------------------------------------- admin
create or replace function public.admin_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin if not public.is_admin() then raise exception 'admins only'; end if; end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.rooms set status = 'ended' where status <> 'ended' and updated_at < now() - interval '15 minutes';
  return jsonb_build_object(
    'players', (select count(*) from public.profiles),
    'online', (select count(*) from public.profiles where last_seen > now() - interval '2 minutes'),
    'new_today', (select count(*) from public.profiles where (created_at at time zone 'Asia/Dhaka')::date = public.today_bd()),
    'rooms_live', (select count(*) from public.rooms where status <> 'ended'),
    'games_playing', (select count(*) from public.rooms where status = 'playing'),
    'coins_total', (select coalesce(sum(coins), 0) from public.profiles),
    'coins_today', (select coalesce(sum(delta), 0) from public.coin_tx where delta > 0 and (created_at at time zone 'Asia/Dhaka')::date = public.today_bd()),
    'purchases_today', (select count(*) from public.purchases where (created_at at time zone 'Asia/Dhaka')::date = public.today_bd()),
    'tables_today', (select count(distinct room) from public.stakes where (created_at at time zone 'Asia/Dhaka')::date = public.today_bd()),
    'fee_today', (select coalesce(sum(fee), 0) from public.stakes where (settled_at at time zone 'Asia/Dhaka')::date = public.today_bd()),
    'banned', (select count(*) from public.profiles where banned));
end $$;

create or replace function public.admin_adjust_coins(p_user uuid, p_delta bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return public.add_coins(p_user, p_delta, 'admin', left(coalesce(p_reason, ''), 120));
end $$;

create or replace function public.admin_ban(p_user uuid, p_banned boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.profiles set banned = p_banned where id = p_user;
  if p_banned then update public.rooms set closed = true, close_reason = 'এই খেলোয়াড়কে নিষেধ করা হয়েছে' where host = p_user and status <> 'ended'; end if;
end $$;

create or replace function public.admin_close_room(p_code text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.rooms set closed = true, close_reason = coalesce(nullif(left(p_reason, 120), ''), 'অ্যাডমিন রুমটা বন্ধ করেছে'), status = 'ended' where code = upper(p_code);
end $$;

create or replace function public.admin_notify(p_user uuid, p_title text, p_body text, p_kind text default 'admin') returns bigint
language plpgsql security definer set search_path = public as $$
declare nid bigint;
begin
  perform public.admin_check();
  insert into public.notifications (user_id, kind, title, body) values (p_user, coalesce(p_kind, 'admin'), left(p_title, 80), left(coalesce(p_body, ''), 400)) returning id into nid;
  return nid;
end $$;

-- ---------------------------------------------------------------- row level security
alter table public.profiles enable row level security;
alter table public.coin_tx enable row level security;
alter table public.app_config enable row level security;
alter table public.events enable row level security;
alter table public.offers enable row level security;
alter table public.purchases enable row level security;
alter table public.friendships enable row level security;
alter table public.notifications enable row level security;
alter table public.rooms enable row level security;
alter table public.admins enable row level security;
alter table public.stakes enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select using (id = auth.uid() or public.is_admin());
drop policy if exists "own coins" on public.coin_tx;
drop policy if exists "own stakes" on public.stakes;
create policy "own stakes" on public.stakes for select using (user_id = auth.uid() or public.is_admin());
create policy "own coins" on public.coin_tx for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "read config" on public.app_config;
create policy "read config" on public.app_config for select using (true);
drop policy if exists "admin config" on public.app_config;
create policy "admin config" on public.app_config for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "read events" on public.events;
create policy "read events" on public.events for select using (active or public.is_admin());
drop policy if exists "admin events" on public.events;
create policy "admin events" on public.events for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "read offers" on public.offers;
create policy "read offers" on public.offers for select using (active or public.is_admin());
drop policy if exists "admin offers" on public.offers;
create policy "admin offers" on public.offers for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "own purchases" on public.purchases;
create policy "own purchases" on public.purchases for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "own friendships" on public.friendships;
create policy "own friendships" on public.friendships for select using (auth.uid() in (requester, addressee) or public.is_admin());
drop policy if exists "my notifications" on public.notifications;
create policy "my notifications" on public.notifications for select using (user_id = auth.uid() or user_id is null or public.is_admin());
drop policy if exists "admin notifications" on public.notifications;
create policy "admin notifications" on public.notifications for delete using (public.is_admin());
drop policy if exists "rooms read" on public.rooms;
create policy "rooms read" on public.rooms for select using (host = auth.uid() or public.is_admin());
drop policy if exists "admins read" on public.admins;
create policy "admins read" on public.admins for select using (user_id = auth.uid());

-- only the functions above may change coins, friends, rooms and notifications
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.app_config, public.events, public.offers to authenticated;   -- RLS lets only admins through
grant delete on public.notifications to authenticated;                                                -- RLS: admins only
grant usage, select on all sequences in schema public to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.add_coins(uuid, bigint, text, text) from authenticated;
revoke execute on function public.stake_settle(text, boolean) from authenticated;
revoke execute on function public.stake_sweep() from authenticated;
revoke execute on function public.credit_purchase(uuid, text, text, text) from authenticated;
grant execute on function public.credit_purchase(uuid, text, text, text) to service_role;
grant execute on function public.add_coins(uuid, bigint, text, text) to service_role;
grant execute on function public.get_live() to anon;

-- live updates for notifications (players) and rooms (host and admin panel)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.rooms; exception when duplicate_object then null; end;
  end if;
end $$;
