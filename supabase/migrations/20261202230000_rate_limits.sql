-- Request limits for public endpoints that create Stripe sessions or records (lib/rate-limit.ts).
-- Keys are hashes of the route and the caller's IP address; raw addresses are never stored.
begin;

create table public.rate_limits (
  key text primary key check (key ~ '^[a-z-]+:[0-9a-f]{64}$'),
  window_start timestamptz not null,
  hits integer not null check (hits >= 0)
);
create index rate_limits_window_idx on public.rate_limits (window_start);

alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;

-- Counts one request in a fixed window and says whether it's still within the limit. Atomic, so
-- requests arriving together can't all slip under it.
create or replace function public.hit_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hits integer;
begin
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update
    set hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
        window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end;
$$;

revoke all on function public.hit_rate_limit(text, integer, integer) from public, anon, authenticated;

commit;
