import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, createHmac } from 'node:crypto'
import { parseOrder, verifyPermissions, history } from '../lib/exchanges/history.ts'
import { seal, unseal } from '../lib/exchanges/credentials.ts'

const keys={key:'demo-key',secret:'demo-secret'}
const base={orderNumber:'22964409874834018304',tradeType:'BUY',asset:'USDT',fiat:'VES',
  amount:'31.36893566',totalPrice:'34424.27',unitPrice:'1097.4',orderStatus:'COMPLETED',
  commission:'0.07842234',advertisementRole:'MAKER',createTime:1000}

test('Binance keeps IDs and cash exact and charges the actual role fee once',()=>{
  const buy=parseOrder('binance',base,'VES',0,2000)
  assert.ok(typeof buy==='object')
  assert.equal(buy.movement,'31.29051332')
  assert.equal(buy.id,base.orderNumber)
  assert.equal(buy.cash,'34424.27')
  const sell=parseOrder('binance',{...base,tradeType:'SELL',advertisementRole:'TAKER',takerCommission:'0'},'VES',0,2000)
  assert.ok(typeof sell==='object')
  assert.equal(sell.movement,base.amount)
  assert.equal(parseOrder('binance',{...base,commission:undefined},'VES',0,2000),'review')
  assert.equal(parseOrder('binance',{...base,orderStatus:'CANCELLED'},'VES',0,2000),'skip')
  assert.equal(parseOrder('binance',base,'USD',0,2000),'skip')
  assert.equal(parseOrder('binance',base,'VES',1001,2000),'skip')
})

test('Bybit fiat amount and token quantity use different fields',()=>{
  const bybit={id:'1899742990873296896',side:1,status:50,orderType:'ORIGIN',tokenId:'USDT',currencyId:'VES',notifyTokenId:'USDT',
    price:'1000',notifyTokenQuantity:'70.0000',amount:'70000.00',fee:'0.10',createDate:'1200'}
  const o=parseOrder('bybit',bybit,'VES',0,2000)
  assert.ok(typeof o==='object')
  assert.equal(o.movement,'70.1')
  assert.equal(o.cash,'70000')
  assert.equal(parseOrder('bybit',{...bybit,notifyTokenId:'BTC'},'VES',0,2000),'review')
})

test('credentials authenticated against owner and platform',()=>{
  process.env.P2P_CONNECTION_KEY=randomBytes(32).toString('base64')
  const crypt=seal(keys,'user-a','binance')
  assert.deepEqual(unseal(crypt,'user-a','binance'),keys)
  assert.throws(()=>unseal(crypt,'user-b','binance'))
  assert.throws(()=>unseal(crypt,'user-a','bybit'))
})

test('signed Binance pagination, repeated IDs and permission rejection',async t=>{
  const pages=[]
  t.mock.method(globalThis,'fetch',async (input)=>{
    const url=new URL(input),signature=url.searchParams.get('signature')
    url.searchParams.delete('signature')
    assert.equal(signature,createHmac('sha256',keys.secret).update(url.searchParams.toString()).digest('hex'))
    if(url.pathname.endsWith('apiRestrictions'))return Response.json({enableReading:true,enableWithdrawals:false,enableSpotAndMarginTrading:true})
    const page=Number(url.searchParams.get('page'));pages.push(page)
    return Response.json({success:true,total:101,data:page===1?Array(100).fill(base):[{...base,orderNumber:'42'}]})
  })
  await assert.rejects(verifyPermissions('binance',keys),/lectura/)
  const result=await history('binance',keys,'VES',0,2000)
  assert.deepEqual(pages,[1,2])
  assert.equal(result.orders.length,2)
})

test('Bybit signs its exact request body and checks readOnly',async t=>{
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    const h=init.headers
    assert.equal(h['X-BAPI-SIGN'],createHmac('sha256',keys.secret).update(h['X-BAPI-TIMESTAMP']+keys.key+'5000'+(init.body||'')).digest('hex'))
    if(url.endsWith('query-api'))return Response.json({retCode:0,result:{readOnly:1}})
    assert.equal(JSON.parse(String(init.body)).status,50)
    return Response.json({ret_code:0,result:{count:0,items:[]}})
  })
  await verifyPermissions('bybit',keys)
  assert.deepEqual(await history('bybit',keys,'VES',1,2000),{orders:[],review:0})
})
