-- Demo dorm. Everything here is made up and is labelled as a demo in the interface.
-- reset_demo() rebuilds it when the last reset is more than an hour old.

create function reset_demo(p_force boolean default false) returns boolean
language plpgsql set search_path = public as $$
declare
  d uuid := '00000000-0000-4000-8000-000000000001';
  l uuid := '00000000-0000-4000-8000-000000000002';
  m text := '00000000-0000-4000-8000-0000000001';
  last_reset timestamptz;
begin
  -- The admin secret of the demo is the public word "demo".
  insert into dorms (id, name, admin_secret_hash, is_demo)
  values (d, 'Demo dorm', encode(sha256('demo'::bytea), 'hex'), true)
  on conflict (id) do nothing;

  select demo_reset_at into last_reset from dorms where id = d for update;
  if not p_force and last_reset > now() - interval '1 hour' then return false; end if;
  update dorms set demo_reset_at = now(), name = 'Demo dorm' where id = d;

  delete from laundries where dorm_id = d and id <> l;
  insert into laundries (id, dorm_id, name, code, overdue_minutes)
  values (l, d, 'Demo laundry', 'demo', 15)
  on conflict (id) do update set
    name = excluded.name, overdue_minutes = excluded.overdue_minutes, version = laundries.version + 1;

  delete from queue where laundry_id = l;
  delete from events where laundry_id = l;
  delete from machines where laundry_id = l;
  delete from items where dorm_id = d;

  insert into machines (id, laundry_id, label, kind, status, started_at, busy_until, holder_device, holder_room, position)
  values
    ((m || '01')::uuid, l, '1', 'washer', 'free', null, null, null, null, 1),
    ((m || '02')::uuid, l, '2', 'washer', 'busy', now() - interval '37 min', now() + interval '23 min', 'demo-a', '214', 2),
    ((m || '03')::uuid, l, '3', 'washer', 'done', now() - interval '81 min', now() - interval '21 min', 'demo-b', '307', 3),
    ((m || '04')::uuid, l, '4', 'washer', 'broken', null, null, null, null, 4),
    ((m || '05')::uuid, l, '5', 'dryer', 'busy', now() - interval '12 min', now() + interval '48 min', 'demo-c', '118', 5);

  insert into items (dorm_id, type, title, room, device_id, created_at) values
    (d, 'offer', 'Праска / Iron', '214', 'demo-a', now() - interval '3 hours'),
    (d, 'offer', 'Подовжувач 5 м / Extension cord, 5 m', '118', 'demo-c', now() - interval '1 day'),
    (d, 'request', 'Сушарка для білизни / Drying rack', '307', 'demo-b', now() - interval '40 min');

  -- A synthetic week so that the statistics page is not empty.
  insert into events (laundry_id, machine_id, type, minutes, at)
  select l, (m || '0' || (1 + (h + day + k) % 3))::uuid, 'start', 60, t
  from generate_series(0, 6) day,
       generate_series(7, 23) h,
       generate_series(1, case when h between 18 and 21 then 1 + (h * 2 + day) % 3 when (h + day * 3) % 4 = 0 then 1 else 0 end) k,
       lateral (select (date_trunc('day', now() at time zone 'Europe/Kyiv') - make_interval(days => day)
                        + make_interval(hours => h, mins => 10 * k)) at time zone 'Europe/Kyiv' as t) s
  where t < now();
  insert into events (laundry_id, machine_id, type, minutes, at)
  select laundry_id, machine_id, 'collect', (extract(epoch from at)::bigint / 3600 % 5 * 7)::int, at + interval '65 min'
  from events where laundry_id = l and type = 'start' and at < now() - interval '2 hours';
  return true;
end $$;

revoke execute on function reset_demo(boolean) from public, anon, authenticated;
grant execute on function reset_demo(boolean) to service_role;
