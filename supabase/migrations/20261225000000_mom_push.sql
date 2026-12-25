-- Timer alerts for the Task Manager app. Everything here is prefixed mom_push so it can share a project.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create table public.mom_push_alerts (
  id bigint generated always as identity primary key,
  device uuid not null,
  subscription jsonb not null,
  title text not null,
  body text not null,
  fire_at timestamptz not null
);
create index mom_push_alerts_fire_at on public.mom_push_alerts (fire_at);
create index mom_push_alerts_device on public.mom_push_alerts (device);

create table public.mom_push_keys (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null
);

-- No policies: only the notification service can read or write these.
alter table public.mom_push_alerts enable row level security;
alter table public.mom_push_keys enable row level security;
revoke all on public.mom_push_alerts, public.mom_push_keys from anon, authenticated;
grant select, insert, update, delete on public.mom_push_alerts, public.mom_push_keys to service_role;

create function public.mom_push_replace(p_device uuid, p_alerts jsonb) returns void
language sql set search_path = '' as $$
  delete from public.mom_push_alerts where device = p_device;
  insert into public.mom_push_alerts (device, subscription, title, body, fire_at)
  select p_device, a->'subscription', a->>'title', a->>'body', (a->>'fire_at')::timestamptz
  from jsonb_array_elements(p_alerts) a;
$$;

create function public.mom_push_take_due() returns table (subscription jsonb, title text, body text, fire_at timestamptz)
language sql set search_path = '' as $$
  delete from public.mom_push_alerts a where a.fire_at <= now()
  returning a.subscription, a.title, a.body, a.fire_at;
$$;
revoke execute on function public.mom_push_replace(uuid, jsonb), public.mom_push_take_due() from public, anon, authenticated;
grant execute on function public.mom_push_replace(uuid, jsonb), public.mom_push_take_due() to service_role;

-- Look every 5 seconds; call the service only when an alert is due.
select cron.schedule('mom-push', '5 seconds', $$
  select net.http_post(
    url := 'https://hlytspegncsvyqhbrahv.supabase.co/functions/v1/mom-push',
    body := '{"due":true}'::jsonb
  ) where exists (select 1 from public.mom_push_alerts where fire_at <= now());
$$);

-- That job logs each run, so clear its own old log lines every night.
select cron.schedule('mom-push-tidy', '17 8 * * *', $$
  delete from cron.job_run_details
  where end_time < now() - interval '1 day'
    and jobid in (select jobid from cron.job where jobname in ('mom-push', 'mom-push-tidy'));
$$);
