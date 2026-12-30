-- Last seven days of one laundry, aggregated in the database.
-- dow: 1 = Monday … 7 = Sunday, hours in Kyiv time.
create function laundry_stats(p_laundry uuid) returns jsonb
language sql stable set search_path = public as $$
  with week as (
    select type, minutes, at at time zone 'Europe/Kyiv' as t
    from events where laundry_id = p_laundry and at > now() - interval '7 days' and at <= now()
  )
  select jsonb_build_object(
    'starts', (select count(*) from week where type = 'start'),
    'moved', (select count(*) from week where type = 'move'),
    'idle', (select percentile_cont(0.5) within group (order by minutes) from week where type in ('collect', 'move')),
    'heat', coalesce((select jsonb_agg(jsonb_build_object('dow', dow, 'hour', hour, 'n', n) order by dow, hour) from (
      select extract(isodow from t)::int dow, extract(hour from t)::int as hour, count(*)::int n
      from week where type = 'start' group by 1, 2) h), '[]'::jsonb)
  );
$$;
revoke execute on function laundry_stats(uuid) from public, anon, authenticated;
grant execute on function laundry_stats(uuid) to service_role;
