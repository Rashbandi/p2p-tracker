import { createPrivateKey, createPublicKey, hkdfSync, sign } from 'node:crypto'
import type { ExecutedOrder } from './history'

export function confirmation(input: unknown): {cycleId:string;orderId:string}|null {
  if(!input || typeof input!=='object') return null
  const body=input as Record<string, unknown>
  if(Object.keys(body).sort().join(',')!=='cycleId,orderId') return null
  if(typeof body.cycleId!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(body.cycleId)) return null
  if(typeof body.orderId!=='string'||!/^\d{1,64}$/.test(body.orderId)) return null
  return {cycleId:body.cycleId,orderId:body.orderId}
}

// Use a domain-separated Ed25519 seed. The encryption key stays inside the Vercel runtime.
function signingKey(){
  const root=Buffer.from(process.env.P2P_CONNECTION_KEY || '', 'base64')
  if(root.length!==32) throw new Error('booking configuration')
  const seed=Buffer.from(hkdfSync('sha256',root,Buffer.alloc(0),'p2p-tracker/booking/ed25519/v1',32))
  const prefix=Buffer.from('302e020100300506032b657004220420','hex')
  return createPrivateKey({key:Buffer.concat([prefix,seed]),format:'der',type:'pkcs8'})
}

export function publicVerifier(){
  return createPublicKey(signingKey()).export({type:'spki',format:'der'}).subarray(-32).toString('hex')
}

export function attest(userId:string,cycleId:string,venue:string,connection:string,automatic:boolean,orders:ExecutedOrder[]) {
  const packet=JSON.stringify({userId,cycleId,venue,connection,automatic,issued:Math.floor(Date.now()/1000),orders})
  const mac=sign(null,Buffer.from(packet),signingKey()).toString('hex')
  return {packet,mac}
}
