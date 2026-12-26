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

-- pop-up cards shown in the app when it opens (several can run at once)
create table if not exists public.popups (
  id bigserial primary key,
  title text not null check (char_length(title) between 1 and 60),
  body text not null default '' check (char_length(body) <= 300),
  emoji text not null default '🎁' check (char_length(emoji) <= 8),
  image_url text not null default '' check (image_url = '' or image_url ~ '^https://[^\s"''<>]{4,500}$'),
  theme text not null default 'gold' check (theme in ('gold', 'purple', 'green', 'red', 'blue')),
  badge text not null default '' check (char_length(badge) <= 16),
  cta text not null default '' check (char_length(cta) <= 24),
  action text not null default 'shop' check (action in ('none', 'shop', 'online', 'ai', 'friends', 'daily')),
  product_id text not null default '' check (char_length(product_id) <= 100),
  show_mode text not null default 'daily' check (show_mode in ('once', 'daily', 'every')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

-- v26: each pack's price in taka, as set in the admin panel (Play Console's price is what the player pays)
alter table public.offers add column if not exists price_tk int not null default 0 check (price_tk >= 0);
-- the four starting packs, only when the shop has none yet
insert into public.offers (product_id, title, coins, bonus, badge, price_tk, sort)
select * from (values
  ('coins_100', 'ছোট থলি', 100, 0, '', 100, 1),
  ('coins_500', 'বড় থলি', 500, 25, '', 500, 2),
  ('coins_1000', 'কয়েনের বাক্স', 1000, 100, 'জনপ্রিয়', 1000, 3),
  ('coins_5000', 'রাজার খাজানা', 5000, 750, 'সেরা দাম', 5000, 4)) v(product_id, title, coins, bonus, badge, price_tk, sort)
where not exists (select 1 from public.offers);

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

-- one row per finished game a player reported (for the admin dashboard)
create table if not exists public.plays (
  id bigserial primary key,
  user_id uuid not null references public.profiles on delete cascade,
  online boolean not null default false,
  won boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists plays_time on public.plays (created_at);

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
  ('stake_fee_pct', '10', 'অ্যাডমিন ফি: প্রতিটা টেবিলের মোট কয়েনের কত % কেটে রাখা হবে (০ থেকে ৫০)'),
  ('popups_enabled', 'true', 'অ্যাপ খুললে অফার পপআপ দেখানো চালু'),
  ('popup_max', '5', 'একবারে সবচেয়ে বেশি কয়টা পপআপ দেখাবে (১ থেকে ১০)'),
  ('voice_enabled', 'true', 'অনলাইন রুমে ভয়েস চ্যাট চালু'),
  ('throws_enabled', 'true', 'খেলার সময় একে অপরের ছবিতে মজার জিনিস (ডিম, বোমা...) ছোড়া চালু')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- v29: stronger coins, country, admin log
alter table public.profiles add column if not exists country text check (country is null or country ~ '^[A-Z]{2}$');
alter table public.profiles add column if not exists lang text check (lang is null or lang ~ '^[a-z]{2}$');
create unique index if not exists purchases_token on public.purchases (purchase_token);

-- every coin change is a row in coin_tx; the ledger can't be edited afterwards
create or replace function public.coin_tx_lock() returns trigger
language plpgsql as $$
begin
  raise exception 'the coin ledger can''t be changed';
end $$;
drop trigger if exists coin_tx_lock on public.coin_tx;
create trigger coin_tx_lock before update on public.coin_tx for each row execute function public.coin_tx_lock();

-- a player's balance changes only through add_coins (which writes the ledger row)
create or replace function public.coins_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    if new.coins <> 0 and coalesce(current_setting('ludo.coin_ok', true), '') <> '1' then new.coins := 0; end if;
  elsif new.coins is distinct from old.coins and coalesce(current_setting('ludo.coin_ok', true), '') <> '1' then
    raise exception 'coins change only through the ledger';
  end if;
  return new;
end $$;
drop trigger if exists coins_guard on public.profiles;
create trigger coins_guard before insert or update on public.profiles for each row execute function public.coins_guard();

-- what each admin did, newest first in the admin panel
create table if not exists public.admin_log (
  id bigserial primary key,
  admin_id uuid,
  action text not null,          -- coins, ban, unban, close_room, notify, config
  target uuid,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists admin_log_time on public.admin_log (created_at desc);

-- simple rate limits: how often one player may call a function
create table if not exists public.rate_hits (
  user_id uuid not null,
  action text not null,
  at timestamptz not null default now()
);
create index if not exists rate_hits_idx on public.rate_hits (user_id, action, at desc);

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
declare cur bigint; d bigint := coalesce(p_delta, 0); bal bigint;
begin
  if abs(d) > 10000000 then raise exception 'coin change too large'; end if;
  select coins into cur from public.profiles where id = p_user for update;
  if cur is null then raise exception 'no profile'; end if;
  if cur + d < 0 then
    if p_reason = 'admin' then d := -cur;     -- an admin can take a player down to 0, not below
    else raise exception 'not enough coins'; end if;
  end if;
  perform set_config('ludo.coin_ok', '1', true);
  update public.profiles set coins = cur + d where id = p_user returning coins into bal;
  perform set_config('ludo.coin_ok', '', true);
  insert into public.coin_tx (user_id, delta, balance, reason, ref) values (p_user, d, bal, p_reason, p_ref);
  return bal;
end $$;

-- true while this player is under the limit; counts the call
create or replace function public.rate_ok(p_user uuid, p_action text, p_max int, p_window interval) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.rate_hits where user_id = p_user and action = p_action and at > now() - p_window) >= p_max then return false; end if;
  insert into public.rate_hits (user_id, action) values (p_user, p_action);
  if random() < 0.01 then delete from public.rate_hits where at < now() - interval '1 day'; end if;
  return true;
end $$;

create or replace function public.admin_note(p_action text, p_target uuid, p_detail jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.admin_log (admin_id, action, target, detail) values (auth.uid(), p_action, p_target, p_detail);
$$;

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
    'daily_ready', p.daily_last is distinct from public.today_bd(), 'country', p.country, 'lang', p.lang);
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
      c := upper(substr(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=0O1IL', ''), 1, 6));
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
    elsif r.state->>'phase' = 'over' and r.state ? 'winnerTeam' then
      -- the room's own board says who won; a player can't claim a win the board doesn't show
      select (r.state->'teams'->>(x->>'color'))::int = (r.state->>'winnerTeam')::int into p_won
        from jsonb_array_elements(r.players) x where x->>'uid' = p.id::text limit 1;
      p_won := coalesce(p_won, false);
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
  insert into public.plays (user_id, online, won) values (p.id, online, coalesce(p_won, false));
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
  perform pg_advisory_xact_lock(hashtext('stake:' || p_room));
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
  if p_winner is null or p_winner < 0 or p_winner > 3 then return jsonb_build_object('ok', false, 'reason', 'bad_winner', 'coins', p.coins); end if;
  if not public.rate_ok(p.id, 'stake_report', 30, interval '1 minute') then return jsonb_build_object('ok', false, 'reason', 'too_fast', 'coins', p.coins); end if;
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
  perform pg_advisory_xact_lock(hashtext('order:' || p_order));
  if exists (select 1 from public.purchases where order_id = p_order or purchase_token = p_token) then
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
    'offers', coalesce((select jsonb_agg(jsonb_build_object('product_id', o.product_id, 'title', o.title, 'coins', o.coins, 'bonus', o.bonus, 'badge', o.badge, 'tk', o.price_tk, 'ends_at', o.ends_at) order by o.sort, o.id)
                        from public.offers o where o.active and now() >= o.starts_at and (o.ends_at is null or now() < o.ends_at)), '[]'),
    'popups', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'body', p.body, 'emoji', p.emoji, 'image_url', p.image_url, 'theme', p.theme,
                          'badge', p.badge, 'cta', p.cta, 'action', p.action, 'product_id', p.product_id, 'show_mode', p.show_mode, 'ends_at', p.ends_at) order by p.sort, p.id)
                        from public.popups p where p.active and now() >= p.starts_at and (p.ends_at is null or now() < p.ends_at)), '[]'),
    -- v37: how many players have had the app open in the last 5 minutes (a real count)
    'online_now', (select count(*) from public.profiles x where x.last_seen > now() - interval '5 minutes' and not x.banned));
$$;

