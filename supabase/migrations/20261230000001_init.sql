-- DormLoop schema.
-- The browser never reads these tables: all reads and writes go through the Next.js
-- route handlers, which use the service role. The only thing the anon key can see is
-- `pulse`, a table of change counters that drives realtime without exposing rooms or devices.

create table dorms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  admin_secret_hash text not null,
  is_demo boolean not null default false,
  demo_reset_at timestamptz,
  created_at timestamptz not null default now()
);

create table laundries (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references dorms(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  code text not null unique,
  -- Minutes a finished load may sit before the next person may move it. NULL = never.
  overdue_minutes int check (overdue_minutes between 1 and 240),
  -- Optimistic lock for every state change in this laundry.
  version int not null default 0,
  created_at timestamptz not null default now()
);
create index on laundries (dorm_id);

create table machines (
  id uuid primary key default gen_random_uuid(),
  laundry_id uuid not null references laundries(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 20),
  kind text not null check (kind in ('washer', 'dryer')),
  status text not null default 'free' check (status in ('free', 'busy', 'done', 'broken')),
  started_at timestamptz,
  busy_until timestamptz,
  holder_device text, -- SHA-256 of the device id, never the id itself
  holder_room text,
  position int not null default 0,
  check ((status in ('busy', 'done')) = (holder_device is not null and busy_until is not null))
);
create index on machines (laundry_id);
create index on machines (busy_until) where status = 'busy';

create table queue (
  id uuid primary key default gen_random_uuid(),
  laundry_id uuid not null references laundries(id) on delete cascade,
  kind text not null check (kind in ('washer', 'dryer')),
  device_id text not null, -- SHA-256
  room text not null,
  created_at timestamptz not null default now(),
  called_at timestamptz,
  unique (laundry_id, kind, device_id)
);

create table items (
  id uuid primary key default gen_random_uuid(),
  dorm_id uuid not null references dorms(id) on delete cascade,
  type text not null check (type in ('offer', 'request')),
  title text not null check (char_length(title) between 1 and 80),
  room text not null,
  device_id text not null, -- SHA-256
  created_at timestamptz not null default now(),
  closed_at timestamptz
);
create index on items (dorm_id, created_at desc) where closed_at is null;

create table events (
  id bigint generated always as identity primary key,
  laundry_id uuid not null references laundries(id) on delete cascade,
  machine_id uuid references machines(id) on delete set null,
  type text not null,
  minutes int, -- planned length for 'start', idle time after the end for 'collect' and 'move'
  at timestamptz not null default now()
);
create index on events (laundry_id, at desc);

create table push_subs (
  endpoint text primary key,
  device_id text not null, -- SHA-256
  p256dh text not null,
  auth text not null,
  lang text not null default 'uk' check (lang in ('uk', 'en')),
  created_at timestamptz not null default now()
);
create index on push_subs (device_id);

create table pulse (
  topic uuid primary key, -- a laundry id or a dorm id
  rev bigint not null default 1
);

-- Realtime ---------------------------------------------------------------

create function bump_pulse(p_topic uuid) returns void language sql set search_path = public as $$
  insert into pulse (topic) values (p_topic)
  on conflict (topic) do update set rev = pulse.rev + 1;
$$;

create function on_items_change() returns trigger language plpgsql set search_path = public as $$
begin
  perform bump_pulse(coalesce(new.dorm_id, old.dorm_id));
  return null;
end $$;
create trigger items_pulse after insert or update or delete on items
  for each row execute function on_items_change();

create function on_laundry_change() returns trigger language plpgsql set search_path = public as $$
begin
  perform bump_pulse(new.id);
  return null;
end $$;
create trigger laundries_pulse after insert or update on laundries
  for each row execute function on_laundry_change();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table pulse;
  end if;
end $$;

-- Atomic commit of one state transition ----------------------------------
-- The app computes the next state in TypeScript and sends it with the version it read.
-- Returns false when somebody else got there first; the app then reloads and retries.

create function commit_laundry(
  p_laundry uuid, p_version int, p_machines jsonb, p_queue jsonb, p_events jsonb
) returns boolean language plpgsql set search_path = public as $$
begin
  update laundries set version = version + 1 where id = p_laundry and version = p_version;
  if not found then return false; end if;

  update machines m set
    status = x.status, started_at = x.started_at, busy_until = x.busy_until,
    holder_device = x.holder_device, holder_room = x.holder_room
  from jsonb_to_recordset(p_machines) as x(
    id uuid, status text, started_at timestamptz, busy_until timestamptz,
    holder_device text, holder_room text)
  where m.id = x.id and m.laundry_id = p_laundry;

  delete from queue where laundry_id = p_laundry
    and id not in (select (q->>'id')::uuid from jsonb_array_elements(p_queue) q);
  insert into queue (id, laundry_id, kind, device_id, room, created_at, called_at)
  select x.id, p_laundry, x.kind, x.device_id, x.room, x.created_at, x.called_at
  from jsonb_to_recordset(p_queue) as x(
    id uuid, kind text, device_id text, room text, created_at timestamptz, called_at timestamptz)
  on conflict (id) do update set called_at = excluded.called_at;

  insert into events (laundry_id, machine_id, type, minutes, at)
  select p_laundry, x.machine_id, x.type, x.minutes, x.at
  from jsonb_to_recordset(p_events) as x(machine_id uuid, type text, minutes int, at timestamptz);
  return true;
end $$;

-- Bump the version after a structural change (machine added or removed).
create function touch_laundry(p_laundry uuid) returns void language sql set search_path = public as $$
  update laundries set version = version + 1 where id = p_laundry;
$$;

-- Row Level Security ------------------------------------------------------

alter table dorms enable row level security;
alter table laundries enable row level security;
alter table machines enable row level security;
alter table queue enable row level security;
alter table items enable row level security;
alter table events enable row level security;
alter table push_subs enable row level security;
alter table pulse enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;

grant select on pulse to anon, authenticated;
create policy "anyone may watch change counters" on pulse for select to anon, authenticated using (true);
create policy "server only" on dorms for all to service_role using (true) with check (true);
create policy "server only" on laundries for all to service_role using (true) with check (true);
create policy "server only" on machines for all to service_role using (true) with check (true);
create policy "server only" on queue for all to service_role using (true) with check (true);
create policy "server only" on items for all to service_role using (true) with check (true);
create policy "server only" on events for all to service_role using (true) with check (true);
create policy "server only" on push_subs for all to service_role using (true) with check (true);
create policy "server only" on pulse for all to service_role using (true) with check (true);
