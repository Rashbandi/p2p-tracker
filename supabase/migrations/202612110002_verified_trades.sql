-- Rows created by previous clients retain their unverified historical provenance.
alter table public.p2p_trades add column origin text not null default 'historical'
  check(origin in ('historical','exception','exchange'));
alter table public.p2p_trades alter column origin set default 'exception';
alter table public.p2p_cycles add column auto_api boolean not null default false;
create policy require_exception on public.p2p_trades as restrictive for insert to authenticated
with check(origin='exception' and length(btrim(coalesce(notes,''))) between 5 and 500);

create schema if not exists tracker_private;
revoke all on schema tracker_private from public,anon,authenticated;
create table tracker_private.booking_key(singleton boolean primary key check(singleton), secret bytea not null);
insert into tracker_private.booking_key values(true,extensions.gen_random_bytes(32));
revoke all on tracker_private.booking_key from public,anon,authenticated;

-- The application attests only to normalized data it has fetched from the provider.
-- Its private MAC is never returned to the browser. The DB independently enforces ownership.
create function public.book_exchange_orders(packet text, mac text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  envelope jsonb; secret_key bytea; uid uuid:=auth.uid(); c public.p2p_cycles; item jsonb;
  old_cycle uuid; imported text[]:='{}'; duplicates text[]:='{}';
  at_time timestamptz; stop_reason text; automatic boolean;
begin
  select secret into strict secret_key from tracker_private.booking_key;
  if uid is null or mac is null or packet is null or length(packet)>2000000 or
      mac<>encode(extensions.hmac(convert_to(packet,'UTF8'),secret_key,'sha256'),'hex') then
    raise exception 'Firma de servidor requerida' using errcode='42501'; end if;
  envelope:=packet::jsonb;
  if (envelope->>'userId')::uuid is distinct from uid or abs(extract(epoch from now())-(envelope->>'issued')::bigint)>90 then
    raise exception 'Solicitud vencida' using errcode='42501'; end if;
  select * into strict c from public.p2p_cycles where id=(envelope->>'cycleId')::uuid and user_id=uid for update;
  if c.status<>'active' or c.exchange<>envelope->>'venue' then raise exception 'Ciclo no disponible'; end if;
  perform 1 from public.p2p_connections where user_id=uid and exchange=c.exchange
    and updated_at=(envelope->>'connection')::timestamptz for share;
  if not found then raise exception 'La conexión cambió. Actualiza las órdenes.'; end if;
  automatic:=(envelope->>'automatic')::boolean;
  if automatic and not c.auto_api then raise exception 'Importación automática desactivada'; end if;
  for item in select value from jsonb_array_elements(envelope->'orders') order by value->>'time',value->>'id' loop
    at_time:=(item->>'time')::timestamptz;
    if item->>'fiat'<>c.fiat or at_time<c.opened_at or at_time>now() then raise exception 'Orden fuera del ciclo'; end if;
    select cycle_id into old_cycle from public.p2p_trades where user_id=uid and exchange=c.exchange and lower(btrim(order_ref))=item->>'id';
    if found then duplicates:=array_append(duplicates,item->>'id'); continue; end if;
    if automatic and exists(select 1 from public.p2p_cycles other where other.user_id=uid and other.id<>c.id and
      other.exchange=c.exchange and other.fiat=c.fiat and other.opened_at<=at_time and (other.closed_at is null or other.closed_at>=at_time))
    then stop_reason:='Elige el ciclo de esta orden antes de continuar.'; exit; end if;
    begin
      insert into public.p2p_trades(user_id,cycle_id,type,fiat,exchange,price,fiat_amount,usdt_amount,commission_usdt,order_ref,pay_method,traded_at,origin)
      values(uid,c.id,item->>'side',c.fiat,c.exchange,(item->>'price')::numeric,(item->>'cash')::numeric,(item->>'movement')::numeric,
        (item->>'fee')::numeric,item->>'id',item->>'bank',at_time,'exchange');
      imported:=array_append(imported,item->>'id');
    exception when unique_violation then duplicates:=array_append(duplicates,item->>'id');
      when raise_exception then stop_reason:=sqlerrm; exit;
    end;
  end loop;
  return jsonb_build_object('imported',imported,'duplicates',duplicates,'reason',stop_reason);
end $$;
revoke all on function public.book_exchange_orders(text,text) from public,anon;
grant execute on function public.book_exchange_orders(text,text) to authenticated;

-- Bank debits stay separate from the amounts reported by the exchange.
create table public.p2p_bank_fees(
  trade_id uuid primary key references public.p2p_trades(id),
  cycle_id uuid not null references public.p2p_cycles(id),
  user_id uuid not null references auth.users(id),
  amount numeric(20,2) not null check(amount>0 and amount<'Infinity'::numeric),
  reference text not null check(length(btrim(reference)) between 1 and 120),
  created_at timestamptz not null default now()
);
create index p2p_bank_fees_cycle on public.p2p_bank_fees(cycle_id);
alter table public.p2p_bank_fees enable row level security;
revoke all on public.p2p_bank_fees from public,anon,authenticated;
grant select,insert on public.p2p_bank_fees to authenticated;
create policy own_fee on public.p2p_bank_fees for select to authenticated using(user_id=auth.uid());
create policy add_own_fee on public.p2p_bank_fees for insert to authenticated with check(user_id=auth.uid());
create function public.p2p_apply_bank_fee() returns trigger language plpgsql set search_path='' as $$
begin
  if tg_when='BEFORE' then
    perform 1 from public.p2p_cycles c join public.p2p_trades t on t.cycle_id=c.id and t.user_id=c.user_id
      where c.id=new.cycle_id and t.id=new.trade_id and c.user_id=new.user_id and c.user_id=auth.uid() and c.status='active'
      for update of c;
    if not found then raise exception 'Selecciona una orden de tu ciclo activo';end if;
  else
    update public.p2p_cycles set updated_at=now() where id=new.cycle_id and user_id=new.user_id;
    if not found then raise exception 'Ciclo no disponible'; end if;
  end if;
  return new;
end $$;
create trigger validate_fee before insert on public.p2p_bank_fees for each row execute function public.p2p_apply_bank_fee();
create trigger apply_fee after insert on public.p2p_bank_fees for each row execute function public.p2p_apply_bank_fee();
create or replace function public.p2p_balance_cycle() returns trigger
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
 cash:=cash-(select coalesce(sum(amount),0) from public.p2p_bank_fees where cycle_id=new.id and user_id=new.user_id);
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