-- ---------------------------------------------------------------- friends
create or replace function public.send_friend_request(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; other public.profiles; f public.friendships;
begin
  p := public.me_checked();
  if not public.rate_ok(p.id, 'friend', 10, interval '1 minute') then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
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
declare bal bigint;
begin
  perform public.admin_check();
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'write a reason'; end if;
  if abs(p_delta) > 1000000 then raise exception 'too many coins at once'; end if;
  bal := public.add_coins(p_user, p_delta, 'admin', left(p_reason, 120));
  perform public.admin_note('coins', p_user, jsonb_build_object('delta', p_delta, 'reason', left(p_reason, 120), 'balance', bal));
  return bal;
end $$;

create or replace function public.admin_ban(p_user uuid, p_banned boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.profiles set banned = p_banned where id = p_user;
  perform public.admin_note(case when p_banned then 'ban' else 'unban' end, p_user, null);
  if p_banned then update public.rooms set closed = true, close_reason = 'এই খেলোয়াড়কে নিষেধ করা হয়েছে' where host = p_user and status <> 'ended'; end if;
end $$;

create or replace function public.admin_close_room(p_code text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.rooms set closed = true, close_reason = coalesce(nullif(left(p_reason, 120), ''), 'অ্যাডমিন রুমটা বন্ধ করেছে'), status = 'ended' where code = upper(p_code);
  perform public.admin_note('close_room', null, jsonb_build_object('room', upper(p_code), 'reason', left(p_reason, 120)));
end $$;

create or replace function public.admin_notify(p_user uuid, p_title text, p_body text, p_kind text default 'admin') returns bigint
language plpgsql security definer set search_path = public as $$
declare nid bigint;
begin
  perform public.admin_check();
  insert into public.notifications (user_id, kind, title, body) values (p_user, coalesce(p_kind, 'admin'), left(p_title, 80), left(coalesce(p_body, ''), 400)) returning id into nid;
  perform public.admin_note('notify', p_user, jsonb_build_object('title', left(p_title, 80)));
  return nid;
end $$;

-- price of a coin pack in taka: 1 coin = 1 taka, so coins_500 costs 500 (the bonus is free)
drop function if exists public.pack_tk(text, int);
create or replace function public.pack_tk(p_product text, p_coins int) returns int
language sql stable set search_path = public as $$
  select coalesce((select nullif(o.price_tk, 0) from public.offers o where o.product_id = p_product order by o.active desc, o.id limit 1),
                  nullif(regexp_replace(coalesce(p_product, ''), '\D', '', 'g'), '')::int, p_coins, 0)
$$;

create or replace function public.admin_dashboard(p_days int default 14) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d int := least(greatest(coalesce(p_days, 14), 7), 60); t date := public.today_bd(); res jsonb;
begin
  perform public.admin_check();
  update public.rooms set status = 'ended' where status <> 'ended' and updated_at < now() - interval '15 minutes';
  with days as (select (t - g)::date as dd from generate_series(d - 1, 0, -1) g),
  u as (select (created_at at time zone 'Asia/Dhaka')::date as dd, count(*) n from public.profiles group by 1),
  g as (select (created_at at time zone 'Asia/Dhaka')::date as dd, count(*) n, count(*) filter (where online) o from public.plays where created_at > now() - make_interval(days => d + 1) group by 1),
  pu as (select (created_at at time zone 'Asia/Dhaka')::date as dd, count(*) n, sum(public.pack_tk(product_id, coins)) tk from public.purchases where created_at > now() - make_interval(days => d + 1) group by 1),
  fe as (select (settled_at at time zone 'Asia/Dhaka')::date as dd, sum(fee) f from public.stakes where settled_at > now() - make_interval(days => d + 1) group by 1),
  co as (select (created_at at time zone 'Asia/Dhaka')::date as dd, sum(delta) filter (where delta > 0 and reason not in ('purchase', 'table_win', 'table_refund')) give, -sum(delta) filter (where delta < 0) used from public.coin_tx where created_at > now() - make_interval(days => d + 1) group by 1)
  select jsonb_build_object(
    'days', jsonb_agg(to_char(days.dd, 'YYYY-MM-DD') order by days.dd),
    'new_users', jsonb_agg(coalesce(u.n, 0) order by days.dd),
    'games', jsonb_agg(coalesce(g.n, 0) order by days.dd),
    'games_online', jsonb_agg(coalesce(g.o, 0) order by days.dd),
    'purchases', jsonb_agg(coalesce(pu.n, 0) order by days.dd),
    'purchase_tk', jsonb_agg(coalesce(pu.tk, 0) order by days.dd),
    'fee', jsonb_agg(coalesce(fe.f, 0) order by days.dd),
    'coins_given', jsonb_agg(coalesce(co.give, 0) order by days.dd),
    'coins_used', jsonb_agg(coalesce(co.used, 0) order by days.dd))
  into res
  from days left join u using (dd) left join g using (dd) left join pu using (dd) left join fe using (dd) left join co using (dd);
  return jsonb_build_object(
    'series', res,
    'players', (select count(*) from public.profiles),
    'online', (select count(*) from public.profiles where last_seen > now() - interval '2 minutes'),
    'new_today', (select count(*) from public.profiles where (created_at at time zone 'Asia/Dhaka')::date = t),
    'active_week', (select count(*) from public.profiles where last_seen > now() - interval '7 days'),
    'banned', (select count(*) from public.profiles where banned),
    'rooms_live', (select count(*) from public.rooms where status <> 'ended'),
    'games_playing', (select count(*) from public.rooms where status = 'playing'),
    'games_today', (select count(*) from public.plays where (created_at at time zone 'Asia/Dhaka')::date = t),
    'games_week', (select count(*) from public.plays where (created_at at time zone 'Asia/Dhaka')::date > t - 7),
    'coins_total', (select coalesce(sum(coins), 0) from public.profiles),
    'coins_held', (select coalesce(sum(entry), 0) from public.stakes where status = 'held'),
    'coins_today', (select coalesce(sum(delta), 0) from public.coin_tx where delta > 0 and reason not in ('purchase', 'table_win', 'table_refund') and (created_at at time zone 'Asia/Dhaka')::date = t),
    'purchases_total', (select count(*) from public.purchases),
    'purchase_coins_total', (select coalesce(sum(coins), 0) from public.purchases),
    'purchase_tk_total', (select coalesce(sum(public.pack_tk(product_id, coins)), 0) from public.purchases),
    'purchases_today', (select count(*) from public.purchases where (created_at at time zone 'Asia/Dhaka')::date = t),
    'purchase_tk_today', (select coalesce(sum(public.pack_tk(product_id, coins)), 0) from public.purchases where (created_at at time zone 'Asia/Dhaka')::date = t),
    'buyers', (select count(distinct user_id) from public.purchases),
    'tables_today', (select count(distinct room) from public.stakes where (created_at at time zone 'Asia/Dhaka')::date = t),
    'fee_total', (select coalesce(sum(fee), 0) from public.stakes),
    'fee_today', (select coalesce(sum(fee), 0) from public.stakes where (settled_at at time zone 'Asia/Dhaka')::date = t),
    'fee_week', (select coalesce(sum(fee), 0) from public.stakes where (settled_at at time zone 'Asia/Dhaka')::date > t - 7),
    'reasons', (select coalesce(jsonb_object_agg(reason, s), '{}') from (select reason, sum(delta) s from public.coin_tx where delta > 0 and created_at > now() - interval '7 days' group by reason) x),
    'top', (select coalesce(jsonb_agg(x), '[]') from (select id, name, avatar, code, coins from public.profiles order by coins desc limit 5) x));
end $$;

create or replace function public.admin_users(p_q text default '', p_filter text default 'all', p_sort text default 'recent', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text := nullif(trim(coalesce(p_q, '')), ''); res jsonb; total int;
begin
  perform public.admin_check();
  with base as (
    select p.*, coalesce(b.n, 0) as buys, coalesce(b.tk, 0) as spent_tk
    from public.profiles p
    left join (select user_id, count(*) n, sum(public.pack_tk(product_id, coins)) tk from public.purchases group by user_id) b on b.user_id = p.id
    where (q is null or p.name ilike '%' || replace(replace(q, '%', ''), '_', '') || '%' or p.code = upper(q) or p.id::text = lower(q))
      and case coalesce(p_filter, 'all')
        when 'online' then p.last_seen > now() - interval '2 minutes'
        when 'banned' then p.banned
        when 'buyers' then b.n > 0
        when 'new' then p.created_at > now() - interval '1 day'
        else true end)
  select (select count(*) from base),
    coalesce(jsonb_agg(to_jsonb(x) - 'push_token' - 'ad_last' - 'ad_day' - 'daily_last' - 'game_day'), '[]')
  into total, res
  from (select * from base
    order by case when p_sort = 'coins' then coins end desc nulls last,
      case when p_sort = 'played' then played end desc nulls last,
      case when p_sort = 'spent' then spent_tk end desc nulls last,
      case when p_sort = 'new' then created_at end desc nulls last,
      last_seen desc
    limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object('total', total, 'rows', res);
end $$;

create or replace function public.admin_user(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return jsonb_build_object(
    'profile', (select to_jsonb(p) - 'push_token' from public.profiles p where id = p_user),
    'tx', (select coalesce(jsonb_agg(x), '[]') from (select reason, ref, delta, balance, created_at from public.coin_tx where user_id = p_user order by id desc limit 60) x),
    'purchases', (select coalesce(jsonb_agg(x), '[]') from (select order_id, product_id, coins, public.pack_tk(product_id, coins) tk, created_at from public.purchases where user_id = p_user order by created_at desc limit 50) x),
    'tables', (select coalesce(jsonb_agg(x), '[]') from (select split_part(room, ':', 1) room, entry, status, paid, created_at from public.stakes where user_id = p_user order by created_at desc limit 30) x),
    'friends', (select count(*) from public.friendships where status = 'accepted' and p_user in (requester, addressee)),
    'games_week', (select count(*) from public.plays where user_id = p_user and created_at > now() - interval '7 days'));
end $$;

create or replace function public.admin_purchases(p_q text default '', p_days int default 30, p_limit int default 100, p_offset int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text := nullif(trim(coalesce(p_q, '')), ''); since timestamptz := case when coalesce(p_days, 0) > 0 then now() - make_interval(days => p_days) else '-infinity'::timestamptz end; res jsonb; agg record;
begin
  perform public.admin_check();
  select count(*) n, coalesce(sum(pu.coins), 0) c, coalesce(sum(public.pack_tk(pu.product_id, pu.coins)), 0) tk, count(distinct pu.user_id) b into agg
  from public.purchases pu join public.profiles p on p.id = pu.user_id
  where pu.created_at >= since and (q is null or p.name ilike '%' || replace(replace(q, '%', ''), '_', '') || '%' or p.code = upper(q) or pu.order_id = q or pu.product_id = lower(q));
  select coalesce(jsonb_agg(x), '[]') into res from (
    select pu.order_id, pu.product_id, pu.coins, public.pack_tk(pu.product_id, pu.coins) tk, pu.created_at, p.id user_id, p.name, p.avatar, p.code
    from public.purchases pu join public.profiles p on p.id = pu.user_id
    where pu.created_at >= since and (q is null or p.name ilike '%' || replace(replace(q, '%', ''), '_', '') || '%' or p.code = upper(q) or pu.order_id = q or pu.product_id = lower(q))
    order by pu.created_at desc limit least(greatest(coalesce(p_limit, 100), 1), 300) offset greatest(coalesce(p_offset, 0), 0)) x;
  return jsonb_build_object('count', agg.n, 'coins', agg.c, 'tk', agg.tk, 'buyers', agg.b, 'rows', res,
    'packs', (select coalesce(jsonb_agg(x order by x.n desc), '[]') from (select product_id, count(*) n, sum(public.pack_tk(product_id, coins)) tk from public.purchases where created_at >= since group by product_id) x));
end $$;

create or replace function public.admin_tables(p_limit int default 60) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return (select coalesce(jsonb_agg(x order by x.started desc), '[]') from (
    select s.room, split_part(s.room, ':', 1) code, max(s.entry) entry, sum(s.entry) pot, sum(s.fee) fee, min(s.created_at) started, max(s.settled_at) settled,
      case when bool_or(s.status = 'held') then 'held' when bool_or(s.status = 'won') then 'paid' else 'refunded' end status,
      jsonb_agg(jsonb_build_object('name', p.name, 'avatar', p.avatar, 'status', s.status, 'paid', s.paid) order by s.team, p.name) players
    from public.stakes s join public.profiles p on p.id = s.user_id
    group by s.room order by min(s.created_at) desc limit least(greatest(coalesce(p_limit, 60), 1), 200)) x);
end $$;

-- ---------------------------------------------------------------- v34: game modes, rewards, live tables
-- Game modes: the admin sets the six chance per mode. It is the same for every player at a
-- table and is fixed when a game starts. Bounds: 17 % (a fair die) to 33 %.
insert into public.app_config (key, value, note) values
  ('quick_mode_enabled', 'true', 'দ্রুত লুডু মোড চালু'),
  ('six_pct_classic', '17', 'সাধারণ লুডুতে ছক্কা পড়ার সম্ভাবনা % (১৭ = সাধারণ ছক্কা, সর্বোচ্চ ৩৩); টেবিলের সবার জন্য একই, নতুন খেলা থেকে'),
  ('six_pct_quick', '25', 'দ্রুত লুডুতে ছক্কা পড়ার সম্ভাবনা % (১৭ থেকে ৩৩); টেবিলের সবার জন্য একই, নতুন খেলা থেকে'),
  ('ai_level_all', '0', 'সব AI-এর কঠিনতা একসাথে: ০ = প্রত্যেকের নিজেরটা, ১ সহজ, ২ মাঝারি, ৩ কঠিন'),
  ('streak_min', '3', 'টানা কয়টা জিতলে জয়ের ধারার বোনাস শুরু'),
  ('streak_bonus', '20', 'জয়ের ধারায় প্রতি জয়ে বাড়তি কয়েন (০ = বন্ধ)'),
  ('challenge_wins', '3', 'দিনের চ্যালেঞ্জ: আজ কয়টা অনলাইন খেলা জিততে হবে'),
  ('challenge_coins', '100', 'দিনের চ্যালেঞ্জ পূরণ করলে কয়েন (০ = বন্ধ)'),
  ('level_reward', '50', 'প্রতি নতুন লেভেলে কয়েন (০ = বন্ধ)'),
  ('phone_login_enabled', 'false', 'ফোন নম্বর আর SMS কোড দিয়ে লগইন (Supabase-এ SMS চালু করার পর চালু করো)')
on conflict (key) do nothing;

-- numbers the admin can set stay inside safe limits
create or replace function public.config_bounds() returns trigger
language plpgsql as $$
declare v numeric;
begin
  if new.key in ('six_pct_classic', 'six_pct_quick') then
    v := (new.value #>> '{}')::numeric;
    if v is null or v < 17 or v > 33 then raise exception 'six chance must be between 17 and 33'; end if;
  elsif new.key = 'ai_level_all' then
    v := (new.value #>> '{}')::numeric;
    if v is null or v not in (0, 1, 2, 3) then raise exception 'AI level must be 0, 1, 2 or 3'; end if;
  elsif new.key in ('streak_bonus', 'challenge_coins', 'level_reward') then
    v := (new.value #>> '{}')::numeric;
    if v is null or v < 0 or v > 1000 then raise exception 'reward must be between 0 and 1000'; end if;
  elsif new.key in ('streak_min', 'challenge_wins') then
    v := (new.value #>> '{}')::numeric;
    if v is null or v < 1 or v > 20 then raise exception 'must be between 1 and 20'; end if;
  end if;
  return new;
end $$;
drop trigger if exists config_bounds on public.app_config;
create trigger config_bounds before insert or update on public.app_config for each row execute function public.config_bounds();

-- what the rewards need to remember
alter table public.profiles add column if not exists win_streak int not null default 0;
alter table public.profiles add column if not exists cday date;
alter table public.profiles add column if not exists cday_wins int not null default 0;
alter table public.profiles add column if not exists level_paid int not null default 1;

-- the level from XP, the same steps as the app (100 XP, then 40 more for each level)
create or replace function public.level_of(p_xp bigint) returns int
language plpgsql immutable as $$
declare lv int := 1; need int := 100; base bigint := 0;
begin
  while coalesce(p_xp, 0) >= base + need and lv < 500 loop base := base + need; lv := lv + 1; need := 100 + (lv - 1) * 40; end loop;
  return lv;
end $$;

create or replace function public.profile_json(p public.profiles) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'avatar', p.avatar, 'coins', p.coins, 'xp', p.xp,
    'played', p.played, 'won', p.won, 'daily_last', p.daily_last, 'daily_streak', p.daily_streak, 'banned', p.banned,
    'daily_ready', p.daily_last is distinct from public.today_bd(), 'country', p.country, 'lang', p.lang,
    'win_streak', p.win_streak, 'cday_wins', case when p.cday = public.today_bd() then p.cday_wins else 0 end);
$$;

-- game result: the coins as before, plus the win-streak bonus, the daily challenge and level rewards.
-- The rewards come only from games that pay (online against people), inside the daily game limit.
create or replace function public.report_game(p_room text, p_mode text, p_won boolean, p_captures int, p_homes int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; r public.rooms; base numeric; reward int; gain_xp int; ev record; bal bigint; online boolean := p_mode = 'online'; day_count int; pays boolean;
  capped boolean; streak int; cwins int; s_bonus int := 0; c_bonus int := 0; l_bonus int := 0; new_lv int; paid_lv int; extra int;
begin
  p := public.me_checked();
  day_count := case when p.game_day = public.today_bd() then p.game_count else 0 end;
  if online then
    select * into r from public.rooms where code = upper(p_room);
    if r.code is null or r.started_at is null or now() - r.started_at < make_interval(secs => public.cfgn('min_online_sec', 120))
       or not (r.players @> jsonb_build_array(jsonb_build_object('uid', p.id::text)))
       or jsonb_array_length(coalesce(r.players, '[]'::jsonb)) < 2 then
      online := false;  -- not a game against real people: paid like an offline one
    elsif r.state->>'phase' = 'over' and r.state ? 'winnerTeam' then
      -- the room's own board says who won; a player can't claim a win the board doesn't show
      select (r.state->'teams'->>(x->>'color'))::int = (r.state->>'winnerTeam')::int into p_won
        from jsonb_array_elements(r.players) x where x->>'uid' = p.id::text limit 1;
      p_won := coalesce(p_won, false);
    end if;
  end if;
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
  capped := pays and day_count >= public.cfgn('games_per_day', 40);
  reward := case when not pays or capped then 0 else round(base * ev.multiplier)::int end;
  gain_xp := 20 + case when p_won then 50 else 0 end + least(greatest(coalesce(p_captures, 0), 0), 12) * 5;

  -- win streak and today's wins count only games that pay
  streak := case when not pays then p.win_streak when p_won then p.win_streak + 1 else 0 end;
  cwins := case when p.cday = public.today_bd() then p.cday_wins else 0 end;
  if pays and p_won then cwins := cwins + 1; end if;
  if pays and not capped then
    if p_won and streak >= public.cfgn('streak_min', 3) then s_bonus := round(public.cfgn('streak_bonus', 20) * ev.multiplier)::int; end if;
    if p_won and cwins = public.cfgn('challenge_wins', 3) then c_bonus := public.cfgn('challenge_coins', 100)::int; end if;
  end if;
  -- level rewards: only for levels reached in a game that pays (levels from AI games are just levels)
  new_lv := public.level_of(p.xp + gain_xp);
  paid_lv := greatest(p.level_paid, 1);
  if new_lv > paid_lv then
    if pays and not capped then l_bonus := least(new_lv - paid_lv, 5) * public.cfgn('level_reward', 50)::int; end if;
    paid_lv := new_lv;
  end if;

  update public.profiles set played = played + 1, won = won + (case when p_won then 1 else 0 end), xp = profiles.xp + gain_xp,
    last_game = case when pays then now() else profiles.last_game end, game_day = public.today_bd(), game_count = day_count + (case when pays then 1 else 0 end),
    win_streak = streak, cday = public.today_bd(), cday_wins = cwins, level_paid = paid_lv where id = p.id;
  insert into public.plays (user_id, online, won) values (p.id, online, coalesce(p_won, false));
  bal := case when reward > 0 then public.add_coins(p.id, reward, 'game', p_mode || coalesce(':' || upper(p_room), '')) else p.coins end;
  if s_bonus > 0 then bal := public.add_coins(p.id, s_bonus, 'streak', streak::text); end if;
  if c_bonus > 0 then bal := public.add_coins(p.id, c_bonus, 'challenge', public.today_bd()::text); end if;
  if l_bonus > 0 then bal := public.add_coins(p.id, l_bonus, 'level', new_lv::text); end if;
  return jsonb_build_object('ok', true, 'reward', reward, 'xp', gain_xp, 'coins', bal, 'online', online, 'pays', pays, 'capped', capped, 'event', ev.title,
    'streak', streak, 'streak_bonus', s_bonus, 'challenge', jsonb_build_object('wins', cwins, 'target', public.cfgn('challenge_wins', 3), 'coins', c_bonus),
    'level', new_lv, 'level_bonus', l_bonus);
end $$;


-- ---------------------------------------------------------------- v35: keys the admin enters (server only)
-- Holds keys like the Cloudflare TURN token. No player and no app can read this table:
-- row security is on with no policies, and only the server functions read it.
-- The admin panel can set a value and see whether it is set (masked), never read it back.
create table if not exists public.secrets (
  key text primary key check (key in ('cf_turn_key_id', 'cf_turn_key_api_token')),
  value text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.secrets enable row level security;

create or replace function public.admin_set_secret(p_key text, p_value text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v text := btrim(coalesce(p_value, ''));
begin
  perform public.admin_check();
  if p_key not in ('cf_turn_key_id', 'cf_turn_key_api_token') then raise exception 'unknown key'; end if;
  if v = '' then
    delete from public.secrets where key = p_key;
  else
    if length(v) > 400 or v !~ '^[A-Za-z0-9._~+/=-]+$' then raise exception 'that does not look like a key'; end if;
    insert into public.secrets (key, value, updated_at, updated_by) values (p_key, v, now(), auth.uid())
      on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  end if;
  -- the log says which key changed, never the key itself
  perform public.admin_note('secret', null, jsonb_build_object('key', p_key, 'cleared', v = ''));
  return public.admin_secret_status();
end $$;

-- whether each key is set, with only its first and last characters showing
create or replace function public.admin_secret_status() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return (select jsonb_object_agg(k, coalesce((select jsonb_build_object('set', true, 'updated_at', s.updated_at,
      'masked', case when k = 'cf_turn_key_id' and length(s.value) > 8 then left(s.value, 4) || '…' || right(s.value, 4)
                     else '••••••••' || right(s.value, 4) end)
    from public.secrets s where s.key = k), jsonb_build_object('set', false)))
    from unnest(array['cf_turn_key_id', 'cf_turn_key_api_token']) k);
end $$;


-- ---------------------------------------------------------------- v38: your own SMS gateway for login codes
-- Supabase's "Send SMS" hook calls the send-sms function, which reads these settings and
-- posts the code to the gateway (set up for BulkSMS Dhaka by default; every part can be changed).
-- They live in the server-only secrets table. The admin panel sets them and reads them back,
-- except the API key and the hook secret, which it only sees masked.
alter table public.secrets drop constraint if exists secrets_key_check;
alter table public.secrets add constraint secrets_key_check check (key in ('cf_turn_key_id', 'cf_turn_key_api_token',
  'sms_api_url', 'sms_method', 'sms_key_in', 'sms_param_to', 'sms_param_msg', 'sms_param_key', 'sms_param_sender',
  'sms_sender_id', 'sms_number_format', 'sms_extra', 'sms_template', 'sms_api_key', 'sms_hook_secret'));

create or replace function public.sms_defaults() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'sms_api_url', 'https://bulksmsdhaka.net/api/v2/sms/send', 'sms_method', 'JSON', 'sms_key_in', 'bearer',
    'sms_param_to', 'to', 'sms_param_msg', 'message', 'sms_param_key', 'api_key', 'sms_param_sender', 'sender_id',
    'sms_sender_id', '', 'sms_number_format', 'local', 'sms_extra', '', 'sms_template', 'লুডু আড্ডা কোড: {code}')
$$;

-- what the admin panel shows: the plain settings, and only whether the two secrets are set
create or replace function public.admin_sms_settings() returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb := public.sms_defaults(); r jsonb := '{}'::jsonb; k text;
begin
  perform public.admin_check();
  for k in select jsonb_object_keys(d) loop
    r := r || jsonb_build_object(k, coalesce((select value from public.secrets where key = k), d ->> k));
  end loop;
  r := r || jsonb_build_object(
    'sms_api_key', coalesce((select jsonb_build_object('set', true, 'updated_at', s.updated_at, 'masked', '••••••••' || right(s.value, 4))
      from public.secrets s where s.key = 'sms_api_key'), jsonb_build_object('set', false)),
    'sms_hook_secret', coalesce((select jsonb_build_object('set', true, 'updated_at', s.updated_at)
      from public.secrets s where s.key = 'sms_hook_secret'), jsonb_build_object('set', false)));
  return r;
end $$;

-- save any of the settings; an empty API key or hook secret leaves the saved one as it is
-- (p_clear = true removes both). Each value is checked before it is kept.
create or replace function public.admin_set_sms(p jsonb, p_clear boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text; v text; changed text[] := '{}';
begin
  perform public.admin_check();
  if p_clear then
    delete from public.secrets where key in ('sms_api_key', 'sms_hook_secret');
    perform public.admin_note('sms', null, jsonb_build_object('cleared', true));
    return public.admin_sms_settings();
  end if;
  for k, v in select key, btrim(coalesce(value, '')) from jsonb_each_text(coalesce(p, '{}'::jsonb)) loop
    if k not in ('sms_api_url', 'sms_method', 'sms_key_in', 'sms_param_to', 'sms_param_msg', 'sms_param_key', 'sms_param_sender',
                 'sms_sender_id', 'sms_number_format', 'sms_extra', 'sms_template', 'sms_api_key', 'sms_hook_secret') then
      raise exception 'unknown setting %', k;
    end if;
    if k in ('sms_api_key', 'sms_hook_secret') and v = '' then continue; end if;
    if k = 'sms_api_url' and (v !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[^\s]*)?$' or length(v) > 300) then
      raise exception 'the gateway address must start with https://'; end if;
    if k = 'sms_method' and v not in ('GET', 'POST', 'JSON') then raise exception 'method must be GET, POST or JSON'; end if;
    if k = 'sms_key_in' and v not in ('bearer', 'x-api-key', 'param') then raise exception 'bad key place'; end if;
    if k like 'sms_param_%' and v !~ '^[A-Za-z0-9_.\[\]-]{1,40}$' then raise exception 'bad parameter name: %', v; end if;
    if k = 'sms_sender_id' and (length(v) > 40 or v ~ '[\r\n]') then raise exception 'sender ID is too long'; end if;
    if k = 'sms_number_format' and v not in ('local', 'bd', 'plus') then raise exception 'bad number format'; end if;
    if k = 'sms_extra' and (length(v) > 300 or v ~ '[\r\n]') then raise exception 'extra parameters are too long'; end if;
    if k = 'sms_template' and (position('{code}' in v) = 0 or length(v) > 300) then
      raise exception 'the message must contain {code}'; end if;
    if k = 'sms_api_key' and (length(v) > 400 or v ~ '\s') then raise exception 'that does not look like a key'; end if;
    if k = 'sms_hook_secret' and v !~ '^(v1,)?whsec_[A-Za-z0-9+/=]{16,200}$' then
      raise exception 'the hook secret looks like v1,whsec_...'; end if;
    insert into public.secrets (key, value, updated_at, updated_by) values (k, v, now(), auth.uid())
      on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
    changed := changed || k;
  end loop;
  -- the log names what changed, never the values
  if array_length(changed, 1) > 0 then perform public.admin_note('sms', null, jsonb_build_object('keys', to_jsonb(changed))); end if;
  return public.admin_sms_settings();
end $$;


-- ---------------------------------------------------------------- v39: login only by Google or phone number
-- The app no longer offers email sign-up. An email account made earlier can still sign in through a
-- small link, but only while old_email_login_enabled is on. admin_login_counts() shows the admin how
-- many players use each way in, so nobody is locked out by surprise.
insert into public.app_config (key, value, note) values
  ('old_email_login_enabled', 'false', 'আগে ইমেইলে খোলা একাউন্টে ঢোকার ছোট লিংক (নতুন ইমেইল একাউন্ট খোলা যায় না)')
on conflict (key) do nothing;

create or replace function public.admin_login_counts() returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare r jsonb;
begin
  perform public.admin_check();
  if to_regclass('auth.identities') is null then
    return jsonb_build_object('known', false, 'total', (select count(*) from auth.users));
  end if;
  execute $q$
    with p as (
      select u.id, coalesce(u.is_anonymous, false) as anon,
             coalesce(bool_or(i.provider = 'google'), false) as g,
             coalesce(bool_or(i.provider = 'phone'), false) as ph,
             coalesce(bool_or(i.provider = 'email'), false) as em
      from auth.users u left join auth.identities i on i.user_id = u.id
      group by u.id, u.is_anonymous)
    select jsonb_build_object('known', true, 'total', count(*),
      'guests', count(*) filter (where anon and not g and not ph and not em),
      'google', count(*) filter (where g),
      'phone', count(*) filter (where ph),
      'email_only', count(*) filter (where em and not g and not ph))
    from p $q$ into r;
  return r;
end $$;


-- ---------------------------------------------------------------- v39: challenge a friend who is online
-- The challenger opens a room with the chosen game (classic or quick ludo, and the table's entry),
-- and the friend gets an invite that says what the game is. The friend can say no, and the
-- challenger is told. Coins move only through the normal table (stake_hold), never here.
create or replace function public.challenge_friend(p_friend uuid, p_room text, p_variant text default 'classic', p_entry int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; f public.profiles; v text := case when p_variant = 'quick' then 'quick' else 'classic' end;
        e int := greatest(0, coalesce(p_entry, 0)); room text := upper(left(coalesce(p_room, ''), 5));
begin
  p := public.me_checked();
  if room !~ '^[A-Z0-9]{5}$' then return jsonb_build_object('ok', false, 'reason', 'bad_room'); end if;
  if not exists (select 1 from public.friendships where status = 'accepted' and least(requester, addressee) = least(p.id, p_friend) and greatest(requester, addressee) = greatest(p.id, p_friend)) then
    return jsonb_build_object('ok', false, 'reason', 'not_friend');
  end if;
  select * into f from public.profiles where id = p_friend;
  if f.id is null or f.banned or f.last_seen is null or f.last_seen < now() - interval '3 minutes' then
    return jsonb_build_object('ok', false, 'reason', 'offline');
  end if;
  if e > 0 and (e < public.cfgn('stake_min', 10) or e > public.cfgn('stake_max', 5000)) then return jsonb_build_object('ok', false, 'reason', 'bad_entry'); end if;
  if e > 0 and p.coins < e then return jsonb_build_object('ok', false, 'reason', 'coins'); end if;
  if exists (select 1 from public.notifications where from_user = p.id and user_id = p_friend and kind = 'invite' and created_at > now() - interval '20 seconds') then
    return jsonb_build_object('ok', false, 'reason', 'too_fast');
  end if;
  insert into public.notifications (user_id, from_user, kind, title, body, data)
    values (p_friend, p.id, 'invite', p.name || ' তোমাকে চ্যালেঞ্জ করেছে',
      case when v = 'quick' then 'দ্রুত লুডু' else 'সাধারণ লুডু' end || ' · ' || case when e > 0 then translate(e::text, '0123456789', '০১২৩৪৫৬৭৮৯') || ' কয়েনের টেবিল' else 'ফ্রি খেলা' end,
      jsonb_build_object('room', room, 'avatar', p.avatar, 'challenge', true, 'variant', v, 'entry', e, 'from', p.id, 'name', p.name));
  return jsonb_build_object('ok', true, 'friend_coins_ok', e = 0 or f.coins >= e);
end $$;

-- the friend says no: the challenger hears it straight away
create or replace function public.challenge_reply(p_from uuid, p_room text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; room text := upper(left(coalesce(p_room, ''), 5));
begin
  p := public.me_checked();
  if not exists (select 1 from public.notifications where user_id = p.id and from_user = p_from and kind = 'invite'
                 and data ->> 'room' = room and created_at > now() - interval '10 minutes') then
    return jsonb_build_object('ok', false, 'reason', 'no_challenge');
  end if;
  insert into public.notifications (user_id, from_user, kind, title, body, data)
    values (p_from, p.id, 'friend', p.name || ' এখন খেলবে না', 'চ্যালেঞ্জটা ফিরিয়ে দিয়েছে', jsonb_build_object('room', room, 'declined', true, 'avatar', p.avatar));
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- row level security
-- ---------------------------------------------------------------- v29: country, player card, coin audit
create or replace function public.set_country(p_country text, p_lang text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  p := public.me_checked();
  update public.profiles set country = case when upper(coalesce(p_country, '')) ~ '^[A-Z]{2}$' then upper(p_country) else country end,
    lang = case when lower(coalesce(p_lang, '')) ~ '^[a-z]{2}$' then lower(p_lang) else lang end
    where id = p.id returning * into p;
  return public.profile_json(p);
end $$;

-- what anyone may see about another player in a game: no coins, no codes
create or replace function public.player_card(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.profiles; f public.friendships;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into o from public.profiles where id = p_user;
  if o.id is null then return jsonb_build_object('ok', false); end if;
  select * into f from public.friendships where least(requester, addressee) = least(auth.uid(), o.id) and greatest(requester, addressee) = greatest(auth.uid(), o.id);
  return jsonb_build_object('ok', true, 'id', o.id, 'name', o.name, 'avatar', o.avatar, 'country', o.country, 'xp', o.xp,
    'played', o.played, 'won', o.won, 'code', case when o.id = auth.uid() or f.status = 'accepted' then o.code end,
    'friend', case when o.id = auth.uid() then 'me' when f.id is null then 'none' when f.status = 'accepted' then 'yes'
                   when f.requester = auth.uid() then 'sent' else 'incoming' end,
    'since', o.created_at);
end $$;

-- add a friend straight from a game, without typing their code
create or replace function public.friend_by_id(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  select code into c from public.profiles where id = p_user;
  if c is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return public.send_friend_request(c);
end $$;

-- the admin panel's coin audit: balances that don't match the ledger, and what admins did
create or replace function public.admin_audit(p_limit int default 80) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return jsonb_build_object(
    'mismatch', (select coalesce(jsonb_agg(x), '[]') from (
        select p.id, p.name, p.avatar, p.coins, coalesce(sum(t.delta), 0) as ledger
        from public.profiles p left join public.coin_tx t on t.user_id = p.id
        group by p.id having p.coins <> coalesce(sum(t.delta), 0) limit 50) x),
    'players', (select count(*) from public.profiles),
    'total_coins', (select coalesce(sum(coins), 0) from public.profiles),
    'ledger_rows', (select count(*) from public.coin_tx),
    'today', (select jsonb_object_agg(reason, s) from (select reason, sum(delta) s from public.coin_tx where created_at >= date_trunc('day', now()) group by reason) z),
    'big', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select t.created_at, t.delta, t.reason, t.ref, p.name, p.avatar from public.coin_tx t join public.profiles p on p.id = t.user_id
        where abs(t.delta) >= 1000 order by t.created_at desc limit 20) x),
    'log', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select l.created_at, l.action, l.detail, u.email as admin, p.name as target_name
        from public.admin_log l left join auth.users u on u.id = l.admin_id left join public.profiles p on p.id = l.target
        order by l.created_at desc limit greatest(1, least(p_limit, 200))) x));
end $$;

-- ---------------------------------------------------------------- v42: the dress-up room (সাজঘর) and gifts to friends
-- Dice skins, token badges, profile frames and a special throw pack. A player buys them with coins
-- for themselves, or buys one as a gift for a friend. The item lands in the friend's room.
-- Coins never move from one player to another, and an item can never be sold, swapped back or
-- turned into coins: it only changes how things look. The game itself is the same for everyone.
create table if not exists public.cosmetics (
  id text primary key check (id ~ '^[a-z0-9_]{2,24}$'),
  kind text not null check (kind in ('dice', 'token', 'frame', 'throws')),
  name text not null,
  price int not null check (price between 10 and 100000),
  active boolean not null default true,
  sort int not null default 0
);
insert into public.cosmetics (id, kind, name, price, sort) values
  ('dice_ruby', 'dice', 'রুবি লাল ছক্কা', 200, 1),
  ('dice_ocean', 'dice', 'সাগর নীল ছক্কা', 200, 2),
  ('dice_mint', 'dice', 'পুদিনা সবুজ ছক্কা', 200, 3),
  ('dice_candy', 'dice', 'ক্যান্ডি ছক্কা', 300, 4),
  ('dice_gold', 'dice', 'সোনালি ছক্কা', 400, 5),
  ('dice_galaxy', 'dice', 'আকাশগঙ্গা ছক্কা', 500, 6),
  ('tok_star', 'token', 'তারার ঘুটি', 250, 11),
  ('tok_heart', 'token', 'হৃদয়ের ঘুটি', 250, 12),
  ('tok_flower', 'token', 'ফুলের ঘুটি', 250, 13),
  ('tok_moon', 'token', 'চাঁদের ঘুটি', 300, 14),
  ('tok_bolt', 'token', 'বিদ্যুতের ঘুটি', 350, 15),
  ('tok_crown', 'token', 'মুকুটের ঘুটি', 500, 16),
  ('fr_gold', 'frame', 'সোনার ফ্রেম', 200, 21),
  ('fr_ice', 'frame', 'বরফের ফ্রেম', 250, 22),
  ('fr_fire', 'frame', 'আগুনের ফ্রেম', 300, 23),
  ('fr_flower', 'frame', 'ফুলের মালা', 300, 24),
  ('fr_rainbow', 'frame', 'রংধনু ফ্রেম', 400, 25),
  ('fr_royal', 'frame', 'রাজকীয় ফ্রেম', 600, 26),
  ('pack_fest', 'throws', 'উৎসবের প্যাক', 600, 31)
on conflict (id) do nothing;

create table if not exists public.inventory (
  user_id uuid not null references public.profiles on delete cascade,
  item text not null references public.cosmetics on delete cascade,
  from_user uuid references public.profiles on delete set null,   -- who gave it, if it was a gift
  price int not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, item)
);
create index if not exists inventory_from on public.inventory (from_user, created_at desc);
alter table public.cosmetics enable row level security;
alter table public.inventory enable row level security;

-- what each player has put on: {"dice": "dice_gold", "token": "tok_star", "frame": "fr_fire"}
alter table public.profiles add column if not exists equip jsonb not null default '{}';
alter table public.profiles add column if not exists chat_off boolean not null default false;   -- v43: chat turned off for this player
alter table public.profiles add column if not exists chat_terms_at timestamptz;                -- v43: when they accepted the chat rules

insert into public.app_config (key, value, note) values
  ('cosmetics_enabled', 'true', 'সাজঘর চালু (ছক্কা, ঘুটি, ফ্রেম, প্যাক)'),
  ('gifts_enabled', 'true', 'বন্ধুকে জিনিস উপহার চালু'),
  ('gift_daily_max', '10', 'একজন দিনে কয়টা উপহার পাঠাতে পারে')
on conflict (key) do nothing;

alter table public.profiles add column if not exists push_offers boolean not null default true;   -- v49: offers and news on the phone
create or replace function public.profile_json(p public.profiles) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'avatar', p.avatar, 'coins', p.coins, 'xp', p.xp,
    'played', p.played, 'won', p.won, 'daily_last', p.daily_last, 'daily_streak', p.daily_streak, 'banned', p.banned,
    'daily_ready', p.daily_last is distinct from public.today_bd(), 'country', p.country, 'lang', p.lang,
    'win_streak', p.win_streak, 'cday_wins', case when p.cday = public.today_bd() then p.cday_wins else 0 end,
    'equip', coalesce(p.equip, '{}'), 'chat_off', p.chat_off, 'chat_terms', p.chat_terms_at is not null, 'push_offers', p.push_offers,
    'inv', (select coalesce(jsonb_agg(i.item order by i.created_at), '[]') from public.inventory i where i.user_id = p.id));
$$;

-- the shop list, with what I have and, for a gift, what the friend already has
create or replace function public.cosmetics_list(p_friend uuid default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); fr boolean := false;
begin
  if me is null then raise exception 'not signed in'; end if;
  if p_friend is not null then
    fr := exists (select 1 from public.friendships where status = 'accepted' and least(requester, addressee) = least(me, p_friend) and greatest(requester, addressee) = greatest(me, p_friend));
  end if;
  return jsonb_build_object('ok', true,
    'on', public.cfgb('cosmetics_enabled', true), 'gifts', public.cfgb('gifts_enabled', true),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'price', c.price) order by c.sort, c.id), '[]') from public.cosmetics c where c.active),
    'mine', (select coalesce(jsonb_agg(item), '[]') from public.inventory where user_id = me),
    'friend', case when fr then (select coalesce(jsonb_agg(item), '[]') from public.inventory where user_id = p_friend) end);
end $$;

-- buy for myself, or (p_friend) as a gift: one step, so the coins and the item can't come apart
create or replace function public.buy_cosmetic(p_item text, p_friend uuid default null, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; c public.cosmetics; f public.profiles; owner uuid; bal bigint; sent int;
        note text := nullif(left(regexp_replace(coalesce(p_note, ''), '[\r\n\t]+', ' ', 'g'), 40), '');
begin
  p := public.me_checked();
  if not public.cfgb('cosmetics_enabled', true) then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
  select * into c from public.cosmetics where id = p_item and active;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'no_item'); end if;
  owner := coalesce(p_friend, p.id);
  if p_friend is not null then
    if p_friend = p.id then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
    if not public.cfgb('gifts_enabled', true) then return jsonb_build_object('ok', false, 'reason', 'gifts_off'); end if;
    if not exists (select 1 from public.friendships where status = 'accepted' and least(requester, addressee) = least(p.id, p_friend) and greatest(requester, addressee) = greatest(p.id, p_friend)) then
      return jsonb_build_object('ok', false, 'reason', 'not_friend');
    end if;
    select * into f from public.profiles where id = p_friend;
    if f.id is null or f.banned then return jsonb_build_object('ok', false, 'reason', 'not_friend'); end if;
    select count(*) into sent from public.inventory where from_user = p.id and created_at > now() - interval '1 day';
    if sent >= public.cfgn('gift_daily_max', 10) then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  end if;
  if exists (select 1 from public.inventory where user_id = owner and item = c.id) then
    return jsonb_build_object('ok', false, 'reason', 'owned');
  end if;
  if p.coins < c.price then return jsonb_build_object('ok', false, 'reason', 'coins', 'need', c.price - p.coins); end if;
  bal := public.add_coins(p.id, -c.price, case when p_friend is null then 'item' else 'gift_item' end, c.id);
  insert into public.inventory (user_id, item, from_user, price) values (owner, c.id, case when p_friend is not null then p.id end, c.price);
  if p_friend is not null then
    insert into public.notifications (user_id, from_user, kind, title, body, data)
      values (p_friend, p.id, 'reward', p.name || ' তোমাকে উপহার দিয়েছে', '🎁 ' || c.name || coalesce(' · "' || note || '"', ''),
        jsonb_build_object('gift', c.id, 'kind', c.kind, 'item_name', c.name, 'avatar', p.avatar, 'from', p.id, 'name', p.name, 'note', note));
  end if;
  return jsonb_build_object('ok', true, 'coins', bal, 'item', c.id);
end $$;

-- put on (or take off, p_item null) one thing of a kind; only what the player has
create or replace function public.equip_cosmetic(p_kind text, p_item text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; k text := case when p_kind in ('dice', 'token', 'frame') then p_kind end;
begin
  p := public.me_checked();
  if k is null then return jsonb_build_object('ok', false, 'reason', 'bad_kind'); end if;
  if p_item is not null and not exists (select 1 from public.inventory i join public.cosmetics c on c.id = i.item where i.user_id = p.id and i.item = p_item and c.kind = k) then
    return jsonb_build_object('ok', false, 'reason', 'not_owned');
  end if;
  update public.profiles set equip = case when p_item is null then coalesce(equip, '{}') - k else coalesce(equip, '{}') || jsonb_build_object(k, p_item) end
    where id = p.id returning * into p;
  return jsonb_build_object('ok', true, 'equip', p.equip);
end $$;

-- a friend's frame shows in the friends list and on their card
create or replace function public.list_friends() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'avatar', o.avatar, 'code', o.code, 'status', f.status,
           'incoming', f.status = 'pending' and f.addressee = auth.uid(),
           'online', o.last_seen > now() - interval '2 minutes', 'last_seen', o.last_seen, 'frame', o.equip ->> 'frame')
         order by (f.status = 'pending' and f.addressee = auth.uid()) desc, o.last_seen desc), '[]')
  from public.friendships f
  join public.profiles o on o.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee);
$$;

create or replace function public.player_card(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.profiles; f public.friendships;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into o from public.profiles where id = p_user;
  if o.id is null then return jsonb_build_object('ok', false); end if;
  select * into f from public.friendships where least(requester, addressee) = least(auth.uid(), o.id) and greatest(requester, addressee) = greatest(auth.uid(), o.id);
  return jsonb_build_object('ok', true, 'id', o.id, 'name', o.name, 'avatar', o.avatar, 'country', o.country, 'xp', o.xp,
    'played', o.played, 'won', o.won, 'code', case when o.id = auth.uid() or f.status = 'accepted' then o.code end,
    'friend', case when o.id = auth.uid() then 'me' when f.id is null then 'none' when f.status = 'accepted' then 'yes'
                   when f.requester = auth.uid() then 'sent' else 'incoming' end,
    'since', o.created_at, 'frame', o.equip ->> 'frame',
    'items', (select count(*) from public.inventory where user_id = o.id));
end $$;

-- admin: every item with its price, how many were bought and how many were gifts
create or replace function public.admin_cosmetics() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return jsonb_build_object(
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'price', c.price, 'active', c.active,
        'bought', (select count(*) from public.inventory i where i.item = c.id and i.from_user is null),
        'gifted', (select count(*) from public.inventory i where i.item = c.id and i.from_user is not null)) order by c.sort, c.id), '[]') from public.cosmetics c),
    'today_gifts', (select count(*) from public.inventory where from_user is not null and created_at >= date_trunc('day', now())),
    'coins_spent', (select coalesce(-sum(delta), 0) from public.coin_tx where reason in ('item', 'gift_item')));
end $$;

create or replace function public.admin_set_cosmetic(p_id text, p_price int, p_active boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.cosmetics;
begin
  perform public.admin_check();
  if p_price is null or p_price < 10 or p_price > 100000 then return jsonb_build_object('ok', false, 'reason', 'bad_price'); end if;
  update public.cosmetics set price = p_price, active = coalesce(p_active, active) where id = p_id returning * into c;
  if c.id is null then return jsonb_build_object('ok', false, 'reason', 'no_item'); end if;
  perform public.admin_note('cosmetic', null, jsonb_build_object('id', c.id, 'price', c.price, 'active', c.active));
  return jsonb_build_object('ok', true);
end $$;


-- ---------------------------------------------------------------- v43: chat in online games
-- The chat itself goes from phone to phone through the host of the table and is not kept on the
-- server. The host and every phone mask swear words, phone numbers and links. A player can silence
-- anyone, and report them here with the last lines they said. Five different players reporting
-- someone within a day turns that player's chat off until an admin looks.
create table if not exists public.chat_reports (
  id bigserial primary key,
  reporter uuid references public.profiles on delete set null,
  reported uuid not null references public.profiles on delete cascade,
  room text,
  reason text not null check (reason in ('abuse', 'annoy', 'other')),
  lines jsonb not null default '[]',
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now()
);
create index if not exists chat_reports_reported on public.chat_reports (reported, created_at desc);
create index if not exists chat_reports_open on public.chat_reports (status, created_at desc);
alter table public.chat_reports enable row level security;

insert into public.app_config (key, value, note) values
  ('chat_enabled', 'true', 'অনলাইন খেলায় চ্যাট চালু'),
  ('chat_free_text', 'true', 'চ্যাটে নিজে লেখা যায় (বন্ধ করলে শুধু তৈরি কথাগুলো)'),
  ('chat_auto_off', '5', 'দিনে কতজন আলাদা খেলোয়াড় রিপোর্ট করলে চ্যাট নিজে থেকে বন্ধ হবে (০ = কখনো না)'),
  -- v65: watching a game by link or code; watchers only see the board, and their chat stays among watchers
  ('watch_enabled', 'true', 'লিংক বা কোড দিয়ে অন্যরা খেলা দেখতে পারবে'),
  ('watch_chat_enabled', 'true', 'লগইন করা দর্শকেরা নিজেদের মধ্যে চ্যাট করতে পারবে (খেলোয়াড়েরা দেখে না)')
on conflict (key) do nothing;

create or replace function public.report_chat(p_user uuid, p_room text, p_reason text, p_lines jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; o public.profiles; why text := case when p_reason in ('abuse', 'annoy', 'other') then p_reason else 'other' end;
        ls jsonb; n int; lim int;
begin
  p := public.me_checked();
  if p_user is null or p_user = p.id then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  select * into o from public.profiles where id = p_user;
  if o.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.rate_ok(p.id, 'chat_report', 10, interval '1 hour') then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  select coalesce(jsonb_agg(left(x, 200)), '[]') into ls
    from (select jsonb_array_elements_text(case when jsonb_typeof(p_lines) = 'array' then p_lines else '[]' end) x limit 8) z;
  insert into public.chat_reports (reporter, reported, room, reason, lines) values (p.id, o.id, upper(left(coalesce(p_room, ''), 8)), why, ls);
  lim := public.cfgn('chat_auto_off', 5)::int;
  select count(distinct reporter) into n from public.chat_reports where reported = o.id and created_at > now() - interval '1 day';
  if lim > 0 and n >= lim and not o.chat_off then
    update public.profiles set chat_off = true where id = o.id;
    insert into public.admin_log (admin_id, action, target, detail) values (null, 'chat_auto_off', o.id, jsonb_build_object('reports', n));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- the player accepts the chat rules (Google Play: rules are accepted before anyone writes)
create or replace function public.accept_chat_terms() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  p := public.me_checked();
  update public.profiles set chat_terms_at = coalesce(chat_terms_at, now()) where id = p.id returning * into p;
  return public.profile_json(p);
end $$;

-- admin: reports, newest first, with how often each player was reported
create or replace function public.admin_chat_reports(p_status text default 'open', p_limit int default 80) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return jsonb_build_object(
    'open', (select count(*) from public.chat_reports where status = 'open'),
    'list', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
      select r.id, r.created_at, r.reason, r.lines, r.room, r.status,
        r.reported, o.name as reported_name, o.avatar as reported_avatar, o.code as reported_code, o.chat_off, o.banned,
        a.name as reporter_name,
        (select count(*) from public.chat_reports z where z.reported = r.reported) as times,
        (select count(distinct reporter) from public.chat_reports z where z.reported = r.reported) as people
      from public.chat_reports r join public.profiles o on o.id = r.reported left join public.profiles a on a.id = r.reporter
      where p_status = 'all' or r.status = p_status
      order by r.created_at desc limit greatest(1, least(p_limit, 300))) x));
end $$;

create or replace function public.admin_report_done(p_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.chat_reports set status = 'done' where id = p_id;
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.admin_chat_off(p_user uuid, p_off boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.profiles set chat_off = coalesce(p_off, false) where id = p_user;
  if not found then return jsonb_build_object('ok', false); end if;
  perform public.admin_note('chat_off', p_user, jsonb_build_object('off', p_off));
  return jsonb_build_object('ok', true);
end $$;


-- ---------------------------------------------------------------- v45: ads set from the admin panel
-- Which ad units the app shows, each kind on or off, how often, test mode and the content rating
-- all change live from here. Only the AdMob *app* id is built into the Android app (strings.xml);
-- app_builds shows which app ids the phones really have, so a wrong build is easy to spot.
insert into public.app_config (key, value, note) values
  ('ads_testing', 'true', 'পরীক্ষার বিজ্ঞাপন দেখাও (নিজের আসল আইডি বসানো আর যাচাই না হওয়া পর্যন্ত চালু রাখো)'),
  ('ad_banner_on', 'true', 'নিচের ব্যানার বিজ্ঞাপন (শুধু মূল মেনুতে)'),
  ('ad_interstitial_on', 'true', 'পুরো পর্দার বিজ্ঞাপন (খেলা শেষে মেনুতে ফেরার সময়)'),
  ('ad_rewarded_on', 'true', 'পুরস্কারের বিজ্ঞাপন (দোকানে ফ্রি কয়েন)'),
  ('interstitial_gap_sec', '180', 'দুটো পুরো পর্দার বিজ্ঞাপনের মাঝে কমপক্ষে কত সেকেন্ড'),
  ('ad_unit_banner', '"ca-app-pub-3940256099942544/9214589741"', 'ব্যানারের Ad unit ID'),
  ('ad_unit_interstitial', '"ca-app-pub-3940256099942544/1033173712"', 'পুরো পর্দার বিজ্ঞাপনের Ad unit ID'),
  ('ad_unit_rewarded', '"ca-app-pub-3940256099942544/5224354917"', 'পুরস্কারের বিজ্ঞাপনের Ad unit ID'),
  ('ad_max_rating', '"T"', 'বিজ্ঞাপনের সর্বোচ্চ রেটিং (G, PG, T, MA)')
on conflict (key) do nothing;

create or replace function public.config_bounds() returns trigger
language plpgsql as $$
declare v numeric; t text;
begin
  if new.key in ('six_pct_classic', 'six_pct_quick') then
    v := (new.value #>> '{}')::numeric;
    if v is null or v < 17 or v > 33 then raise exception 'six chance must be between 17 and 33'; end if;
  elsif new.key = 'ai_level_all' then
    v := (new.value #>> '{}')::numeric;
    if v is null or v not in (0, 1, 2, 3) then raise exception 'AI level must be 0, 1, 2 or 3'; end if;
  elsif new.key in ('streak_bonus', 'challenge_coins', 'level_reward') then
    v := (new.value #>> '{}')::numeric;
    if v is null or v < 0 or v > 1000 then raise exception 'reward must be between 0 and 1000'; end if;
  elsif new.key in ('streak_min', 'challenge_wins') then
    v := (new.value #>> '{}')::numeric;
    if v is null or v < 1 or v > 20 then raise exception 'must be between 1 and 20'; end if;
  elsif new.key in ('ad_unit_banner', 'ad_unit_interstitial', 'ad_unit_rewarded') then   -- v45
    t := coalesce(new.value #>> '{}', '');
    if jsonb_typeof(new.value) <> 'string' or (t <> '' and t !~ '^ca-app-pub-[0-9]{16}/[0-9]{10}$') then raise exception 'ad unit id must look like ca-app-pub-0000000000000000/0000000000'; end if;
  elsif new.key = 'ad_max_rating' then
    if coalesce(new.value #>> '{}', '') not in ('G', 'PG', 'T', 'MA') then raise exception 'rating must be G, PG, T or MA'; end if;
  elsif new.key = 'interstitial_gap_sec' then
    v := (new.value #>> '{}')::numeric;
    if v is null or v < 30 or v > 3600 then raise exception 'gap must be between 30 and 3600 seconds'; end if;
  end if;
  return new;
end $$;

create table if not exists public.app_builds (
  version text not null default '',
  build int not null default 0,
  admob_app text not null default '',
  debug boolean not null default false,
  phones int not null default 0,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (version, build, admob_app, debug)
);
alter table public.app_builds enable row level security;

-- the Android app says once per start which build it is (no personal data)
create or replace function public.app_build_seen(p_version text, p_build int, p_admob_app text, p_debug boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  p := public.me_checked();
  if not public.rate_ok(p.id, 'app_build', 3, interval '1 hour') then return jsonb_build_object('ok', false); end if;
  insert into public.app_builds (version, build, admob_app, debug, phones)
    values (left(coalesce(p_version, ''), 20), greatest(0, coalesce(p_build, 0)), left(coalesce(p_admob_app, ''), 60), coalesce(p_debug, false), 1)
  on conflict (version, build, admob_app, debug) do update set phones = app_builds.phones + 1, last_seen = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_app_builds() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return (select coalesce(jsonb_agg(x order by x.last_seen desc), '[]') from (select * from public.app_builds order by last_seen desc limit 20) x);
end $$;

-- a player deletes their own account and everything kept about it (Play Store asks every app to offer this)
create or replace function public.delete_my_account() returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  delete from public.friendships where requester = me or addressee = me;
  delete from public.notifications where user_id = me or from_user = me;
  delete from public.chat_reports where reporter = me or reported = me;
  delete from public.rooms where host = me;
  delete from public.rate_hits where user_id = me;
  delete from public.profiles where id = me;      -- coins, ledger, tables, games and purchases go with it
  delete from auth.users where id = me;
  return jsonb_build_object('ok', true);
end $$;

-- a settings change in the admin panel is logged too
create or replace function public.config_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.value is distinct from old.value then
    insert into public.admin_log (admin_id, action, detail) values (auth.uid(), 'config', jsonb_build_object('key', new.key, 'from', old.value, 'to', new.value));
  end if;
  return new;
end $$;
drop trigger if exists config_log on public.app_config;
create trigger config_log after update on public.app_config for each row execute function public.config_log();

alter table public.profiles enable row level security;
alter table public.admin_log enable row level security;
alter table public.rate_hits enable row level security;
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
alter table public.plays enable row level security;
alter table public.popups enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for select using (id = auth.uid() or public.is_admin());
drop policy if exists "own coins" on public.coin_tx;
drop policy if exists "own stakes" on public.stakes;
create policy "own stakes" on public.stakes for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "admin plays" on public.plays;
create policy "admin plays" on public.plays for select using (public.is_admin());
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
drop policy if exists "read popups" on public.popups;
create policy "read popups" on public.popups for select using (active or public.is_admin());
drop policy if exists "admin popups" on public.popups;
create policy "admin popups" on public.popups for all using (public.is_admin()) with check (public.is_admin());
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
drop policy if exists "admin log read" on public.admin_log;
create policy "admin log read" on public.admin_log for select using (public.is_admin());
drop policy if exists "admins read" on public.admins;
create policy "admins read" on public.admins for select using (user_id = auth.uid());

-- only the functions above may change coins, friends, rooms and notifications
revoke all on all tables in schema public from anon, authenticated;
grant select on all tables in schema public to authenticated;
grant insert, update, delete on public.app_config, public.events, public.offers, public.popups to authenticated;   -- RLS lets only admins through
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
revoke execute on function public.rate_ok(uuid, text, int, interval) from authenticated;
grant execute on function public.rate_ok(uuid, text, int, interval) to service_role;   -- v34: the turn function's limit
revoke all on public.secrets from anon, authenticated;              -- v35: never readable from the app
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then grant select on public.secrets to service_role; end if;
end $$;
revoke execute on function public.admin_note(text, uuid, jsonb) from authenticated;
revoke execute on function public.coin_tx_lock() from authenticated;
revoke execute on function public.coins_guard() from authenticated;
revoke execute on function public.config_bounds() from authenticated;

-- live updates for notifications (players) and rooms (host and admin panel)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.notifications; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table public.rooms; exception when duplicate_object then null; end;
  end if;
end $$;

-- ---------------------------------------------------------------- v46: demo ads until the real AdMob account is set up
-- Google's own demo ad unit ids (developers.google.com/admob/android/test-ads). They only show test
-- ads and earn nothing. Fills only empty ids, so ids already saved in the admin panel stay as they are.
update public.app_config set value = '"ca-app-pub-3940256099942544/9214589741"' where key = 'ad_unit_banner' and coalesce(value #>> '{}', '') = '';
update public.app_config set value = '"ca-app-pub-3940256099942544/1033173712"' where key = 'ad_unit_interstitial' and coalesce(value #>> '{}', '') = '';
update public.app_config set value = '"ca-app-pub-3940256099942544/5224354917"' where key = 'ad_unit_rewarded' and coalesce(value #>> '{}', '') = '';

-- ---------------------------------------------------------------- v48: the Android app tells players when a newer app is out
insert into public.app_config (key, value, note) values
  ('app_update_on', 'true', 'অ্যাপ খুললে নতুন সংস্করণের খবর দেখাও'),
  ('app_update_store', 'false', 'আপডেট Play Store থেকে (বন্ধ থাকলে GitHub থেকে APK নামায়; Play Store-এ অ্যাপ ওঠার পর চালু করো)')
on conflict (key) do nothing;

-- ---------------------------------------------------------------- v49: notifications from the admin to players' phones
-- Firebase sends them (the send-push Edge Function); this decides who gets one. Offers and events go
-- only to players who keep "offers and news" on in the app's settings.
insert into public.app_config (key, value, note) values
  ('push_enabled', 'true', 'অ্যাপে নোটিফিকেশনের অনুমতি চাওয়া আর নোটিফিকেশন নেওয়া (প্রথম খেলার পরে চায়)')
on conflict (key) do nothing;

create or replace function public.set_push_offers(p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles;
begin
  p := public.me_checked();
  update public.profiles set push_offers = coalesce(p_on, true) where id = p.id returning * into p;
  return public.profile_json(p);
end $$;

-- only the send-push function (service role) may call this: it returns phone tokens
drop function if exists public.admin_push_targets(text, uuid, boolean, uuid, int);   -- v62: the file can be run again after v57
create or replace function public.admin_push_targets(p_segment text, p_user uuid, p_promo boolean, p_after uuid, p_limit int default 500)
returns table (id uuid, push_token text)
language sql stable security definer set search_path = public as $$
  select p.id, p.push_token from public.profiles p
  where p.push_token is not null and not p.banned
    and (not coalesce(p_promo, false) or p.push_offers)
    and (p_after is null or p.id > p_after)
    and case coalesce(p_segment, 'all')
      when 'one' then p.id = p_user
      when 'inactive3' then p.last_seen < now() - interval '3 days'
      when 'nobuy' then not exists (select 1 from public.purchases b where b.user_id = p.id)
      when 'buyers' then exists (select 1 from public.purchases b where b.user_id = p.id)
      else true end
  order by p.id
  limit least(greatest(coalesce(p_limit, 500), 1), 1000)
$$;
revoke all on function public.admin_push_targets(text, uuid, boolean, uuid, int) from public, anon, authenticated;
grant execute on function public.admin_push_targets(text, uuid, boolean, uuid, int) to service_role;

-- ---------------------------------------------------------------- v50: one ad in the game, one on the win page
-- A thin strip under the game (below the players' bars, away from the dice) and one square ad under
-- the congratulations page. Each can be turned off here; the menu strip is still ad_banner_on.
insert into public.app_config (key, value, note) values
  ('ad_game_banner_on', 'true', 'খেলার পাতায় নিচে একটা ছোট ব্যানার (ছক্কা আর ঘুঁটি থেকে দূরে)'),
  ('ad_win_mrec_on', 'true', 'জিতলে অভিনন্দন পাতায় উপরে একটা ছোট ব্যানার')
on conflict (key) do nothing;
-- v69: the win page shows the small strip at the top, so the congratulations sheet stays in the middle
update public.app_config set note = 'জিতলে অভিনন্দন পাতায় উপরে একটা ছোট ব্যানার (অভিনন্দন মাঝখানে থাকে)' where key = 'ad_win_mrec_on';
update public.app_config set note = 'নিচের ব্যানার বিজ্ঞাপন (মূল মেনুতে; খেলার পাতারটা আলাদা সুইচে)' where key = 'ad_banner_on';

-- ---------------------------------------------------------------- v53: Google in one tap
-- The Web client ID (public, the same one Supabase's Google sign-in uses) turns on Google's one-tap
-- box on the website and Android's own account picker in the app; players who signed in before go
-- straight in. Empty = the old Google button (a browser page) only.
insert into public.app_config (key, value, note) values
  ('google_client_id', '""', 'Google Web client ID (Google Cloud > Credentials > Web client; Supabase-এর Google লগইনে যেটা আছে)। বসালে অ্যাপে এক চাপে Google, ওয়েবে One Tap'),
  ('google_auto_login', 'true', 'আগে Google দিয়ে ঢুকেছে এমন খেলোয়াড় নিজে থেকেই ঢুকে যাবে, আর অতিথিদের মাঝে মাঝে Google-এর এক চাপের বাক্স দেখাবে')
on conflict (key) do nothing;
update public.app_config set note = 'ফোন নম্বর আর SMS কোডে লগইন। আগে নিচের SMS কার্ডে API key বসিয়ে পরীক্ষা SMS পাঠাও, তারপর চালু করো। বন্ধ থাকলে খেলোয়াড়রা ফোন নম্বরের বোতাম দেখে না।' where key = 'phone_login_enabled';

-- ---------------------------------------------------------------- v54: the player's own photo
-- A small square picture (256 px, webp or jpeg, under 200 KB) in the public 'avatars' bucket, in a folder named
-- after the player's id; profiles.photo keeps only its path. Other players see it, so it can be reported,
-- several reports hide it by themselves, and the admin can remove it and stop that player adding another.
alter table public.profiles add column if not exists photo text;
alter table public.profiles add column if not exists photo_off boolean not null default false;
do $$ begin
  alter table public.profiles add constraint profiles_photo_path check (photo is null or photo ~ ('^' || id::text || '/[a-z0-9]{6,24}\.(webp|jpg)$'));
exception when duplicate_object then null; end $$;
alter table public.chat_reports drop constraint if exists chat_reports_reason_check;
alter table public.chat_reports add constraint chat_reports_reason_check check (reason in ('abuse', 'annoy', 'other', 'photo'));

insert into public.app_config (key, value, note) values
  ('photos_enabled', 'true', 'খেলোয়াড়রা নিজের ছবি দিতে পারে (বন্ধ করলে সবার ছবি লুকায়, প্রাণীর মুখ দেখায়)'),
  ('photo_auto_hide', '3', 'সপ্তাহে কতজন আলাদা খেলোয়াড় রিপোর্ট করলে ছবি নিজে থেকে লুকাবে (০ = কখনো না)')
on conflict (key) do nothing;

-- the storage bucket and who may write where (only on Supabase, where the storage schema exists)
do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    execute $q$insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('avatars', 'avatars', true, 204800, array['image/webp', 'image/jpeg'])
      on conflict (id) do update set public = true, file_size_limit = 204800, allowed_mime_types = array['image/webp', 'image/jpeg']$q$;
    execute 'drop policy if exists "avatars own insert" on storage.objects';
    execute 'drop policy if exists "avatars own update" on storage.objects';
    execute 'drop policy if exists "avatars own delete" on storage.objects';
    execute $q$create policy "avatars own insert" on storage.objects for insert to authenticated
      with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
        and not exists (select 1 from public.profiles p where p.id = auth.uid() and (p.photo_off or p.banned)))$q$;
    execute $q$create policy "avatars own update" on storage.objects for update to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$q$;
    execute $q$create policy "avatars own delete" on storage.objects for delete to authenticated
      using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)$q$;
  end if;
end $$;

create or replace function public.profile_json(p public.profiles) returns jsonb
language sql stable as $$
  select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'avatar', p.avatar, 'coins', p.coins, 'xp', p.xp,
    'played', p.played, 'won', p.won, 'daily_last', p.daily_last, 'daily_streak', p.daily_streak, 'banned', p.banned,
    'daily_ready', p.daily_last is distinct from public.today_bd(), 'country', p.country, 'lang', p.lang,
    'win_streak', p.win_streak, 'cday_wins', case when p.cday = public.today_bd() then p.cday_wins else 0 end,
    'equip', coalesce(p.equip, '{}'), 'chat_off', p.chat_off, 'chat_terms', p.chat_terms_at is not null, 'push_offers', p.push_offers,
    'photo', p.photo, 'photo_off', p.photo_off,
    'inv', (select coalesce(jsonb_agg(i.item order by i.created_at), '[]') from public.inventory i where i.user_id = p.id));
$$;

-- the player sets (or clears) their photo after uploading it to their own folder
create or replace function public.set_photo(p_path text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; path text := nullif(trim(coalesce(p_path, '')), '');
begin
  p := public.me_checked();
  if path is not null then
    if p.photo_off then return jsonb_build_object('ok', false, 'reason', 'photo_off'); end if;
    if not public.cfgb('photos_enabled', true) then return jsonb_build_object('ok', false, 'reason', 'off'); end if;
    if path !~ ('^' || p.id::text || '/[a-z0-9]{6,24}\.(webp|jpg)$') then return jsonb_build_object('ok', false, 'reason', 'bad_path'); end if;
    if not public.rate_ok(p.id, 'set_photo', 10, interval '1 hour') then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  end if;
  update public.profiles set photo = path where id = p.id returning * into p;
  return jsonb_build_object('ok', true, 'profile', public.profile_json(p));
end $$;

-- another player reports a photo; several people in a week hide it until the admin looks
create or replace function public.report_photo(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p public.profiles; o public.profiles; n int; lim int;
begin
  p := public.me_checked();
  if p_user is null or p_user = p.id then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  select * into o from public.profiles where id = p_user;
  if o.id is null or o.photo is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if not public.rate_ok(p.id, 'photo_report', 10, interval '1 hour') then return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  insert into public.chat_reports (reporter, reported, room, reason, lines) values (p.id, o.id, '', 'photo', jsonb_build_array(o.photo));
  lim := public.cfgn('photo_auto_hide', 3)::int;
  select count(distinct reporter) into n from public.chat_reports where reported = o.id and reason = 'photo' and created_at > now() - interval '7 days';
  if lim > 0 and n >= lim then
    update public.profiles set photo = null where id = o.id;
    insert into public.admin_log (admin_id, action, target, detail) values (null, 'photo_auto_hide', o.id, jsonb_build_object('reports', n));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- admin: take a photo down, and optionally stop that player adding another
create or replace function public.admin_remove_photo(p_user uuid, p_block boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.profiles set photo = null, photo_off = coalesce(p_block, false) or photo_off where id = p_user;
  if not found then return jsonb_build_object('ok', false); end if;
  perform public.admin_note('remove_photo', p_user, jsonb_build_object('block', p_block));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.admin_photo_off(p_user uuid, p_off boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.profiles set photo_off = coalesce(p_off, false) where id = p_user;
  if not found then return jsonb_build_object('ok', false); end if;
  perform public.admin_note('photo_off', p_user, jsonb_build_object('off', p_off));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_chat_reports(p_status text default 'open', p_limit int default 80) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return jsonb_build_object(
    'open', (select count(*) from public.chat_reports where status = 'open'),
    'list', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
      select r.id, r.created_at, r.reason, r.lines, r.room, r.status,
        r.reported, o.name as reported_name, o.avatar as reported_avatar, o.code as reported_code, o.chat_off, o.banned,
        o.photo as reported_photo, o.photo_off,
        a.name as reporter_name,
        (select count(*) from public.chat_reports z where z.reported = r.reported) as times,
        (select count(distinct reporter) from public.chat_reports z where z.reported = r.reported) as people
      from public.chat_reports r join public.profiles o on o.id = r.reported left join public.profiles a on a.id = r.reporter
      where p_status = 'all' or r.status = p_status
      order by r.created_at desc limit greatest(1, least(p_limit, 300))) x));
end $$;

-- friends and player cards carry the photo (hidden everywhere when the admin turns photos off)
create or replace function public.list_friends() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'avatar', o.avatar, 'code', o.code, 'status', f.status,
           'incoming', f.status = 'pending' and f.addressee = auth.uid(),
           'online', o.last_seen > now() - interval '2 minutes', 'last_seen', o.last_seen, 'frame', o.equip ->> 'frame',
           'photo', case when public.cfgb('photos_enabled', true) then o.photo end)
         order by (f.status = 'pending' and f.addressee = auth.uid()) desc, o.last_seen desc), '[]')
  from public.friendships f
  join public.profiles o on o.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee);
$$;

create or replace function public.player_card(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare o public.profiles; f public.friendships;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select * into o from public.profiles where id = p_user;
  if o.id is null then return jsonb_build_object('ok', false); end if;
  select * into f from public.friendships where least(requester, addressee) = least(auth.uid(), o.id) and greatest(requester, addressee) = greatest(auth.uid(), o.id);
  return jsonb_build_object('ok', true, 'id', o.id, 'name', o.name, 'avatar', o.avatar, 'country', o.country, 'xp', o.xp,
    'played', o.played, 'won', o.won, 'code', case when o.id = auth.uid() or f.status = 'accepted' then o.code end,
    'friend', case when o.id = auth.uid() then 'me' when f.id is null then 'none' when f.status = 'accepted' then 'yes'
                   when f.requester = auth.uid() then 'sent' else 'incoming' end,
    'since', o.created_at, 'frame', o.equip ->> 'frame',
    'photo', case when public.cfgb('photos_enabled', true) then o.photo end,
    'items', (select count(*) from public.inventory where user_id = o.id));
end $$;

-- ---------------------------------------------------------------- v55: admin history of gifts and of news sent
-- Gifts: every item one player bought for a friend (who, to whom, what, how many coins, when).
create or replace function public.admin_gift_history(p_q text default '', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(p_q, '')));
begin
  perform public.admin_check();
  return jsonb_build_object(
    'today', (select count(*) from public.inventory where from_user is not null and (created_at at time zone 'Asia/Dhaka')::date = public.today_bd()),
    'week', (select count(*) from public.inventory where from_user is not null and created_at > now() - interval '7 days'),
    'coins_week', (select coalesce(sum(price), 0) from public.inventory where from_user is not null and created_at > now() - interval '7 days'),
    'total', (select count(*) from public.inventory where from_user is not null),
    'top_givers', (select coalesce(jsonb_agg(x), '[]') from (
        select g.id, g.name, g.avatar, g.code, count(*) as gifts, sum(i.price) as coins
        from public.inventory i join public.profiles g on g.id = i.from_user
        where i.created_at > now() - interval '7 days' group by g.id order by count(*) desc limit 5) x),
    'list', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select i.created_at, i.item, c.name as item_name, c.kind, i.price,
          g.id as from_id, g.name as from_name, g.avatar as from_avatar, g.code as from_code,
          r.id as to_id, r.name as to_name, r.avatar as to_avatar, r.code as to_code
        from public.inventory i
        join public.profiles r on r.id = i.user_id
        left join public.profiles g on g.id = i.from_user
        left join public.cosmetics c on c.id = i.item
        where i.from_user is not null
          and (qq = '' or lower(g.name) like '%' || qq || '%' or lower(r.name) like '%' || qq || '%'
               or lower(g.code) = qq or lower(r.code) = qq or lower(coalesce(c.name, i.item)) like '%' || qq || '%' or lower(i.item) like '%' || qq || '%')
        order by i.created_at desc
        limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))) x));
end $$;

-- News sent from the admin panel: the in-app note, and how many phones the push reached
create or replace function public.admin_notify_push(p_id bigint, p_sent int, p_failed int, p_segment text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  update public.notifications set data = coalesce(data, '{}') || jsonb_build_object('push', jsonb_build_object('sent', greatest(0, coalesce(p_sent, 0)), 'failed', greatest(0, coalesce(p_failed, 0)), 'segment', left(coalesce(p_segment, ''), 20)))
    where id = p_id and from_user is null;
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.admin_sent_history(p_limit int default 80) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.admin_check();
  return (select coalesce(jsonb_agg(x order by x.id desc), '[]') from (
    select n.id, n.created_at, n.kind, n.title, n.body, n.user_id, p.name as to_name, p.code as to_code, n.data -> 'push' as push, n.tr
    from public.notifications n left join public.profiles p on p.id = n.user_id
    where n.from_user is null and n.kind in ('admin', 'event', 'offer')
    order by n.id desc limit greatest(1, least(coalesce(p_limit, 80), 300))) x);
end $$;

-- tell the API about new tables and functions straight away

-- ---------------------------------------------------------------- v57: the admin's words in four languages
-- News, coin packs, pop-ups and events keep their Bangla text, and can carry English, Hindi and Urdu too.
-- tr = { "en": { "title": "...", "body": "..." }, "hi": {...}, "ur": {...} }; a player sees their own language,
-- or the Bangla when that language was left empty. Phones get the push in their own language too.
alter table public.events add column if not exists tr jsonb not null default '{}';
alter table public.offers add column if not exists tr jsonb not null default '{}';
alter table public.popups add column if not exists tr jsonb not null default '{}';
alter table public.notifications add column if not exists tr jsonb not null default '{}';

-- keep only en/hi/ur, only the named fields, only short plain text
create or replace function public.clean_tr(p jsonb, p_fields text[], p_max int default 400) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(l, f), '{}') from (
    select l.key as l, jsonb_object_agg(x.key, left(btrim(x.value #>> '{}'), p_max)) as f
    from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}' end) l
    cross join lateral jsonb_each(case when jsonb_typeof(l.value) = 'object' then l.value else '{}' end) x
    where l.key in ('en', 'hi', 'ur') and x.key = any(p_fields) and jsonb_typeof(x.value) = 'string' and btrim(x.value #>> '{}') <> ''
    group by l.key) t
$$;
create or replace function public.tr_guard() returns trigger language plpgsql set search_path = public as $$
begin
  new.tr := public.clean_tr(new.tr, case tg_table_name
    when 'events' then array['title', 'body'] when 'offers' then array['title', 'badge']
    when 'popups' then array['title', 'body', 'badge', 'cta'] else array['title', 'body'] end,
    case tg_table_name when 'offers' then 40 when 'popups' then 300 else 400 end);
  return new;
end $$;
drop trigger if exists events_tr on public.events;
create trigger events_tr before insert or update of tr on public.events for each row execute function public.tr_guard();
drop trigger if exists offers_tr on public.offers;
create trigger offers_tr before insert or update of tr on public.offers for each row execute function public.tr_guard();
drop trigger if exists popups_tr on public.popups;
create trigger popups_tr before insert or update of tr on public.popups for each row execute function public.tr_guard();
drop trigger if exists notifications_tr on public.notifications;
create trigger notifications_tr before insert or update of tr on public.notifications for each row execute function public.tr_guard();

-- news from the admin, now with its other languages
drop function if exists public.admin_notify(uuid, text, text, text);
create or replace function public.admin_notify(p_user uuid, p_title text, p_body text, p_kind text default 'admin', p_tr jsonb default '{}') returns bigint
language plpgsql security definer set search_path = public as $$
declare nid bigint;
begin
  perform public.admin_check();
  insert into public.notifications (user_id, kind, title, body, tr) values (p_user, coalesce(p_kind, 'admin'), left(p_title, 80), left(coalesce(p_body, ''), 400), coalesce(p_tr, '{}')) returning id into nid;
  perform public.admin_note('notify', p_user, jsonb_build_object('title', left(p_title, 80)));
  return nid;
end $$;

-- the game's start-up data carries the other languages of packs and pop-ups (events come whole)
create or replace function public.get_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'config', (select jsonb_object_agg(key, value) from public.app_config),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by e.starts_at) from public.events e where e.active and now() between e.starts_at and e.ends_at), '[]'),
    'offers', coalesce((select jsonb_agg(jsonb_build_object('product_id', o.product_id, 'title', o.title, 'coins', o.coins, 'bonus', o.bonus, 'badge', o.badge, 'tk', o.price_tk, 'ends_at', o.ends_at, 'tr', o.tr) order by o.sort, o.id)
                        from public.offers o where o.active and now() >= o.starts_at and (o.ends_at is null or now() < o.ends_at)), '[]'),
    'popups', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'body', p.body, 'emoji', p.emoji, 'image_url', p.image_url, 'theme', p.theme,
                          'badge', p.badge, 'cta', p.cta, 'action', p.action, 'product_id', p.product_id, 'show_mode', p.show_mode, 'ends_at', p.ends_at, 'tr', p.tr) order by p.sort, p.id)
                        from public.popups p where p.active and now() >= p.starts_at and (p.ends_at is null or now() < p.ends_at)), '[]'),
    'online_now', (select count(*) from public.profiles x where x.last_seen > now() - interval '5 minutes' and not x.banned));
$$;

-- phones to push to, with each player's language, so each gets the push in their own words
drop function if exists public.admin_push_targets(text, uuid, boolean, uuid, int);
create or replace function public.admin_push_targets(p_segment text, p_user uuid, p_promo boolean, p_after uuid, p_limit int default 500)
returns table (id uuid, push_token text, lang text)
language sql stable security definer set search_path = public as $$
  select p.id, p.push_token, coalesce(p.lang, 'bn') from public.profiles p
  where p.push_token is not null and not p.banned
    and (not coalesce(p_promo, false) or p.push_offers)
    and (p_after is null or p.id > p_after)
    and case coalesce(p_segment, 'all')
      when 'one' then p.id = p_user
      when 'inactive3' then p.last_seen < now() - interval '3 days'
      when 'nobuy' then not exists (select 1 from public.purchases b where b.user_id = p.id)
      when 'buyers' then exists (select 1 from public.purchases b where b.user_id = p.id)
      else true end
  order by p.id
  limit least(greatest(coalesce(p_limit, 500), 1), 1000)
$$;
revoke all on function public.admin_push_targets(text, uuid, boolean, uuid, int) from public, anon, authenticated;
grant execute on function public.admin_push_targets(text, uuid, boolean, uuid, int) to service_role;

-- ======================================================================
-- v62: coin packs bought on the website with bKash
-- One row per payment. The bkash-pay function (service role) is the only writer; the price comes
-- from the coin packs here, and the coins are added once, through credit_purchase, only after bKash
-- itself says the payment is Completed.
-- ======================================================================
create table if not exists public.web_payments (
  id bigint generated always as identity primary key,
  invoice text unique not null,
  user_id uuid not null references public.profiles on delete cascade,
  product_id text not null,
  coins int not null,
  amount_tk int not null check (amount_tk > 0),
  method text not null default 'bkash',
  status text not null default 'new' check (status in ('new', 'open', 'paid', 'failed', 'cancelled')),
  payment_id text unique,
  trx_id text unique,
  paid_tk numeric,
  note text not null default '',
  created_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists web_payments_user on public.web_payments (user_id, created_at desc);
alter table public.web_payments enable row level security;
drop policy if exists "own web payments" on public.web_payments;
create policy "own web payments" on public.web_payments for select to authenticated using (user_id = auth.uid());

-- a pack is opened for payment: checks the account and the pack, sets the price
create or replace function public.web_pay_start(p_user uuid, p_product text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.offers; p public.profiles; inv text; tk int; anon boolean;
begin
  select * into p from public.profiles where id = p_user;
  if p.id is null then return jsonb_build_object('ok', false, 'reason', 'login'); end if;
  if p.banned then return jsonb_build_object('ok', false, 'reason', 'banned'); end if;
  select coalesce(u.is_anonymous, false) into anon from auth.users u where u.id = p_user;
  if anon then return jsonb_build_object('ok', false, 'reason', 'guest'); end if;   -- coins must not be lost with a guest's browser
  if coalesce((select value from public.app_config where key = 'bkash_enabled'), 'false'::jsonb) not in ('true'::jsonb, '"true"'::jsonb) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select * into o from public.offers where product_id = p_product and active and now() >= starts_at and (ends_at is null or now() < ends_at) order by sort, id limit 1;
  if o.id is null then return jsonb_build_object('ok', false, 'reason', 'pack'); end if;
  tk := public.pack_tk(o.product_id, o.coins);
  if tk is null or tk < 1 then return jsonb_build_object('ok', false, 'reason', 'pack'); end if;
  if not public.rate_ok(p_user, 'web_pay', 6, interval '10 minutes') then return jsonb_build_object('ok', false, 'reason', 'too_fast'); end if;
  inv := 'LA' || to_char(now() at time zone 'Asia/Dhaka', 'YYMMDD') || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  insert into public.web_payments (invoice, user_id, product_id, coins, amount_tk) values (inv, p_user, o.product_id, o.coins + o.bonus, tk);
  return jsonb_build_object('ok', true, 'invoice', inv, 'amount', tk, 'coins', o.coins + o.bonus);
end $$;

create or replace function public.web_pay_opened(p_invoice text, p_payment text) returns void
language sql security definer set search_path = public as $$
  update public.web_payments set payment_id = p_payment, status = 'open' where invoice = p_invoice and status = 'new';
$$;
create or replace function public.web_pay_fail(p_invoice text, p_note text) returns void
language sql security definer set search_path = public as $$
  update public.web_payments set status = 'failed', note = left(coalesce(p_note, ''), 200), done_at = now() where invoice = p_invoice and status = 'new';
$$;

-- bKash answered: add the coins once (paid), or close the payment when bKash says it failed.
-- A payment bKash still shows as unfinished stays open, so it can be finished later.
create or replace function public.web_pay_finish(p_payment text, p_ok boolean, p_trx text, p_amount numeric, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w public.web_payments; r jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('webpay:' || p_payment));
  select * into w from public.web_payments where payment_id = p_payment for update;
  if w.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if w.status = 'paid' then return jsonb_build_object('ok', true, 'added', 0, 'duplicate', true, 'coins', (select coins from public.profiles where id = w.user_id)); end if;
  if w.status <> 'open' then return jsonb_build_object('ok', false, 'reason', w.status); end if;
  if p_ok and p_trx is not null and p_amount >= w.amount_tk then
    r := public.credit_purchase(w.user_id, 'bkash:' || p_trx, w.product_id, 'bkash:' || p_payment);
    update public.web_payments set status = 'paid', trx_id = p_trx, paid_tk = p_amount, note = left(coalesce(p_note, ''), 200), done_at = now() where id = w.id;
    return jsonb_build_object('ok', true, 'added', case when coalesce((r->>'duplicate')::boolean, false) then 0 else (r->>'added')::int end, 'coins', (r->>'coins')::bigint, 'trx', p_trx);
  end if;
  if coalesce(p_note, '') in ('Failure', 'Failed', 'Cancelled', 'Expired', 'Declined') then
    update public.web_payments set status = case when p_note = 'Cancelled' then 'cancelled' else 'failed' end, note = left(p_note, 200), done_at = now() where id = w.id;
    return jsonb_build_object('ok', false, 'reason', 'not_paid', 'status', p_note);
  end if;
  update public.web_payments set note = left(coalesce(p_note, ''), 200) where id = w.id;
  return jsonb_build_object('ok', false, 'reason', 'pending', 'status', p_note);
end $$;

revoke execute on function public.web_pay_start(uuid, text) from public, anon, authenticated;
revoke execute on function public.web_pay_opened(text, text) from public, anon, authenticated;
revoke execute on function public.web_pay_fail(text, text) from public, anon, authenticated;
revoke execute on function public.web_pay_finish(text, boolean, text, numeric, text) from public, anon, authenticated;
grant execute on function public.web_pay_start(uuid, text) to service_role;
grant execute on function public.web_pay_opened(text, text) to service_role;
grant execute on function public.web_pay_fail(text, text) to service_role;
grant execute on function public.web_pay_finish(text, boolean, text, numeric, text) to service_role;

-- the player's own bKash purchases
create or replace function public.my_web_payments() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('at', w.created_at, 'coins', w.coins, 'tk', w.amount_tk, 'status', w.status, 'trx', w.trx_id) order by w.created_at desc), '[]')
  from (select * from public.web_payments where user_id = auth.uid() and status <> 'new' order by created_at desc limit 20) w
$$;
grant execute on function public.my_web_payments() to authenticated;

-- admin: every bKash payment, with totals
create or replace function public.admin_web_payments(p_q text default '', p_status text default '', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(p_q, ''))); ss text := coalesce(p_status, '');
begin
  perform public.admin_check();
  return jsonb_build_object(
    'today_tk', (select coalesce(sum(amount_tk), 0) from public.web_payments where status = 'paid' and (done_at at time zone 'Asia/Dhaka')::date = public.today_bd()),
    'week_tk', (select coalesce(sum(amount_tk), 0) from public.web_payments where status = 'paid' and done_at > now() - interval '7 days'),
    'paid', (select count(*) from public.web_payments where status = 'paid'),
    'open', (select count(*) from public.web_payments where status = 'open'),
    'list', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select w.created_at, w.done_at, w.invoice, w.product_id, w.coins, w.amount_tk, w.status, w.trx_id, w.payment_id, w.note,
               p.id as user_id, p.name, p.avatar, p.code
        from public.web_payments w join public.profiles p on p.id = w.user_id
        where w.status <> 'new' and (ss = '' or w.status = ss)
          and (qq = '' or lower(p.name) like '%' || qq || '%' or lower(p.code) = qq or lower(coalesce(w.trx_id, '')) = qq or lower(w.invoice) = qq)
        order by w.created_at desc
        limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))) x));
