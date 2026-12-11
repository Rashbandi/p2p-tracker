create table public.p2p_connections (
  user_id uuid not null references auth.users(id) on delete cascade,
  exchange text not null check (exchange in ('binance','bybit')),
  encrypted_credentials text not null check (length(encrypted_credentials) between 24 and 2048),
  updated_at timestamptz not null default now(),
  primary key(user_id,exchange)
);
alter table public.p2p_connections enable row level security;
revoke all on public.p2p_connections from public, anon;
grant select,insert,update,delete on public.p2p_connections to authenticated;
create policy own_connections on public.p2p_connections for all to authenticated
using (user_id=(select auth.uid())) with check (user_id=(select auth.uid()));
