import { createHmac } from 'node:crypto'
import type { Credentials, Venue } from './credentials'

type Row = Record<string, unknown>
type Params = Record<string, string | number>
export class ExchangeError extends Error {}
export interface ExecutedOrder {
  id: string; side: 'buy' | 'sell'; fiat: string; price: string; cash: string
  gross: string; fee: string; movement: string; time: string; bank: string
}
const problem = (message: string): never => { throw new ExchangeError(message) }

function accessError(status: number, code: unknown): never {
  if (status === 429 || status === 418 || Number(code) === 10006) return problem('Límite del exchange alcanzado. Espera antes de repetir la consulta.')
  if (status === 451) return problem('El exchange restringe el acceso desde la región de esta conexión.')
  if (status === 403) return problem('El exchange denegó el acceso. Revisa región, restricciones de IP y permisos P2P.')
  return problem('El exchange rechazó la consulta. Revisa la clave HMAC, la IP autorizada y el acceso al historial P2P.')
}

// Every destination and method is fixed here. Signing material stays on the server.
async function query(venue: Venue, credentials: Credentials, operation: 'permissions'|'orders', params: Params = {}) {
  const timestamp = Date.now().toString()
  const hmac = (value: string) => createHmac('sha256', credentials.secret).update(value).digest('hex')
  let url: string
  let init: RequestInit
  if (venue === 'binance') {
    const search = new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)]))
    search.set('timestamp',timestamp)
    search.set('recvWindow','5000')
    search.set('signature',hmac(search.toString()))
    const path = operation==='orders'?'/sapi/v1/c2c/orderMatch/listUserOrderHistory':'/sapi/v1/account/apiRestrictions'
    url = 'https://api.binance.com'+path+'?'+search
    init = {headers:{'X-MBX-APIKEY':credentials.key}}
  } else {
    const post = operation==='orders'
    const body = post?JSON.stringify(params):''
    url = 'https://api.bybit.com'+(post?'/v5/p2p/order/simplifyList':'/v5/user/query-api')
    init = {method:post?'POST':'GET', body:post?body:undefined,headers:{
      'Content-Type':'application/json','X-BAPI-API-KEY':credentials.key,'X-BAPI-TIMESTAMP':timestamp,
      'X-BAPI-RECV-WINDOW':'5000','X-BAPI-SIGN':hmac(timestamp+credentials.key+'5000'+body)}}
  }
  const response = await fetch(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000)})
  if (!response.ok) accessError(response.status,null)
  const json = await response.json()
  if (venue==='bybit') {
    if (Number(json.retCode ?? json.ret_code)!==0 || !json.result) accessError(response.status,json.retCode ?? json.ret_code)
    return json.result
  }
  if (json.success===false || (json.code!=null && Number(json.code)!==0)) accessError(response.status,json.code)
  return json
}

export async function verifyPermissions(venue: Venue, credentials: Credentials) {
  const info = await query(venue,credentials,'permissions')
  const readOnly = venue==='bybit' ? Number(info.readOnly)===1 :
    info.enableReading===true && info.enableWithdrawals===false && info.enableSpotAndMarginTrading===false &&
    Object.entries(info).every(([key,value])=>value!==true || ['ipRestrict','enableReading','enableFixReadOnly'].includes(key))
  if (!readOnly) problem('Crea una clave HMAC con permisos exclusivos de lectura y desactiva las operaciones y transferencias.')
}

function decimal(value: unknown, digits: number) {
  if(typeof value!=='string'||!/^\d{1,12}(\.\d+)?$/.test(value))return null
  const [whole,fraction='']=value.split('.')
  const significant=fraction.replace(/0+$/,'')
  if(significant.length>digits)return null
  return significant?whole+'.'+significant:whole
}
function units(decimal: string) {
  const [whole,fraction='']=decimal.split('.')
  return BigInt(whole+fraction.padEnd(8,'0'))
}
function quantity(n: bigint) {
  const s=n.toString().padStart(9,'0')
  return (s.slice(0,-8)+'.'+s.slice(-8)).replace(/\.?0+$/,'')
}
export function parseOrder(venue: Venue,row: Row,fiat: string,from:number,to:number): ExecutedOrder | 'skip' | 'review' {
  const binance=venue==='binance'
  if (binance ? row.orderStatus!=='COMPLETED'||row.asset!=='USDT'||row.fiat!==fiat :
    Number(row.status)!==50||row.tokenId!=='USDT'||row.currencyId!==fiat||row.orderType!=='ORIGIN') return 'skip'
  const time=Number(binance?row.createTime:row.createDate)
  if(!Number.isSafeInteger(time)||time<=0)return 'review'
  if(time<from||time>to)return 'skip'
  const direction=binance?row.tradeType:row.side
  const side=binance?(direction==='BUY'?'buy':direction==='SELL'?'sell':null):
    ([0,'0'].includes(direction as number)?'buy':[1,'1'].includes(direction as number)?'sell':null)
  const role=row.advertisementRole
  if(binance && role!=='MAKER' && role!=='TAKER')return 'review'
  const fee=decimal(binance?(role==='MAKER'?row.commission:row.takerCommission):row.fee,8)
  const gross=decimal(binance?row.amount:row.notifyTokenQuantity,8)
  const cash=decimal(binance?row.totalPrice:row.amount,2)
  const price=decimal(binance?row.unitPrice:row.price,8)
  const id=binance?row.orderNumber:row.id
  if(!side||!gross||!cash||!price||fee===null||typeof id!=='string'||!/^\d{1,64}$/.test(id)||
    (!binance&&row.notifyTokenId!=='USDT')||Number(cash)<=0||Number(price)<=0||units(gross)<=units(fee))return 'review'
  const net=side==='buy'?units(gross)-units(fee):units(gross)+units(fee)
  return {id,side,fiat,price,cash,gross,fee,movement:quantity(net),time:new Date(time).toISOString(),
    bank:typeof row.payMethodName==='string'?row.payMethodName:'P2P'}
}

export async function history(venue:Venue,credentials:Credentials,fiat:string,from:number,to:number,probe=false) {
  const orders=new Map<string,ExecutedOrder>()
  let review=0
  const size=probe?1:venue==='binance'?100:30
  for(let page=1;page<=12;page++){
    const params: Params=venue==='binance'?{page,rows:size,startTimestamp:from,endTimestamp:to}:
      {page,size,status:50,tokenId:'USDT',beginTime:String(from),endTime:String(to)}
    const data=await query(venue,credentials,'orders',params)
    const rows=venue==='binance'?data.data:data.items
    const total=Number(venue==='binance'?data.total:data.count)
    if(!Array.isArray(rows)||!Number.isSafeInteger(total)||total<0)problem('El exchange devolvió un historial inesperado.')
    if(probe)return {orders:[],review:0}
    for(const row of rows){
      const order=parseOrder(venue,row,fiat,from,to)
      if(order==='review')review++
      else if(order!=='skip')orders.set(order.id,order)
    }
    if(page*size>=total)return {orders:[...orders.values()].sort((a,b)=>a.time.localeCompare(b.time)||a.id.localeCompare(b.id)),review}
    if(!rows.length)break
  }
  return problem('Hay más órdenes de las que se pueden consultar juntas. Reduce el intervalo de horas.')
}