end $$;
grant execute on function public.admin_web_payments(text, text, int, int) to authenticated;

-- off until the owner has put the bKash keys in and switched it on in the admin panel
insert into public.app_config (key, value, note) values ('bkash_enabled', 'false', 'ওয়েবসাইটে bKash দিয়ে কয়েন কেনা (শুধু ওয়েবসাইটে, অ্যাপে কখনো না)। Supabase-এ bKash-এর চাবি বসানোর পরে চালু করো।') on conflict (key) do nothing;


-- ======================================================================
-- v71: "Online pay" on the website, in place of bKash
-- The same web_payments table (method 'online'). The online-pay function (service role) is the only
-- writer; the price comes from the coin packs here, and the coins are added once, through
-- credit_purchase, only after the payment service itself says the payment is COMPLETED for at least
-- the price, for this very invoice.
-- ======================================================================
create or replace function public.online_pay_start(p_user uuid, p_product text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.offers; p public.profiles; inv text; tk int; anon boolean;
begin
  select * into p from public.profiles where id = p_user;
  if p.id is null then return jsonb_build_object('ok', false, 'reason', 'login'); end if;
  if p.banned then return jsonb_build_object('ok', false, 'reason', 'banned'); end if;
  select coalesce(u.is_anonymous, false) into anon from auth.users u where u.id = p_user;
  if anon then return jsonb_build_object('ok', false, 'reason', 'guest'); end if;
  -- v72: the old bKash switch, if it is still on, counts as on for Online pay too (Online pay took its place)
  if not exists (select 1 from public.app_config where key in ('onlinepay_enabled', 'bkash_enabled') and value in ('true'::jsonb, '"true"'::jsonb)) then
    return jsonb_build_object('ok', false, 'reason', 'off');
  end if;
  select * into o from public.offers where product_id = p_product and active and now() >= starts_at and (ends_at is null or now() < ends_at) order by sort, id limit 1;
  if o.id is null then return jsonb_build_object('ok', false, 'reason', 'pack'); end if;
  tk := public.pack_tk(o.product_id, o.coins);
  if tk is null or tk < 1 then return jsonb_build_object('ok', false, 'reason', 'pack'); end if;
  if not public.rate_ok(p_user, 'web_pay', 6, interval '10 minutes') then return jsonb_build_object('ok', false, 'reason', 'too_fast'); end if;
  inv := 'LA' || to_char(now() at time zone 'Asia/Dhaka', 'YYMMDD') || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  insert into public.web_payments (invoice, user_id, product_id, coins, amount_tk, method) values (inv, p_user, o.product_id, o.coins + o.bonus, tk, 'online');
  return jsonb_build_object('ok', true, 'invoice', inv, 'amount', tk, 'coins', o.coins + o.bonus, 'name', p.name);
end $$;

-- the payment service answered for an invoice: add the coins once (COMPLETED), or keep it open
create or replace function public.online_pay_finish(p_invoice text, p_ok boolean, p_trx text, p_amount numeric, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w public.web_payments; r jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('webpay:' || p_invoice));
  select * into w from public.web_payments where invoice = p_invoice and method = 'online' for update;
  if w.id is null then return jsonb_build_object('ok', false, 'reason', 'unknown'); end if;
  if w.status = 'paid' then return jsonb_build_object('ok', true, 'added', 0, 'duplicate', true, 'coins', (select coins from public.profiles where id = w.user_id)); end if;
  if w.status <> 'open' then return jsonb_build_object('ok', false, 'reason', w.status); end if;
  if p_ok and p_trx is not null and p_amount >= w.amount_tk then
    if exists (select 1 from public.web_payments where trx_id = p_trx and id <> w.id) then
      return jsonb_build_object('ok', false, 'reason', 'used');   -- one payment counts for one pack only
    end if;
    r := public.credit_purchase(w.user_id, 'online:' || p_trx, w.product_id, 'online:' || w.invoice);
    update public.web_payments set status = 'paid', trx_id = p_trx, paid_tk = p_amount, note = left(coalesce(p_note, ''), 200), done_at = now() where id = w.id;
    return jsonb_build_object('ok', true, 'added', case when coalesce((r->>'duplicate')::boolean, false) then 0 else (r->>'added')::int end, 'coins', (r->>'coins')::bigint, 'trx', p_trx);
  end if;
  update public.web_payments set note = left(coalesce(p_note, ''), 200) where id = w.id;
  return jsonb_build_object('ok', false, 'reason', 'pending', 'status', p_note);
end $$;
revoke execute on function public.online_pay_start(uuid, text) from public, anon, authenticated;
revoke execute on function public.online_pay_finish(text, boolean, text, numeric, text) from public, anon, authenticated;
grant execute on function public.online_pay_start(uuid, text) to service_role;
grant execute on function public.online_pay_finish(text, boolean, text, numeric, text) to service_role;

-- admin: the payment list shows which way each was paid
create or replace function public.admin_web_payments(p_q text default '', p_status text default '', p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare qq text := lower(trim(coalesce(p_q, ''))); ss text := coalesce(p_status, '');
begin
  perform public.admin_check();
  return jsonb_build_object(
    'today_tk', (select coalesce(sum(amount_tk), 0) from public.web_payments where status = 'paid' and (done_at at time zone 'Asia/Dhaka')::date = public.today_bd()),
    'week_tk', (select coalesce(sum(amount_tk), 0) from public.web_payments where status = 'paid' and done_at > now() - interval '7 days'),
    'paid', (select count(*) from public.web_payments where status = 'paid'),
    'open', (select count(*) from public.web_payments where status = 'open'),
    'list', (select coalesce(jsonb_agg(x order by x.created_at desc), '[]') from (
        select w.created_at, w.done_at, w.invoice, w.product_id, w.coins, w.amount_tk, w.status, w.trx_id, w.payment_id, w.note, w.method,
               p.id as user_id, p.name, p.avatar, p.code
        from public.web_payments w join public.profiles p on p.id = w.user_id
        where w.status <> 'new' and (ss = '' or w.status = ss)
          and (qq = '' or lower(p.name) like '%' || qq || '%' or lower(p.code) = qq or lower(coalesce(w.trx_id, '')) = qq or lower(w.invoice) = qq)
        order by w.created_at desc
        limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0))) x));
