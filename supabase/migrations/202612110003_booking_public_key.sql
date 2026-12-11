create extension if not exists pgsodium;
alter table tracker_private.booking_key add column public_key bytea check(octet_length(public_key)=32);
create or replace function public.book_exchange_orders(packet text, mac text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  envelope jsonb; verifier bytea; uid uuid:=auth.uid(); c public.p2p_cycles; item jsonb;
  old_cycle uuid; imported text[]:='{}'; duplicates text[]:='{}';
  at_time timestamptz; stop_reason text; automatic boolean;
begin
  select public_key into strict verifier from tracker_private.booking_key;
  if uid is null or mac is null or packet is null or length(packet)>2000000 or
      verifier is null or mac !~ '^[a-f0-9]{128}$' or
      not pgsodium.crypto_sign_verify_detached(decode(mac,'hex'),convert_to(packet,'UTF8'),verifier) then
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

-- The initial signing seed was generated solely for the previous deployment step.
alter table tracker_private.booking_key drop column secret;
