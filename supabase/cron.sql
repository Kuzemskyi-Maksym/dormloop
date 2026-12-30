-- Run once in the Supabase SQL editor AFTER the site is deployed.
-- It calls the site every minute so that "your wash is done" pushes go out
-- even when nobody has the page open. (Vercel's free cron only runs once a day.)
-- Replace the two placeholders. Do not commit the real values.

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('dormloop-tick', '* * * * *', $$
  select net.http_post(
    url := 'https://YOUR-SITE.vercel.app/api/cron',
    headers := '{"Authorization": "Bearer YOUR_CRON_SECRET"}'::jsonb
  );
$$);
