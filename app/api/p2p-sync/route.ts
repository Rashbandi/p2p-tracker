import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { createServerClient, type SetAllCookies } from '@supabase/ssr'
import { seal, unseal, type Venue } from '@/lib/exchanges/credentials'
import { history, verifyPermissions, ExchangeError } from '@/lib/exchanges/history'

export const runtime='nodejs'
export const maxDuration=60
const day=86400000
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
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
    if(!body || !['binance','bybit'].includes(body.exchange))return json({error:'Selecciona Binance o Bybit.'},400)
    const venue:Venue=body.exchange
    const own=()=>db.from('p2p_connections').select('encrypted_credentials').eq('user_id',user.id).eq('exchange',venue).maybeSingle()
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
    if(body.action!=='history')return json({error:'Acción desconocida.'},400)
    if(!link.data)return json({error:'Conecta primero tu exchange.'},409)
    const {data:cycle,error}=await db.from('p2p_cycles').select('id,fiat,opened_at').eq('id',body.cycleId)
      .eq('user_id',user.id).eq('status','active').eq('exchange',venue).maybeSingle()
    if(error||!cycle)return json({error:'Abre un ciclo activo de esta plataforma.'},404)
    if(!Number.isSafeInteger(body.from)||!Number.isSafeInteger(body.to)||body.to-body.from>day||body.to<=body.from)
      return json({error:'Selecciona un intervalo de hasta un día.'},400)
    const from=Math.max(body.from,Date.parse(cycle.opened_at)),to=Math.min(body.to,Date.now())
    if(from>=to)return json({error:'Elige horas posteriores a la apertura del ciclo y anteriores al momento actual.'},400)
    const credentials=unseal(link.data.encrypted_credentials,user.id,venue)
    await verifyPermissions(venue,credentials)
    const result=await history(venue,credentials,cycle.fiat,from,to)
    const known=new Set<string>()
    for(let i=0;i<result.orders.length;i+=50){
      const refs=result.orders.slice(i,i+50).map(o=>o.id)
      const existing=await db.from('p2p_trades').select('order_ref').eq('user_id',user.id).eq('exchange',venue).in('order_ref',refs)
      if(existing.error)throw new Error('storage')
      existing.data.forEach(row=>known.add(row.order_ref))
    }
    return json({orders:result.orders.filter(o=>!known.has(o.id)),duplicates:known.size,review:result.review})
  }catch(e){
    if(e instanceof ExchangeError)return json({error:e.message},422)
    return json({error:'No se completó la consulta. Comprueba tu conexión y vuelve a intentar.'},503)
  }
}
