'use client'
import {useEffect,useState,type FormEvent} from 'react'
import {supabase} from '@/lib/supabase'
import type {ExecutedOrder} from '@/lib/exchanges/history'
import type {P2PCycle} from '@/types'

const localDay=()=>new Date(Date.now()-4*3600000).toISOString().slice(0,10)
const format=(value:string)=>Number(value).toLocaleString('es-VE',{maximumFractionDigits:8})
type Result={connected?:boolean;orders?:ExecutedOrder[];duplicates?:number;review?:number;imported?:number;alreadyRegistered?:boolean;reason?:string;error?:string}

export function ExchangeSync({cycle,onImported}:{cycle:P2PCycle;onImported:()=>Promise<void>}) {
  const [connected,setConnected]=useState<boolean|null>(null)
  const [busy,setBusy]=useState(false)
  const [notice,setNotice]=useState('')
  const [date,setDate]=useState(localDay)
  const [hour,setHour]=useState('')
  const [orders,setOrders]=useState<ExecutedOrder[]>([])
  const [review,setReview]=useState<ExecutedOrder|null>(null)
  const exchange=cycle.exchange
  const label=exchange==='binance'?'Binance':'Bybit'
  async function call(action:string,data:object={}):Promise<Result>{
    return post({action,exchange,...data})
  }
  async function post(payload:object):Promise<Result>{
    const response=await fetch('/api/p2p-sync',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload),cache:'no-store'})
    const result=await response.json()
    if(!response.ok)throw new Error(result.error||'El servicio no está disponible.')
    return result
  }
  useEffect(()=>{
    let active=true
    call('status').then(r=>{if(active)setConnected(!!r.connected)}).catch(()=>{if(active)setNotice('No se pudo cargar la conexión. Recarga para volver a intentar.')})
    return ()=>{active=false}
  },[exchange])
  async function run(task:()=>Promise<void>){
    if(busy)return
    setBusy(true);setNotice('')
    try{await task()}catch(e){setNotice(e instanceof Error?e.message:'No se pudo completar la solicitud.')}
    finally{setBusy(false)}
  }
  function connect(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=e.currentTarget, fields=new FormData(form)
    const key=String(fields.get('apiKey')).trim(),secret=String(fields.get('apiSecret')).trim()
    form.reset()
    run(async()=>{await call('connect',{key,secret});setConnected(true)})
  }
  function lookup(){
    run(async()=>{
      setOrders([]);setReview(null)
      const from=Date.parse(date+'T'+(hour||'00')+':00:00-04:00')
      const to=from+(hour?3600000:86400000)-1
      const r=await call('history',{cycleId:cycle.id,from,to})
      setOrders(r.orders||[])
      if(r.imported)await onImported()
      setNotice([r.imported?r.imported+' importadas por API.':'',r.reason,r.orders?.length?'Selecciona una orden para revisar sus importes.':'Sin órdenes nuevas para este intervalo.',
        r.duplicates?r.duplicates+' ya registradas.':'',r.review?r.review+' requieren revisión en el exchange por datos incompletos.':''].filter(Boolean).join(' '))
    })
  }
  useEffect(()=>{
    if(connected) lookup()
    // Automatically load today's orders once when opening a connected cycle.
    // Changing the time range is applied with Buscar órdenes.
  },[connected,cycle.id])
  function book(o:ExecutedOrder){
    run(async()=>{
      const result=await post({cycleId:cycle.id,orderId:o.id})
      setOrders(prev=>prev.filter(row=>row.id!==o.id));setReview(null)
      await onImported()
      setNotice(result.alreadyRegistered?'Esta orden ya estaba registrada.':'Orden incorporada. Saldos actualizados.')
    })
  }
  const field='w-full rounded-xl border border-gray-600 bg-gray-900 p-3 text-sm'
  return <section className="border-y border-gray-700 py-5 space-y-4">
    <div className="flex justify-between items-center gap-3 flex-wrap">
      <h2 className="text-lg font-semibold text-white">Órdenes de {label}</h2>
      {connected&&<button disabled={busy} className="text-sm text-gray-400" onClick={()=>run(async()=>{
        await call('disconnect');setConnected(false);setOrders([]);setReview(null);setNotice('Conexión eliminada del tracker.')
      })}>Desconectar</button>}
    </div>
    {connected===false&&<details className="rounded-xl bg-gray-800 p-4">
      <summary className="cursor-pointer font-semibold text-green-300">Conectar {label}</summary>
      <p className="my-3 text-sm text-gray-300">Crea una clave HMAC de solo lectura en {label}. La app verificará el historial P2P y guardará las credenciales cifradas en tu perfil.</p>
      <form onSubmit={connect} autoComplete="off" className="grid sm:grid-cols-2 gap-4">
        <label>API key<input className={field} name="apiKey" type="password" required autoComplete="off"/></label>
        <label>API secret<input className={field} name="apiSecret" type="password" required autoComplete="new-password"/></label>
        <button className="action justify-self-start" disabled={busy}>{busy?'Verificando…':'Verificar y conectar'}</button>
      </form></details>}
    {connected===true&&<>
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" disabled={busy} checked={cycle.auto_api} onChange={e=>{
          const enabled=e.target.checked
          run(async()=>{
            const {error}=await supabase.from('p2p_cycles').update({auto_api:enabled}).eq('id',cycle.id).select('id').single()
            if(error)throw new Error('No se pudo guardar la preferencia.')
            await onImported()
            setNotice(enabled?'Activado. Busca las órdenes para importar las que tengan un único ciclo elegible.':'Se pedirá confirmación al importar.')
          })
        }}/>Importar al consultar si solo hay un ciclo elegible
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label>Día en Venezuela<input disabled={busy} className={field} type="date" value={date} max={localDay()} onChange={e=>{setDate(e.target.value);setOrders([]);setReview(null)}}/></label>
        <label>Horario<select disabled={busy} className={field} value={hour} onChange={e=>{setHour(e.target.value);setOrders([]);setReview(null)}}>
          <option value="">Todo el día</option>{Array.from({length:24},(_,i)=>String(i).padStart(2,'0')).map(h=><option key={h} value={h}>{h}:00 – {h}:59</option>)}</select></label>
        <button className="action" disabled={busy||!date} onClick={lookup}>{busy?'Procesando…':'Buscar órdenes'}</button>
      </div>
      <p className="text-sm text-gray-400">Órdenes completadas de USDT/{cycle.fiat} creadas desde la apertura del ciclo. Regístralas en orden cronológico.</p>
    </>}
    {notice&&<p role="status" className="text-gray-200 rounded-xl bg-gray-800 p-3">{notice}</p>}
    {orders.map(o=><button disabled={busy} key={o.id} onClick={()=>setReview(o)} className="block text-left w-full rounded-xl bg-gray-800 hover:bg-gray-700 p-3">
      <strong>{o.side==='buy'?'Compra':'Venta'} · {format(o.cash)} {o.fiat}</strong> · {format(o.movement)} USDT
      <small className="block text-gray-400">{new Date(o.time).toLocaleString('es-VE',{timeZone:'America/Caracas'})} · {o.id}</small>
    </button>)}
    {review&&<div className="panel p-4 space-y-2">
      <h3 className="font-semibold">Registrar en {cycle.name}</h3>
      <p>{review.side==='buy'?'Compra':'Venta'} · {review.id}</p>
      <p>Precio {format(review.price)} · Total {format(review.cash)} {review.fiat}</p>
      <p>Cantidad {format(review.gross)} · Comisión {format(review.fee)} USDT</p>
      <p className="text-green-300">{review.side==='buy'?'Entrada neta':'Salida total'} · {format(review.movement)} USDT</p>
      <p className="text-sm text-gray-400">Al confirmar, el servidor vuelve a consultar esta orden en el exchange.</p>
      <div className="flex gap-4"><button className="action" disabled={busy} onClick={()=>book(review)}>Confirmar orden</button>
        <button disabled={busy} onClick={()=>setReview(null)}>Cancelar</button></div>
    </div>}
  </section>
}
