'use client'
import { BankFee } from '@/components/BankFee'
import { ExchangeSync } from '@/components/ExchangeSync'
import { amount } from '@/lib/amount'
import { useEffect, useState, FormEvent } from 'react'
import type { P2PCycle, P2PTrade } from '@/types'
import { supabase } from '@/lib/supabase'
import { fmtVES } from '@/lib/utils'
import { Input } from '@/components/ui/Input'

type Order = P2PTrade & { order_ref: string; origin: string }
export function OrderBook({cycle, onChange, onExit}: {
  cycle: P2PCycle
  onChange: (c: P2PCycle) => void
  onExit: () => void
}) {
  const [orders,setOrders] = useState<Order[]>([])
  const [fees,setFees]=useState<Record<string,string>>({})
  const [version,reload]=useState(0)
  const [side,setSide] = useState<'buy'|'sell'>('buy')
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [ready,setReady] = useState(false)
  const buy = side === 'buy'
  const open = cycle.status === 'active'
  const coins = (n:number) => n.toLocaleString('es-VE',{maximumFractionDigits:8})
  useEffect(()=>{
    let cancelled=false
    async function load(){
      const rows:Order[]=[]
      for(let from=0;;from+=500){
        const {data,error}=await supabase.from('p2p_trades').select('*').eq('cycle_id',cycle.id)
          .order('traded_at',{ascending:false}).order('id').range(from,from+499)
        if(cancelled)return
        if(error){setError(error.message);return}
        rows.push(...data as Order[])
        if(data.length<500)break
      }
      const amounts:Record<string,string>={}
      for(let offset=0;;offset+=500){
        const {data,error}=await supabase.from('p2p_bank_fees').select('trade_id,amount').eq('cycle_id',cycle.id).order('trade_id').range(offset,offset+499)
        if(cancelled)return
        if(error){setError(error.message);return}
        data.forEach(f=>{amounts[f.trade_id]=fmtVES(f.amount)})
        if(data.length<500)break
      }
      setFees(amounts)
      setOrders(rows)
      setReady(true)
    }
    load()
    return ()=>{cancelled=true}
  },[cycle.id,version])
  async function refresh(){
    reload(v=>v+1)
    const {data,error}=await supabase.from('p2p_cycles').select('*').eq('id',cycle.id).single()
    if(error)throw new Error('Recarga para actualizar los saldos.')
    onChange(data as P2PCycle)
  }
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=e.currentTarget
    const fields=new FormData(form)
    const val=(key:string)=>String(fields.get(key)??'').trim()
    const decimal=(key:string)=>amount(val(key),key==='cash'?2:8)
    setError('')
    const reason=val('reason')
    if(reason.length<5){setError('Describe el motivo de la excepción.');return}
    if(['price','coins','cash'].some(k=>!decimal(k)||Number(decimal(k))<=0) || (val('fee')&&!decimal('fee'))){
      setError('Revisa los importes. Usa hasta 2 decimales en el banco y 8 en USDT y precio.');return
    }
    setBusy(true)
    try{
      const {data,error}=await supabase.from('p2p_trades').insert({
        origin:'exception',notes:reason,user_id:cycle.user_id,cycle_id:cycle.id,type:side,order_ref:val('id'),
        exchange:cycle.exchange,fiat:cycle.fiat,price:decimal('price'),
        usdt_amount:decimal('coins'),fiat_amount:decimal('cash'),
        commission_usdt:decimal('fee')||'0',pay_method:val('bank'),
        ...(val('time')?{traded_at:new Date(val('time')).toISOString()}:{})
      }).select().single()
      if(error){setError(error.code==='23505'?'Este ID ya está registrado en la plataforma.':error.message);return}
      setOrders(old=>[data as Order,...old])
      form.reset()
      const res=await supabase.from('p2p_cycles').select('*').eq('id',cycle.id).single()
      if(res.error){setReady(false);setError('Orden guardada. Recarga para actualizar el saldo.');return}
      onChange(res.data as P2PCycle)
    }catch{setError('Se perdió la conexión. Recarga y revisa el historial antes de volver a guardar.')}finally{setBusy(false)}
  }
  const input=(name:string,label:string,digits=8)=><Input name={name} label={label} inputMode="decimal"
    required={name!=='fee'}  placeholder="0" title={'Hasta '+digits+' decimales.'}/>
  return <section className="panel cycle-form p-4 sm:p-6 space-y-5 min-w-0">
    <button disabled={busy} className="text-green-400 text-sm" onClick={onExit}>← Todos los ciclos</button>
    <h1 className="font-semibold text-xl break-words">{cycle.name} · <span className="capitalize">{cycle.exchange}</span></h1>
    <div className="grid gap-3 sm:grid-cols-3 text-sm text-gray-400 [&>div]:bg-[#0c1726] [&>div]:rounded-xl [&>div]:p-4 [&_p]:mt-1">
      <div>Disponible · {cycle.fiat}<p className="font-mono text-xl text-white">{fmtVES(cycle.available_fiat)}</p></div>
      <div>Saldo USDT<p className="font-mono text-xl text-emerald-300">{coins(cycle.available_usdt)}</p></div>
      <div>Órdenes completadas<p className="font-mono text-xl text-white">{orders.length}</p></div>
    </div>
    {open && <ExchangeSync cycle={cycle} onImported={refresh}/>}
    {open && orders.length>0 && <BankFee cycle={cycle} orders={orders.filter(o=>!fees[o.id])} onSaved={refresh}/>}
    {open && <details><summary className="cursor-pointer text-sm text-gray-300">Registrar excepción</summary><form onSubmit={save} className="space-y-4 border-y border-gray-700 py-4">
      <div className="flex gap-2">{(['buy','sell'] as const).map(s=><button key={s} aria-pressed={side===s} type="button" disabled={busy}
        onClick={()=>setSide(s)} className={'rounded-lg px-4 py-2 '+(side===s?'bg-emerald-400 text-black':'bg-gray-800')}>{s==='buy'?'Compra':'Venta'}</button>)}</div>
      <fieldset key={side} disabled={busy} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Input name="reason" label="Motivo de la excepción" placeholder="Ej. orden ausente en el historial" required minLength={5} maxLength={500}/>
        <Input name="id" label="ID de orden" required maxLength={100}/>
        {input('price','Precio · '+cycle.fiat)}
        {input('coins',buy?'USDT netos recibidos':'USDT totales descontados')}
        {input('cash',(buy?'Total pagado · ':'Total recibido · ')+cycle.fiat,2)}
        {input('fee','Comisión incluida · USDT')}
        <Input name="bank" label="Banco o método" required />
        <Input name="time" type="datetime-local" label="Hora local · vacío para ahora" />
      </fieldset>
      <p className="text-sm text-gray-400">Usa los movimientos reales del banco y del exchange. La comisión es informativa. Registra en orden cronológico, con coma decimal. Verifica antes de guardar, las órdenes son definitivas.</p>
      <button disabled={busy||!ready} className="rounded-lg px-4 py-2 bg-green-500 text-black font-semibold disabled:opacity-50">{busy?'Guardando…':buy?'Guardar compra':'Guardar venta'}</button>
    </form></details>}
    {error && <p role="alert" className="text-rose-300 rounded-xl p-3 bg-rose-500/10">{error}</p>}
    <div className="overflow-x-auto max-w-full"><table className="w-full text-left text-sm whitespace-nowrap">
      <thead><tr>{['Orden','Fecha','Tipo','Origen','Precio','USDT','Comisión USDT',cycle.fiat,'Cargo banco','Método'].map(k=><th className="pr-6 pb-3 text-gray-400" key={k}>{k}</th>)}</tr></thead>
      <tbody>{orders.map(o=><tr key={o.id} className="border-t border-gray-800">
        {[o.order_ref,new Date(o.traded_at).toLocaleString('es-VE'),o.type==='buy'?'Compra':'Venta',o.origin==='exchange'?'API verificada':o.origin==='exception'?'Excepción · '+o.notes:'Histórico',coins(o.price),coins(o.usdt_amount),coins(o.commission_usdt),fmtVES(o.fiat_amount),fees[o.id]||'—',o.pay_method].map((x,i)=><td className="pr-6 py-3" key={i}>{x}</td>)}
      </tr>)}</tbody></table></div>
    {ready&&!orders.length&&<p>Sin órdenes todavía.</p>}
    <p className="text-sm text-gray-400">{open?'Cierra desde la lista de ciclos cuando el saldo vuelva a '+coins(cycle.capital_usdt)+' USDT.':'Resultado final · '+fmtVES(cycle.profit_fiat??0)+' '+cycle.fiat}</p>
  </section>
}