end $$;
grant execute on function public.admin_web_payments(text, text, int, int) to authenticated;

-- off until the owner has put the Online pay keys in and switched it on in the admin panel.
-- Online pay takes bKash's place on the website: with it on, the website shop shows only Online pay.
insert into public.app_config (key, value, note) values ('onlinepay_enabled', 'false', 'ওয়েবসাইটে Online pay দিয়ে কয়েন কেনা (bKash-এর বদলে; শুধু ওয়েবসাইটে, অ্যাপে কখনো না)। আগে Supabase-এ ONLINEPAY_API_KEY, ONLINEPAY_SECRET_KEY, ONLINEPAY_BRAND_KEY বসাও।')
on conflict (key) do nothing;
update public.app_config set note = 'পুরোনো bKash সুইচ: এখন এটা অন থাকলেও ওয়েবসাইটে Online pay দেখায় (bKash আর দেখায় না)।' where key = 'bkash_enabled';

-- v86: an admin deletes a player for good from the admin panel. The account, coins, coin ledger, games,
-- tables, friends, notes and purchase records go with it, as when players delete their own account.
-- p_code must be the player's friend code (typed by the admin), so a slip deletes nobody. Admins can't be
-- deleted this way. The admin log keeps who deleted whom, with the name, code and coins at that moment.
create or replace function public.admin_delete_player(p_user uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare p public.profiles;
begin
  perform public.admin_check();
  select * into p from public.profiles where id = p_user;
  if p.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if upper(trim(coalesce(p_code, ''))) <> upper(p.code) then return jsonb_build_object('ok', false, 'reason', 'code_mismatch'); end if;
  if p_user = auth.uid() or exists (select 1 from public.admins where user_id = p_user) then return jsonb_build_object('ok', false, 'reason', 'is_admin'); end if;
  perform public.admin_note('delete_player', p_user, jsonb_build_object('name', p.name, 'code', p.code, 'coins', p.coins, 'joined', p.created_at));
  delete from public.friendships where requester = p_user or addressee = p_user;
  delete from public.notifications where user_id = p_user or from_user = p_user;
  delete from public.chat_reports where reporter = p_user or reported = p_user;
  delete from public.rooms where host = p_user;
  delete from public.rate_hits where user_id = p_user;
  delete from public.profiles where id = p_user;
  delete from auth.users where id = p_user;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function public.admin_delete_player(uuid, text) to authenticated;

-- v87: Arabic too in the per-language text of news, packs, pop-ups, events and notifications
create or replace function public.clean_tr(p jsonb, p_fields text[], p_max int default 400) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_object_agg(l, f), '{}') from (
    select l.key as l, jsonb_object_agg(x.key, left(btrim(x.value #>> '{}'), p_max)) as f
    from jsonb_each(case when jsonb_typeof(p) = 'object' then p else '{}' end) l
    cross join lateral jsonb_each(case when jsonb_typeof(l.value) = 'object' then l.value else '{}' end) x
    where l.key in ('en', 'hi', 'ur', 'ar') and x.key = any(p_fields) and jsonb_typeof(x.value) = 'string' and btrim(x.value #>> '{}') <> ''
    group by l.key) t
$$;

-- v94: empty old guests. A guest is "empty" when it never signed in with Google, phone or email, is older than
-- 7 days, hasn't been seen for 7 days, never played a game, never bought or paid, has no friends, items or bets,
-- and isn't an admin. The admin panel shows how many first, and deletes only that many after a second yes.
create or replace function public.empty_guest_ids() returns setof uuid
language sql stable security definer set search_path = public, auth as $$
  select u.id from auth.users u
  left join public.profiles p on p.id = u.id
  where coalesce(u.is_anonymous, false)
    and u.email is null and coalesce(u.phone, '') = ''
    and not exists (select 1 from auth.identities i where i.user_id = u.id and i.provider <> 'anonymous')
    and u.created_at < now() - interval '7 days'
    and coalesce(u.last_sign_in_at, u.created_at) < now() - interval '7 days'
    and not exists (select 1 from public.admins a where a.user_id = u.id)
    and (p.id is null or (coalesce(p.played, 0) = 0 and coalesce(p.won, 0) = 0 and coalesce(p.last_seen, p.created_at) < now() - interval '7 days'))
    and not exists (select 1 from public.purchases x where x.user_id = u.id)
    and not exists (select 1 from public.web_payments x where x.user_id = u.id)
    and not exists (select 1 from public.plays x where x.user_id = u.id)
    and not exists (select 1 from public.stakes x where x.user_id = u.id)
    and not exists (select 1 from public.inventory x where x.user_id = u.id)
    and not exists (select 1 from public.friendships x where x.requester = u.id or x.addressee = u.id)
    and not exists (select 1 from public.coin_tx x where x.user_id = u.id and x.reason not in ('start', 'daily'))
$$;
revoke all on function public.empty_guest_ids() from public, anon, authenticated;

create or replace function public.admin_empty_guests() returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
begin
  perform public.admin_check();
  return jsonb_build_object('count', (select count(*) from public.empty_guest_ids()));
end $$;
grant execute on function public.admin_empty_guests() to authenticated;

-- deletes only when the number is still the one the admin saw (at most 5000 at a time)
create or replace function public.admin_delete_empty_guests(p_expect int) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare ids uuid[]; n int;
begin
  perform public.admin_check();
  select array_agg(g) into ids from (select g from public.empty_guest_ids() g limit 5000) t;
  n := coalesce(array_length(ids, 1), 0);
  if n = 0 then return jsonb_build_object('ok', true, 'deleted', 0); end if;
  if p_expect is null or n <> least(p_expect, 5000) then return jsonb_build_object('ok', false, 'reason', 'changed', 'count', n); end if;
  perform public.admin_note('delete_empty_guests', null, jsonb_build_object('count', n));
  delete from public.notifications where user_id = any(ids);
  delete from public.rooms where host = any(ids);
  delete from public.rate_hits where user_id = any(ids);
  delete from public.profiles where id = any(ids);
  delete from auth.users where id = any(ids);
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;
grant execute on function public.admin_delete_empty_guests(int) to authenticated;

notify pgrst, 'reload schema';
