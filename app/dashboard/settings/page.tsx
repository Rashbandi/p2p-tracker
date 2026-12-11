'use client'
import { useEffect, useState, type FormEvent } from 'react'

const venues = { binance: 'Binance', bybit: 'Bybit' } as const
type Venue = keyof typeof venues

async function connection(exchange: Venue, action: string, fields = {}) {
  const response = await fetch('/api/p2p-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exchange, action, ...fields }),
    cache: 'no-store',
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || 'No se pudo gestionar la conexión.')
  return result.connected === true
}

function ExchangeCard({ venue }: { venue: Venue }) {
  const [connected, setConnected] = useState<boolean | null>(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [attempt, retry] = useState(0)
  const label = venues[venue]

  useEffect(() => {
    let current = true
    setMessage('')
    connection(venue, 'status').then(value => {
      if (current) setConnected(value)
    }).catch(() => {
      if (current) setMessage('No se pudo consultar el estado.')
    })
    return () => { current = false }
  }, [venue, attempt])

  async function update(action: 'connect' | 'disconnect', fields = {}) {
    if (busy) return
    setBusy(true)
    setMessage('')
    try {
      setConnected(await connection(venue, action, fields))
      setEditing(false)
      setMessage(action === 'connect' ? 'Credenciales verificadas y guardadas.' : 'Cuenta desconectada del tracker.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Inténtalo de nuevo.')
    } finally {
      setBusy(false)
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    form.reset()
    void update('connect', { key: String(data.get('key')).trim(), secret: String(data.get('secret')).trim() })
  }

  return <section className="panel p-5 space-y-4 self-start">
    <h2 className="text-xl font-semibold text-white">{label}</h2>
    <p className="text-sm text-gray-300">{connected === null ? (message ? 'Estado desconocido' : 'Consultando conexión…') : connected ? 'Cuenta conectada' : 'Sin conectar'}</p>
    {connected === null && message && <button className="action" onClick={() => retry(attempt + 1)}>Reintentar</button>}
    {connected !== null && !editing && <div className="flex gap-4 flex-wrap">
      <button className="action" disabled={busy} onClick={() => { setMessage(''); setEditing(true) }}>{connected ? 'Actualizar claves' : 'Conectar cuenta'}</button>
      {connected && <button disabled={busy} onClick={() => { if (window.confirm('¿Desconectar ' + label + ' del tracker?')) void update('disconnect') }}>Desconectar</button>}
    </div>}
    {editing && <form autoComplete="off" onSubmit={save} className="space-y-4">
      {(['key', 'secret'] as const).map(field => <label key={field} className="block text-sm">
        {field === 'key' ? 'Clave API' : 'Secreto API'}
        <input name={field} type="password" required disabled={busy} maxLength={256} autoComplete="new-password" spellCheck={false}
          className="mt-1 w-full rounded-xl border border-gray-600 bg-gray-900 p-3 text-white"/>
      </label>)}
      <div className="flex gap-4"><button className="action" disabled={busy}>{busy ? 'Verificando…' : 'Verificar y guardar'}</button>
        <button type="button" disabled={busy} onClick={() => setEditing(false)}>Cancelar</button></div>
    </form>}
    {message && <p role="status" className="text-sm text-gray-200">{message}</p>}
  </section>
}

export default function SettingsPage() {
  return <div className="mx-auto max-w-4xl space-y-6">
    <header><h1 className="text-2xl font-bold text-white">Configuración de API</h1>
      <p className="mt-2 text-gray-300">Conecta una clave HMAC de solo lectura por exchange para consultar tus órdenes P2P. Mantén desactivados los permisos de operar y retirar fondos.</p></header>
    <div className="grid gap-4 md:grid-cols-2"><ExchangeCard venue="binance"/><ExchangeCard venue="bybit"/></div>
  </div>
}
