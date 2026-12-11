import { test } from 'node:test'
import assert from 'node:assert/strict'
import { confirmation, attest, publicVerifier } from '../lib/exchanges/booking.ts'
import { createPublicKey, verify, randomBytes } from 'node:crypto'

test('confirmation accepts only cycle and exact order ID',()=>{
  const ids={cycleId:'faf93ab7-c0d5-42f2-85c2-ac7e202af3b5',orderId:'22964409874834018304'}
  assert.deepEqual(confirmation(ids),ids)
  for(const extra of [{price:'1'},{movement:'1000'},{exchange:'binance'},{userId:ids.cycleId},{origin:'exchange'}])
    assert.equal(confirmation({...ids,...extra}),null)
  assert.equal(confirmation({...ids,orderId:Number(ids.orderId)}),null)
})
test('changing the amount, owner or cycle invalidates the server signature',()=>{
  const key=randomBytes(32)
  process.env.P2P_CONNECTION_KEY=key.toString('base64')
  const publicKey=createPublicKey({format:'der',type:'spki',key:Buffer.from('302a300506032b6570032100'+publicVerifier(),'hex')})
  const {packet,mac}=attest('alice','cycle-1','binance','revision',false,[{cash:'100.00'}])
  assert.ok(verify(null,Buffer.from(packet),publicKey,Buffer.from(mac,'hex')))
  for(const modified of [packet.replace('alice','bob'),packet.replace('cycle-1','cycle-2'),packet.replace('100.00','900.00')])
    assert.equal(verify(null,Buffer.from(modified),publicKey,Buffer.from(mac,'hex')),false)
})
