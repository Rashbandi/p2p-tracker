'use client'
import { useEffect, useState, FormEvent } from 'react'
import type { P2PCycle, P2PTrade } from '@/types'
import { supabase } from '@/lib/supabase'
import { fmtVES } from '@/lib/utils'
import { Input } from '@/components/ui/Input'

type Order = P2PTrade & { order_ref: string }
export function OrderBook({cycle, onChange, onExit}: {
  cycle: P2PCycle
  onChange: (c: P2PCycle) => void
  onExit: () => void
}) {
  const [orders,setOrders] = useState<Order[]>([])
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
      setOrders(rows)
      setReady(true)
    }
    load()
    return ()=>{cancelled=true}
  },[cycle.id])
  async function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=e.currentTarget
    const fields=new FormData(form)
    const val=(key:string)=>String(fields.get(key)??'').trim()
    const decimal=(key:string)=>val(key).replace(',','.')
    setError('')
    setBusy(true)
    try{
      const {data,error}=await supabase.from('p2p_trades').insert({
        user_id:cycle.user_id,cycle_id:cycle.id,type:side,order_ref:val('id'),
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
    }finally{setBusy(false)}
  }
  const input=(name:string,label:string,digits=8)=><Input name={name} label={label} inputMode="decimal"
    required={name!=='fee'} pattern={'[0-9]+([.,][0-9]{1,'+digits+'})?'} placeholder="0" title={'Sin separadores de miles. Hasta '+digits+' decimales.'}/>
  return <section className="rounded-2xl bg-gray-900 border border-gray-700 p-5 text-gray-200 space-y-5">
    <button disabled={busy} className="text-green-400 text-sm" onClick={onExit}>← Todos los ciclos</button>
    <h1 className="font-semibold text-xl">{cycle.name} · {cycle.exchange}</h1>
    <div className="grid gap-3 sm:grid-cols-3">
      <div>Disponible · {cycle.fiat}<p className="font-mono text-xl">{fmtVES(cycle.available_fiat)}</p></div>
      <div>Saldo USDT<p className="font-mono text-xl text-emerald-300">{coins(cycle.available_usdt)}</p></div>
      <div>Órdenes completadas<p className="font-mono text-xl">{orders.length}</p></div>
    </div>
    {open && <form onSubmit={save} className="space-y-4 border-y border-gray-700 py-4">
      <div className="flex gap-2">{(['buy','sell'] as const).map(s=><button key={s} type="button" disabled={busy}
        onClick={()=>setSide(s)} className={'rounded-lg px-4 py-2 '+(side===s?'bg-emerald-400 text-black':'bg-gray-800')}>{s==='buy'?'Compra':'Venta'}</button>)}</div>
      <fieldset key={side} disabled={busy} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <Input name="id" label="ID de orden" required maxLength={100}/>
        {input('price','Precio · '+cycle.fiat)}
        {input('coins',buy?'USDT netos recibidos':'USDT totales descontados')}
        {input('cash',(buy?'Total pagado · ':'Total recibido · ')+cycle.fiat,2)}
        {input('fee','Comisión incluida · USDT')}
        <Input name="bank" label="Banco o método" required />
        <Input name="time" type="datetime-local" label="Hora local · vacío para ahora" />
      </fieldset>
      <p className="text-xs text-gray-400">Usa los movimientos reales del banco y del exchange. La comisión es informativa. Registra en orden cronológico, sin separadores de miles. Verifica antes de guardar, las órdenes son definitivas.</p>
      <button disabled={busy||!ready} className="rounded-lg px-4 py-2 bg-green-500 text-black font-semibold disabled:opacity-50">{busy?'Guardando…':buy?'Guardar compra':'Guardar venta'}</button>
    </form>}
    {error && <p role="alert" className="text-rose-400">{error}</p>}
    <div className="overflow-x-auto"><table className="w-full text-left text-sm whitespace-nowrap">
      <thead><tr>{['Orden','Fecha','Tipo','Precio','USDT','Comisión USDT',cycle.fiat,'Método'].map(k=><th className="pr-6 pb-3 text-gray-400" key={k}>{k}</th>)}</tr></thead>
      <tbody>{orders.map(o=><tr key={o.id} className="border-t border-gray-800">
        {[o.order_ref,new Date(o.traded_at).toLocaleString('es-VE'),o.type==='buy'?'Compra':'Venta',coins(o.price),coins(o.usdt_amount),coins(o.commission_usdt),fmtVES(o.fiat_amount),o.pay_method].map((x,i)=><td className="pr-6 py-3" key={i}>{x}</td>)}
      </tr>)}</tbody></table></div>
    {ready&&!orders.length&&<p>Sin órdenes todavía.</p>}
    <p className="text-sm text-gray-400">{open?'Cierra desde la lista de ciclos cuando el saldo vuelva a '+coins(cycle.capital_usdt)+' USDT.':'Resultado final · '+fmtVES(cycle.profit_fiat??0)+' '+cycle.fiat}</p>
  </section>
}
