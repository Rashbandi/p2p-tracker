import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createServerClient, type SetAllCookies } from '@supabase/ssr'
import { seal, unseal, type Venue } from '@/lib/exchanges/credentials'
import { attest, confirmation, publicVerifier } from '@/lib/exchanges/booking'
import { history, verifyPermissions, ExchangeError } from '@/lib/exchanges/history'

export const runtime='nodejs'
export const maxDuration=60
const day=86400000
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
// Only the public verification key is disclosed. Database provisioning is administrative.
export async function GET(){
  try{return json({algorithm:'Ed25519',publicKey:publicVerifier()})}
  catch{return json({error:'Firma no configurada.'},503)}
}

export async function POST(req:NextRequest) {
  if(req.headers.get('origin')!==req.nextUrl.origin || !req.headers.get('content-type')?.startsWith('application/json'))
    return json({error:'Origen de solicitud inválido.'},403)
  if(Number(req.headers.get('content-length'))>4096)return json({error:'Solicitud demasiado grande.'},413)
  try {
    const jar=await cookies()
    const db=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{
      cookies:{getAll:()=>jar.getAll(),setAll:(list:Parameters<SetAllCookies>[0])=>list.forEach(c=>jar.set(c.name,c.value,c.options))}
    })
    const {data:{user}}=await db.auth.getUser()
    if(!user)return json({error:'Inicia sesión para conectar tu cuenta.'},401)
    const raw=await req.text()
    if(raw.length>4096)return json({error:'Solicitud demasiado grande.'},413)
    let body
    try{body=JSON.parse(raw)}catch{return json({error:'Solicitud inválida.'},400)}
    if(!body || typeof body!=='object')return json({error:'Solicitud inválida.'},400)
    const booking=confirmation(body)
    if(!body.action && !booking)return json({error:'La confirmación requiere solo el ciclo y el ID de la orden.'},400)
    let cycle=null
    if(booking || body.action==='history'){
      const found=await db.from('p2p_cycles').select('id,fiat,opened_at,exchange,auto_api')
        .eq('id',body.cycleId).eq('user_id',user.id).eq('status','active').maybeSingle()
      if(found.error||!found.data)return json({error:'Abre un ciclo activo.'},404)
      cycle=found.data
    }
    const venue:Venue=cycle?.exchange ?? body.exchange
    if(!['binance','bybit'].includes(venue))return json({error:'Selecciona Binance o Bybit.'},400)
    const own=()=>db.from('p2p_connections').select('encrypted_credentials,updated_at').eq('user_id',user.id).eq('exchange',venue).maybeSingle()
    if(body.action==='connect'){
      const {key,secret}=body
      if(![key,secret].every(x=>typeof x==='string'&&/^[A-Za-z0-9_+./=-]{12,256}$/.test(x)))return json({error:'Revisa la API key y el secreto HMAC.'},400)
      const credentials={key,secret}
      await verifyPermissions(venue,credentials)
      const end=Date.now()
      await history(venue,credentials,'VES',end-day,end,true)
      const {error}=await db.from('p2p_connections').upsert({user_id:user.id,exchange:venue,
        encrypted_credentials:seal(credentials,user.id,venue),updated_at:new Date().toISOString()},{onConflict:'user_id,exchange'})
      if(error)throw new Error('storage')
      return json({connected:true})
    }
    if(body.action==='disconnect'){
      const {error}=await db.from('p2p_connections').delete().eq('user_id',user.id).eq('exchange',venue)
      if(error)throw new Error('storage')
      return json({connected:false})
    }
    const link=await own()
    if(link.error)throw new Error('storage')
    if(body.action==='status')return json({connected:!!link.data})
    if(!cycle)return json({error:'Acción desconocida.'},400)
    if(!link.data)return json({error:'Conecta primero tu exchange.'},409)
    // The cookie is only a lookup hint. All ledger fields are fetched again under the owner's key.
    const windowName='p2p-window-'+cycle.id
    const windowHint=jar.get(windowName)?.value.split('.').map(Number)
    const start=booking?windowHint?.[0]:body.from
    const end=booking?windowHint?.[1]:body.to
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end-start>day||end<=start)
      return json({error:'Vuelve a buscar las órdenes para confirmar.'},400)
    const from=Math.max(start,Date.parse(cycle.opened_at)),to=Math.min(end,Date.now())
    if(from>=to)return json({error:'Elige horas posteriores a la apertura del ciclo y anteriores al momento actual.'},400)
    const credentials=unseal(link.data.encrypted_credentials,user.id,venue)
    await verifyPermissions(venue,credentials)
    const result=await history(venue,credentials,cycle.fiat,from,to)
    const write=async(orders:typeof result.orders, automatic:boolean)=>{
      const args=attest(user.id,cycle.id,venue,link.data!.updated_at,automatic,orders)
      const written=await db.rpc('book_exchange_orders',args)
      if(written.error)throw new Error('booking failed')
      return written.data as {imported:string[];duplicates:string[];reason:string|null}
    }
    if(booking){
      const order=result.orders.find(o=>o.id===booking.orderId)
      if(!order)return json({error:'El exchange no confirma una orden completada compatible con ese ID.'},409)
      const outcome=await write([order],false)
      if(outcome.reason)return json({error:outcome.reason},409)
      return json({alreadyRegistered:outcome.duplicates.length>0})
    }
    jar.set(windowName,from+'.'+to,{httpOnly:true,secure:req.nextUrl.protocol==='https:',sameSite:'strict',path:'/api/p2p-sync',maxAge:900})
    const known=new Set<string>()
    for(let i=0;i<result.orders.length;i+=50){
      const refs=result.orders.slice(i,i+50).map(o=>o.id)
      const existing=await db.from('p2p_trades').select('order_ref').eq('user_id',user.id).eq('exchange',venue).in('order_ref',refs)
      if(existing.error)throw new Error('storage')
      existing.data.forEach(row=>known.add(row.order_ref))
    }
    const fresh=result.orders.filter(o=>!known.has(o.id))
    const outcome=cycle.auto_api && fresh.length?await write(fresh,true):{imported:[],duplicates:[],reason:null}
    const done=new Set([...outcome.imported,...outcome.duplicates])
    return json({orders:fresh.filter(o=>!done.has(o.id)),imported:outcome.imported.length,
      duplicates:known.size+outcome.duplicates.length,review:result.review,reason:outcome.reason})
  }catch(e){
    if(e instanceof ExchangeError)return json({error:e.message},422)
    return json({error:'No se completó la consulta. Comprueba tu conexión y vuelve a intentar.'},503)
  }
}
