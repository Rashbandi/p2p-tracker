import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export type Venue = 'binance' | 'bybit'
export interface Credentials { key: string; secret: string }

function masterKey() {
  const key = Buffer.from(process.env.P2P_CONNECTION_KEY || '', 'base64')
  if (key.length !== 32) throw new Error('encryption')
  return key
}

export function seal(credentials: Credentials, owner: string, venue: Venue) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', masterKey(), iv)
  cipher.setAAD(Buffer.from(owner + ':' + venue))
  const body = Buffer.concat([cipher.update(JSON.stringify(credentials), 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}

export function unseal(value: string, owner: string, venue: Venue): Credentials {
  const data = Buffer.from(value, 'base64')
  const cipher = createDecipheriv('aes-256-gcm', masterKey(), data.subarray(0, 12))
  cipher.setAAD(Buffer.from(owner + ':' + venue))
  cipher.setAuthTag(data.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8'))
}
