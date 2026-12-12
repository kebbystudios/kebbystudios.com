-- Santa Market: database schema, rules, and seed data.
-- Paste this whole file into Supabase > SQL Editor and click Run.
-- Safe to run again later: it keeps existing data and only replaces functions.

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tables

create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  starting_coins int not null default 1000 check (starting_coins > 0),
  min_bet int not null default 10 check (min_bet > 0),
  max_bet int not null default 500,
  pot_usd numeric(10,2) not null default 0 check (pot_usd >= 0),
  payout_split int[] not null default '{60,30,10}',
  check (max_bet >= min_bet)
);

-- Holds the admin PIN hash. No one can read this table through the API.
create table if not exists public.admin_secret (
  id int primary key default 1 check (id = 1),
  pin_hash text
);

create table if not exists public.players (
  id text primary key,
  name text not null,
  is_admin boolean not null default false,
  coins int not null check (coins >= 0),
  sort int not null default 0
);

create table if not exists public.events (
  id bigint generated always as identity primary key,
  title text not null,
  yes_prob numeric(5,2) not null default 50 check (yes_prob >= 1 and yes_prob <= 99),
  yes_odds numeric(8,2) not null default 2.00,
  no_odds numeric(8,2) not null default 2.00,
  starts_at timestamptz,
  duration_minutes int not null default 360 check (duration_minutes > 0),
  cash_out boolean not null default true, -- may players cash out after the start? (before it, always at full price)
  status text not null default 'draft' check (status in ('draft','open','resolved','cancelled')),
  outcome boolean,
  resolved_at timestamptz,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

-- Upgrade for databases made before the cash-out switch existed.
alter table public.events add column if not exists cash_out boolean not null default true;

-- One row per placement. A top-up is another row on the same side.
create table if not exists public.bets (
  id bigint generated always as identity primary key,
  event_id bigint not null references public.events(id) on delete cascade,
  player_id text not null references public.players(id),
  side boolean not null,               -- true = Yes, false = No
  stake int not null check (stake > 0),
  odds numeric(8,2) not null,          -- total return per 1 coin, locked at placement
  placed_at timestamptz not null default now(),
  state text not null default 'active' check (state in ('active','won','lost','refunded','cashed_out')),
  returned int,                        -- coins paid back to the player when settled
  settled_at timestamptz
);
create index if not exists bets_event_idx on public.bets(event_id);
create index if not exists bets_player_idx on public.bets(player_id);

-- ---------------------------------------------------------------- helpers

-- Payout multiplier for a probability in percent, always rounded DOWN to the
-- cent so 1/yes + 1/no >= 1 and betting both sides can never lock in a profit.
create or replace function public.odds_for(p numeric)
returns numeric language sql immutable as $$
  select floor(10000 / p) / 100
$$;

-- What an open stake is worth if cashed out at p_now: full value before the
-- start (or with no start set), then falling in a straight line to 0 at the end.
create or replace function public.exit_value(p_stake int, p_starts timestamptz, p_minutes int, p_now timestamptz default now())
returns int language sql stable as $$
  select case
    when p_starts is null or p_now <= p_starts then p_stake
    when p_now >= p_starts + make_interval(mins => p_minutes) then 0
    else floor(p_stake * extract(epoch from (p_starts + make_interval(mins => p_minutes) - p_now)) / (p_minutes * 60.0))::int
  end
$$;

create or replace function public.server_now()
returns timestamptz language sql stable as $$ select now() $$;

create or replace function public.admin_pin_is_set()
returns boolean language sql stable security definer set search_path = public as $$
  select pin_hash is not null from admin_secret where id = 1
$$;

create or replace function public._check_admin(p_pin text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  select pin_hash into h from admin_secret where id = 1;
  if h is null then raise exception 'Set an admin PIN first.'; end if;
  if p_pin is null or crypt(p_pin, h) <> h then raise exception 'Wrong admin PIN.'; end if;
end $$;

create or replace function public.admin_verify(p_pin text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform _check_admin(p_pin);
  return true;
end $$;

create or replace function public.set_admin_pin(p_old text, p_new text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  select pin_hash into h from admin_secret where id = 1;
  if h is not null then perform _check_admin(p_old); end if;
  if p_new is null or p_new !~ '^[0-9]{4,8}$' then raise exception 'PIN must be 4 to 8 digits.'; end if;
  update admin_secret set pin_hash = crypt(p_new, gen_salt('bf')) where id = 1;
end $$;

-- ---------------------------------------------------------------- player actions

create or replace function public.place_bet(p_player text, p_event bigint, p_side boolean, p_stake int)
returns int language plpgsql security definer set search_path = public as $$
declare
  s settings; e events; pl players;
  cur_side boolean; cur_total int;
begin
  select * into s from settings where id = 1;
  select * into e from events where id = p_event for update;
  if not found then raise exception 'That event no longer exists.'; end if;
  if e.status <> 'open' then raise exception 'Betting is closed on this event.'; end if;
  select * into pl from players where id = p_player for update;
  if not found then raise exception 'Pick your name first.'; end if;
  if p_side is null then raise exception 'Pick Yes or No.'; end if;
  if p_stake is null or p_stake <= 0 then raise exception 'Enter how many coins to bet.'; end if;

  select side, sum(stake)::int into cur_side, cur_total
    from bets where event_id = p_event and player_id = p_player and state = 'active'
    group by side limit 1;
  cur_total := coalesce(cur_total, 0);
  if cur_side is not null and cur_side <> p_side then
    raise exception 'You already bet %. You can''t bet both sides.', case when cur_side then 'Yes' else 'No' end;
  end if;
  if cur_total + p_stake > s.max_bet then
    raise exception 'Max is % coins per event. You have % on it, so you can add up to %.', s.max_bet, cur_total, s.max_bet - cur_total;
  end if;
  if p_stake < s.min_bet and cur_total + p_stake <> s.max_bet then
    raise exception 'Minimum bet is % coins.', s.min_bet;
  end if;
  if pl.coins < p_stake then raise exception 'You only have % coins free.', pl.coins; end if;

  update players set coins = coins - p_stake where id = p_player;
  insert into bets (event_id, player_id, side, stake, odds)
    values (p_event, p_player, p_side, p_stake, case when p_side then e.yes_odds else e.no_odds end);
  return pl.coins - p_stake;
end $$;

create or replace function public.cash_out(p_player text, p_event bigint)
returns int language plpgsql security definer set search_path = public as $$
declare e events; r bets; v int; total int := 0; n int := 0;
begin
  select * into e from events where id = p_event for update;
  if not found then raise exception 'That event no longer exists.'; end if;
  if e.status <> 'open' then raise exception 'This event is already settled.'; end if;
  if not e.cash_out and e.starts_at is not null and now() >= e.starts_at then
    raise exception 'Cash out closed when this event started.';
  end if;
  for r in select * from bets where event_id = p_event and player_id = p_player and state = 'active' for update loop
    v := exit_value(r.stake, e.starts_at, e.duration_minutes);
    update bets set state = 'cashed_out', returned = v, settled_at = now() where id = r.id;
    total := total + v; n := n + 1;
  end loop;
  if n = 0 then raise exception 'You have no open bet on this event.'; end if;
  update players set coins = coins + total where id = p_player;
  return total;
end $$;

-- ---------------------------------------------------------------- admin actions

-- Create (p_id null) or edit an event. Give ONE of p_yes_prob (percent),
-- p_yes_odds, or p_no_odds; the rest is worked out from it. New odds apply to
-- new bets only: bets already placed keep the odds they were placed at.
-- Internal: create (p_id null) or edit one event. Only callable from the
-- PIN-checked admin functions below, never from the app directly.
create or replace function public._save_event(
  p_id bigint, p_title text,
  p_yes_prob numeric, p_yes_odds numeric, p_no_odds numeric,
  p_starts_at timestamptz, p_duration_minutes int, p_cash_out boolean, p_status text)
returns bigint language plpgsql security definer set search_path = public as $$
declare e events; p numeric; new_id bigint;
begin
  if p_id is not null then
    select * into e from events where id = p_id for update;
    if not found then raise exception 'That event no longer exists.'; end if;
    if e.status in ('resolved','cancelled') then raise exception 'Settled events can''t be edited.'; end if;
  end if;

  if p_yes_prob is not null then p := p_yes_prob;
  elsif p_yes_odds is not null then
    if p_yes_odds <= 1 then raise exception 'Payout must be more than 1×.'; end if;
    p := 100 / p_yes_odds;
  elsif p_no_odds is not null then
    if p_no_odds <= 1 then raise exception 'Payout must be more than 1×.'; end if;
    p := 100 - 100 / p_no_odds;
  elsif p_id is not null then p := e.yes_prob;
  else p := 50;
  end if;
  p := round(p, 2);
  if p < 1 or p > 99 then raise exception 'Chance must be between 1%% and 99%%.'; end if;
  if p_title is not null and length(trim(p_title)) = 0 then raise exception 'Give the event a name.'; end if;
  if p_duration_minutes is not null and p_duration_minutes <= 0 then raise exception 'Length must be more than 0.'; end if;
  if p_status is not null and p_status not in ('draft','open') then raise exception 'Use Settle or Invalidate to close an event.'; end if;

  if p_id is null then
    if p_title is null then raise exception 'Give the event a name.'; end if;
    insert into events (title, yes_prob, yes_odds, no_odds, starts_at, duration_minutes, cash_out, status, sort)
      values (trim(p_title), p, odds_for(p), odds_for(100 - p), p_starts_at, coalesce(p_duration_minutes, 360),
              coalesce(p_cash_out, true), coalesce(p_status, 'open'), coalesce((select max(sort) + 1 from events), 1))
      returning id into new_id;
    return new_id;
  end if;

  update events set
    title = coalesce(trim(p_title), title),
    yes_prob = p, yes_odds = odds_for(p), no_odds = odds_for(100 - p),
    starts_at = p_starts_at,
    duration_minutes = coalesce(p_duration_minutes, duration_minutes),
    cash_out = coalesce(p_cash_out, cash_out),
    status = coalesce(p_status, status)
  where id = p_id;
  return p_id;
end $$;

drop function if exists public.admin_save_event(text, bigint, text, numeric, numeric, numeric, timestamptz, int, text);
create or replace function public.admin_save_event(
  p_pin text, p_id bigint, p_title text,
  p_yes_prob numeric, p_yes_odds numeric, p_no_odds numeric,
  p_starts_at timestamptz, p_duration_minutes int, p_cash_out boolean, p_status text)
returns bigint language plpgsql security definer set search_path = public as $$
begin
  perform _check_admin(p_pin);
  return _save_event(p_id, p_title, p_yes_prob, p_yes_odds, p_no_odds, p_starts_at, p_duration_minutes, p_cash_out, p_status);
end $$;

-- Save many edited events at once (the admin table). All or nothing: one bad
-- row cancels the whole save and the error names the event.
create or replace function public.admin_save_events(p_pin text, p_rows jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare r jsonb; n int := 0;
begin
  perform _check_admin(p_pin);
  for r in select * from jsonb_array_elements(p_rows) loop
    begin
      perform _save_event((r->>'id')::bigint, r->>'title', (r->>'yes_prob')::numeric, null, null,
        (r->>'starts_at')::timestamptz, (r->>'duration_minutes')::int, (r->>'cash_out')::boolean, r->>'status');
    exception when others then
      raise exception '%: %', coalesce(r->>'title', (select title from events where id = (r->>'id')::bigint), 'Event'), sqlerrm;
    end;
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function public.admin_publish_drafts(p_pin text)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform _check_admin(p_pin);
  update events set status = 'open' where status = 'draft';
  get diagnostics n = row_count;
  return n;
end $$;

-- Give every event that has no start time the same start and length.
create or replace function public.admin_schedule_unscheduled(p_pin text, p_starts_at timestamptz, p_duration_minutes int)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform _check_admin(p_pin);
  if p_starts_at is null or p_duration_minutes is null or p_duration_minutes <= 0 then
    raise exception 'Pick a start time and a length.';
  end if;
  update events set starts_at = p_starts_at, duration_minutes = p_duration_minutes
    where starts_at is null and status in ('draft','open');
  get diagnostics n = row_count;
  return n;
end $$;

-- Settle as Yes or No. Bets placed in the last p_refund_minutes (0 to 15)
-- before settling are refunded instead of paid out.
drop function if exists public.admin_resolve(text, bigint, boolean);
create or replace function public.admin_resolve(p_pin text, p_event bigint, p_outcome boolean, p_refund_minutes int default 3)
returns void language plpgsql security definer set search_path = public as $$
declare e events; r bets; v int; t timestamptz := now();
begin
  perform _check_admin(p_pin);
  if p_outcome is null then raise exception 'Pick Yes or No.'; end if;
  if p_refund_minutes is null or p_refund_minutes < 0 or p_refund_minutes > 15 then
    raise exception 'Refund window must be 0 to 15 minutes.';
  end if;
  select * into e from events where id = p_event for update;
  if not found then raise exception 'That event no longer exists.'; end if;
  if e.status <> 'open' then raise exception 'Only open events can be settled.'; end if;
  for r in select * from bets where event_id = p_event and state = 'active' for update loop
    if r.placed_at > t - make_interval(mins => p_refund_minutes) then
      update bets set state = 'refunded', returned = r.stake, settled_at = t where id = r.id;
      v := r.stake;
    elsif r.side = p_outcome then
      v := floor(r.stake * r.odds)::int;
      update bets set state = 'won', returned = v, settled_at = t where id = r.id;
    else
      v := 0;
      update bets set state = 'lost', returned = 0, settled_at = t where id = r.id;
    end if;
    if v > 0 then update players set coins = coins + v where id = r.player_id; end if;
  end loop;
  update events set status = 'resolved', outcome = p_outcome, resolved_at = t where id = p_event;
end $$;

-- Invalidate: cancel the event and give every open bet its coins back.
create or replace function public.admin_cancel(p_pin text, p_event bigint)
returns void language plpgsql security definer set search_path = public as $$
declare e events; r bets; t timestamptz := now();
begin
  perform _check_admin(p_pin);
  select * into e from events where id = p_event for update;
  if not found then raise exception 'That event no longer exists.'; end if;
  if e.status not in ('draft','open') then raise exception 'This event is already settled.'; end if;
  for r in select * from bets where event_id = p_event and state = 'active' for update loop
    update bets set state = 'refunded', returned = r.stake, settled_at = t where id = r.id;
    update players set coins = coins + r.stake where id = r.player_id;
  end loop;
  update events set status = 'cancelled', resolved_at = t where id = p_event;
end $$;

create or replace function public.admin_delete_event(p_pin text, p_event bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _check_admin(p_pin);
  if exists (select 1 from bets where event_id = p_event) then
    raise exception 'People have bet on this one. Invalidate it instead.';
  end if;
  delete from events where id = p_event;
end $$;

create or replace function public.admin_save_settings(p_pin text, p_starting int, p_min int, p_max int, p_pot numeric, p_split int[])
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _check_admin(p_pin);
  if p_starting is null or p_starting <= 0 then raise exception 'Starting coins must be more than 0.'; end if;
  if p_min is null or p_min <= 0 then raise exception 'Minimum bet must be more than 0.'; end if;
  if p_max is null or p_max < p_min then raise exception 'Maximum bet must be at least the minimum.'; end if;
  if p_pot is null or p_pot < 0 then raise exception 'Pot can''t be negative.'; end if;
  -- One percentage per paid place (90/10, 50/30/15/5, ...), up to one per player.
  if p_split is null or coalesce(array_length(p_split, 1), 0) < 1
     or array_length(p_split, 1) > (select count(*) from players)
     or (select sum(x) from unnest(p_split) x) > 100
     or exists (select 1 from unnest(p_split) x where x is null or x < 0) then
    raise exception 'Split needs 1 to % percentages that add up to 100 or less.', (select count(*) from players);
  end if;
  update settings set starting_coins = p_starting, min_bet = p_min, max_bet = p_max,
    pot_usd = p_pot, payout_split = p_split where id = 1;
end $$;

-- Start over: delete every bet, reset everyone to the starting coins, and
-- reopen settled events. p_confirm must be the word RESET.
create or replace function public.admin_reset_game(p_pin text, p_confirm text)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform _check_admin(p_pin);
  if p_confirm is distinct from 'RESET' then raise exception 'Type RESET to confirm.'; end if;
  delete from bets where true;
  update players set coins = (select starting_coins from settings where id = 1) where true;
  update events set status = 'open', outcome = null, resolved_at = null where status in ('resolved','cancelled');
end $$;

-- ---------------------------------------------------------------- access

alter table public.settings enable row level security;
alter table public.admin_secret enable row level security;
alter table public.players enable row level security;
alter table public.events enable row level security;
alter table public.bets enable row level security;

drop policy if exists "read settings" on public.settings;
drop policy if exists "read players" on public.players;
drop policy if exists "read events" on public.events;
drop policy if exists "read bets" on public.bets;
create policy "read settings" on public.settings for select to anon, authenticated using (true);
create policy "read players" on public.players for select to anon, authenticated using (true);
create policy "read events" on public.events for select to anon, authenticated using (true);
create policy "read bets" on public.bets for select to anon, authenticated using (true);

-- Read-only tables for the app; every change goes through the functions above.
revoke all on public.settings, public.admin_secret, public.players, public.events, public.bets from anon, authenticated;
grant select on public.settings, public.players, public.events, public.bets to anon, authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.server_now(), public.admin_pin_is_set(), public.admin_verify(text), public.set_admin_pin(text, text),
  public.place_bet(text, bigint, boolean, int), public.cash_out(text, bigint),
  public.admin_save_event(text, bigint, text, numeric, numeric, numeric, timestamptz, int, boolean, text),
  public.admin_save_events(text, jsonb), public.admin_publish_drafts(text), public.admin_schedule_unscheduled(text, timestamptz, int),
  public.admin_resolve(text, bigint, boolean, int), public.admin_cancel(text, bigint),
  public.admin_delete_event(text, bigint), public.admin_save_settings(text, int, int, int, numeric, int[]),
  public.admin_reset_game(text, text)
to anon, authenticated;

-- Live updates on every phone.
do $$
begin
  alter publication supabase_realtime add table public.settings, public.players, public.events, public.bets;
exception when others then null;
end $$;

-- ---------------------------------------------------------------- seed data

insert into public.settings (id) values (1) on conflict (id) do nothing;
insert into public.admin_secret (id) values (1) on conflict (id) do nothing;

insert into public.players (id, name, is_admin, coins, sort) values
  ('kevin', 'Kevin', true,  1000, 1),
  ('nhu',   'Nhu',   false, 1000, 2),
  ('mimi',  'Mimi',  false, 1000, 3),
  ('bryan', 'Bryan', false, 1000, 4),
  ('mom',   'Mom',   false, 1000, 5),
  ('dad',   'Dad',   false, 1000, 6)
on conflict (id) do nothing;

-- The starting events go in as drafts at 50/50 with no start time, so nobody
-- can bet until Kevin sets the chances and publishes them.
do $$
begin
  if not exists (select 1 from public.events) then
    insert into public.events (title, sort, status)
    select t, ord, 'draft' from unnest(array[
      'Pauline eats first',
      'Andrew and Christi eat before Om Ba Noi',
      'Co Le offers hot chocolate',
      'Co Le brings out ice cream',
      'Co Le asks Kevin & Nhu about home insurance',
      'Dean plays something out loud',
      'Emma and Ryan sit together on the side',
      'Ryan comes down and asks his Mom for food WITHOUT using his words',
      'Dean microwaves an alternative meal',
      'Andrew wears a red beret',
      'Andrew wears a hat',
      'Brandon wears a leather jacket',
      'Christi sticks to Andrew like glue',
      'Ba Noi organizes the pantry',
      'Co Loan clears her throat at least 5 times',
      'At least one person is sick',
      'Brandon is still unemployed',
      'Co Le makes people put tables and chairs away',
      'There is no bottled water available',
      'Chloe smells sour',
      'Poncho and Precious come',
      'Co Le has at least 1 new piece of furniture (only table, chair, ottoman)',
      'Co Lan brings Banh Beo',
      'Co Lan brings Banh Bot Loc',
      'Co Nhi brings soup',
      'Ba Noi brings fried rice',
      'Ba Noi brings shrimp egg rolls',
      'Co Le FaceTimes Charlie’s family and tells people to say Merry Christmas',
      'Co Le forces people to play a card game',
      'Co Le has a party game for everyone to play',
      'Co Nhi cheats at a game',
      'White Elephant has Costco items',
      'Chu Quang’s eyes are bloodshot',
      'Chu Quang says bad things about Mom’s food',
      'Ba Noi wears a red sweater vest',
      'Pauline wears festive Christmas attire that lights up',
      'Co Nhi gets a picture of the kids WITHOUT Christi',
      'Our socks turn entirely black',
      'There’s an 85° cake',
      'Acelyn says school is HARD',
      'Emma covers one eye with side bangs',
      'Emma doesn’t come down until food is ready',
      'The kids play Brawl Stars',
      'Ryan asks for more screen time on his iPad',
      'Dean makes Ryan cry',
      'Andrew doesn’t put Tori down',
      'Pauline tells everyone Tori is a corgi',
      'Someone mentions Tori is $3000',
      'Co Lan asks both Bryan and Mimi if they are dating',
      'Co Nhi asks for solo photos and her hand is on her hip',
      'Vietnamese food is playing on the TV',
      'No one steals in White Elephant (can’t be us)',
      'Ong Ba Noi take gifts that are not meant for them',
      'Ong Noi gives at least $100',
      'Co Le brings out special juice containers',
      'Pauline takes all the leftovers',
      'There is a heavenly cake',
      'Derek goes to the side room and closes the door behind him'
    ]) with ordinality as x(t, ord);
  end if;
end $$;
