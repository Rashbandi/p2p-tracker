-- USDT = actual inventory movement, fiat = actual bank movement.
-- Fees are included in the movements and recorded separately for reporting.
alter table public.p2p_trades add column order_ref text;
create unique index p2p_order_once on public.p2p_trades(user_id,exchange,lower(btrim(order_ref)));
alter table public.p2p_cycles
  add column available_fiat numeric(20,2),
  add column available_usdt numeric(20,8);
-- This migration is for a fresh ledger only.
do $$ begin
 if exists(select 1 from public.p2p_cycles) then raise exception 'Reconcile existing cycles first'; end if;
end $$;

create function public.p2p_balance_cycle() returns trigger
language plpgsql set search_path = '' as $$
declare cash numeric; coins numeric;
begin
 if tg_op='INSERT' then
   if new.status <> 'active' or not (new.capital_fiat>0 and new.capital_fiat<'Infinity'::numeric and new.capital_usdt>=0 and new.capital_usdt<'Infinity'::numeric) then
     raise exception 'Capital inicial inválido';
   end if;
 else
   if old.status='closed' or (old.id,old.user_id,old.fiat,old.exchange,old.capital_fiat,old.capital_usdt)
     is distinct from (new.id,new.user_id,new.fiat,new.exchange,new.capital_fiat,new.capital_usdt)
   then raise exception 'Ciclo cerrado o datos iniciales modificados'; end if;
 end if;
 select coalesce(sum(case when type='buy' then -fiat_amount else fiat_amount end),0),
        coalesce(sum(case when type='buy' then usdt_amount else -usdt_amount end),0)
 into cash,coins from public.p2p_trades where cycle_id=new.id and user_id=new.user_id;
 new.available_fiat:=new.capital_fiat+cash;
 new.available_usdt:=new.capital_usdt+coins;
 if new.available_fiat<0 or new.available_usdt<0 then raise exception 'Saldo insuficiente en el ciclo'; end if;
 if new.status='closed' then
   if coins<>0 then raise exception 'Para cerrar, el saldo USDT debe coincidir con el inicial'; end if;
   new.closed_at:=now();
   new.closed_fiat:=new.available_fiat;
   new.profit_fiat:=cash;
   new.roi_pct:=round(cash*100/new.capital_fiat,4);
 else
   new.closed_at:=null; new.closed_fiat:=null; new.profit_fiat:=null; new.roi_pct:=null;
 end if;
 return new;
end $$;
create trigger balance_cycle before insert or update on public.p2p_cycles
for each row execute function public.p2p_balance_cycle();

create function public.p2p_book_order() returns trigger
language plpgsql set search_path = '' as $$
declare c public.p2p_cycles;
begin
 if tg_when='BEFORE' then
   select * into c from public.p2p_cycles where id=new.cycle_id and user_id=new.user_id and user_id=auth.uid() for update;
   if not found or c.status<>'active' then raise exception 'Ciclo no disponible'; end if;
   new.exchange:=c.exchange; new.fiat:=c.fiat;
   new.order_ref:=btrim(new.order_ref);
   if coalesce(new.order_ref,'')='' or not (new.price>0 and new.price<'Infinity'::numeric and new.fiat_amount>0 and new.fiat_amount<'Infinity'::numeric and new.usdt_amount>0 and new.usdt_amount<'Infinity'::numeric and new.commission_usdt>=0 and new.commission_usdt<'Infinity'::numeric)
   then raise exception 'Revisa el ID y los importes'; end if;
   if new.type='sell' and new.commission_usdt>=new.usdt_amount then raise exception 'Comisión excesiva'; end if;
   if exists(select 1 from public.p2p_trades where cycle_id=c.id and traded_at>new.traded_at) then raise exception 'Registra las órdenes en orden cronológico'; end if;
 else
   update public.p2p_cycles set updated_at=now() where id=new.cycle_id and user_id=new.user_id;
   if not found then raise exception 'No se pudo actualizar el saldo'; end if;
 end if;
 return new;
end $$;
create trigger check_order before insert on public.p2p_trades for each row execute function public.p2p_book_order();
create trigger book_order after insert on public.p2p_trades for each row execute function public.p2p_book_order();
-- Preserve completed orders against accidental changes from the API.
create policy ledger_no_update on public.p2p_trades as restrictive for update to authenticated using (false);
create policy ledger_no_delete on public.p2p_trades as restrictive for delete to authenticated using (false);
create policy ledger_keep_cycles on public.p2p_cycles as restrictive for delete to authenticated using (false);
