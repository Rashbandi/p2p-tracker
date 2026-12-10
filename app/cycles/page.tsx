'use client'
import { amount } from '@/lib/amount'
import { OrderBook } from '@/components/OrderBook'
import { useState, useEffect, FormEvent } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { fmtVES, fmtUSDT, formatDate } from '@/lib/utils'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Input, NumInput } from '@/components/ui/Input'
import { FIATS } from '@/lib/constants'
import type { P2PCycle, Fiat } from '@/types'

type Filter = 'all' | 'active' | 'closed'

export default function CyclesPage() {
  const { user } = useAuth()
  const [cycles, setCycles]       = useState<P2PCycle[]>([])
  const [selected,select] = useState<string | null>(null)
  const [notice,message] = useState('')
  const [filter, setFilter]       = useState<Filter>('all')
  const [showNew, setShowNew]     = useState(false)
  const [confirmClose, setConfirmClose] = useState<string | null>(null)
  const [loading, setLoading]     = useState(true)

  // New cycle form
  const [name, setName]           = useState('')
  const [fiat, setFiat]           = useState<Fiat>('VES')
  const [exchange, setExchange]   = useState<'binance' | 'bybit'>('binance')
  const [capital, setCapital]     = useState('')
  const [capitalUsdt, setCapitalUsdt] = useState('')
  const [saving, setSaving]       = useState(false)
  const [formError, setFormError] = useState('')

  useEffect(() => {
    if (!user) return
    let stale = false
    setLoading(true)
    supabase
      .from('p2p_cycles')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .then(({ data,error }) => {
        if(stale) return
        if(error)message('No se pudieron cargar los ciclos. '+error.message)
        if(data){
          setCycles(data as P2PCycle[])
          const params = new URLSearchParams(window.location.search)
          if(params.get('new')==='1') setShowNew(true)
          const id=params.get('id')
          if(id && data.some(c=>c.id===id))select(id)
          if(params.has('new')||id) window.history.replaceState(window.history.state,'','/cycles')
        }
        setLoading(false)
      })
    return ()=>{stale=true}
  }, [user?.id])

  useEffect(()=>{
    if(!showNew)return
    const close=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!saving)setShowNew(false)}
    document.addEventListener('keydown',close)
    document.body.style.overflow='hidden'
    return ()=>{document.removeEventListener('keydown',close);document.body.style.overflow=''}
  },[showNew,saving])

  function start(){resetForm(); message(''); setConfirmClose(null);setShowNew(true)}

  const filtered = cycles.filter(c =>
    filter === 'all' ? true : c.status === filter
  )

  async function createCycle(e: FormEvent) {
    e.preventDefault()
    setFormError('')
    if (!name.trim()) { setFormError('Asigna un nombre al ciclo'); return }
    if(!user || saving)return
    const cap = amount(capital,2)
    const capU = amount(capitalUsdt || '0',8)
    if (!cap || Number(cap)<=0) {setFormError('Ingresa un capital mayor que cero, por ejemplo 100.000,00.');return}
    if (!capU) {setFormError('Revisa los USDT. Usa hasta 8 decimales, sin puntos de miles.');return}

    setSaving(true)
    try {
      const { data, error } = await supabase.from('p2p_cycles').insert({
        user_id: user.id,
        name: name.trim(),
        fiat,
        exchange,
        status: 'active',
        capital_fiat: cap,
        capital_usdt: capU,
        opened_at: new Date().toISOString(),
      }).select().single()

      if (error) throw error
      setCycles(prev => [data as P2PCycle, ...prev])
      setShowNew(false)
      setFilter('all')
      select(data.id)
      resetForm()
    } catch (err: any) {
      setFormError(err.message ?? 'Error al crear ciclo')
    } finally {
      setSaving(false)
    }
  }

  async function closeCycle(id: string) {
    const {data,error}=await supabase.from('p2p_cycles').update({status:'closed'}).eq('id',id).select().single()
    message(error?.message || '')
    if(data)setCycles(prev=>prev.map(c=>c.id===id?data as P2PCycle:c))
    setConfirmClose(null)
  }

  function resetForm() {
    setName(''); setFiat('VES'); setExchange('binance')
    setCapital(''); setCapitalUsdt(''); setFormError('')
  }

  const chosen=cycles.find(c=>c.id===selected)
  if(chosen)return <OrderBook cycle={chosen} onExit={()=>select(null)} onChange={c=>setCycles(prev=>prev.map(x=>x.id===c.id?c:x))}/>
  return (
    <div className="fade-in">
      {notice && <p role="alert" className="text-red-300 p-3 rounded-xl bg-red-500/10 mb-4">{notice}</p>}
      <div className="flex items-center justify-between gap-2 flex-wrap mb-6">
        <div>
          <h1 className="page-heading">Ciclos P2P</h1>
          <p className="text-sm text-gray-400 mt-1">{cycles.length===1?'1 ciclo registrado':cycles.length+' ciclos registrados'}</p>
        </div>
        <Button disabled={loading} onClick={start}>
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Nuevo ciclo
        </Button>
      </div>

      {/* Filter tabs */}
      <div className="flex gap-1.5 flex-wrap mb-5">
        {(['all', 'active', 'closed'] as Filter[]).map(f => (
          <button
            key={f}
            aria-pressed={filter===f}
            onClick={() => setFilter(f)}
            className={[
              'px-2.5 sm:px-4 py-2 rounded-xl text-sm font-medium border transition-colors',
              filter === f
                ? 'bg-green-500/10 text-green-300 border-green-500/40'
                : 'text-gray-400 border-transparent hover:bg-gray-800',
            ].join(' ')}
          >
            {{ all: 'Todos', active: 'Activos', closed: 'Cerrados' }[f]}
            <span className="ml-1.5 text-xs">
              {f === 'all' ? cycles.length : cycles.filter(c => c.status === f).length}
            </span>
          </button>
        ))}
      </div>

      {/* Cycles grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-36 bg-gray-800/40 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card className="text-center">
          <div className="py-10 sm:py-16 flex flex-col items-center">
            <svg aria-hidden="true" viewBox="0 0 104 84" className="w-24 mb-4" fill="none">
              <circle cx="52" cy="42" r="39" fill="#132f32" stroke="#22514b" strokeDasharray="3 4"/>
              <g stroke="#55e1b5" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M29 35a24 24 0 0 1 41-9l5 6m0-12v12H63M75 49a24 24 0 0 1-41 9l-5-6m0 12V52h12"/>
                <circle cx="52" cy="42" r="12" stroke="#e8c47c" strokeWidth="2"/>
                <path d="M48 39h8m-4 0v8m-4-5h8" stroke="#e8c47c" strokeWidth="1.8"/>
              </g>
            </svg>
            <h2 className="text-xl font-semibold">{cycles.length===0?'Abre tu primer ciclo':filter==='active'?'No hay ciclos activos':'Aún no hay ciclos cerrados'}</h2>
            <p className="max-w-sm text-sm leading-6 mt-2 mb-6 text-gray-400">{cycles.length===0?'Elige la plataforma, la moneda y el capital inicial. Luego registra tus compras y ventas.':'Puedes consultar las operaciones de tus otros ciclos en Todos.'}</p>
            {cycles.length===0?<Button onClick={start}>Crear mi primer ciclo</Button>:<Button variant="secondary" onClick={()=>setFilter('all')}>Ver todos los ciclos</Button>}
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(cycle => (
            <Card key={cycle.id} className="hover:border-gray-600 transition-colors">
              <div className="flex items-start justify-between mb-3">
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">{cycle.name}</p>
                  <p className="text-xs text-gray-400 mt-1 capitalize">
                    {cycle.exchange} · {FIATS.find(f => f.value === cycle.fiat)?.flag} {cycle.fiat}
                  </p>
                </div>
                <Badge variant={cycle.status === 'active' ? 'green' : 'gray'} dot>
                  {cycle.status === 'active' ? 'Activo' : 'Cerrado'}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-2 mb-3">
                <div className="bg-[#0e1929] rounded-xl p-3">
                  <p className="text-xs text-gray-500 mb-1">{cycle.status==='closed'?'Saldo final':'Disponible'} · {cycle.fiat}</p>
                  <p className="text-sm font-mono font-semibold text-blue-400">{fmtVES(cycle.available_fiat)}</p>
                </div>
                <div className="bg-[#0e1929] rounded-xl p-3">
                  <p className="text-xs text-gray-500 mb-1">Saldo USDT</p>
                  <p className="text-sm font-mono font-semibold text-amber-400">{cycle.available_usdt.toLocaleString('es-VE',{maximumFractionDigits:8})} ₮</p>
                </div>
              </div>

              <button onClick={()=>{select(cycle.id);message('');setConfirmClose(null)}} className="w-full text-sm font-semibold text-green-300 bg-green-500/10 hover:bg-green-500/20 rounded-xl py-3 mb-4">{cycle.status==='active'?'Registrar o ver órdenes':'Ver historial'}</button>
              {cycle.profit_fiat !== null && (
                <div className={`rounded-lg p-2 mb-3 ${cycle.profit_fiat >= 0 ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                  <p className="text-xs text-gray-500 mb-0.5">Resultado · {cycle.fiat}</p>
                  <p className={`text-sm font-mono font-bold ${cycle.profit_fiat >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                    {cycle.profit_fiat >= 0 ? '+' : ''}{fmtVES(cycle.profit_fiat)}
                    {cycle.roi_pct !== null && (
                      <span className="text-xs font-normal ml-1.5 opacity-70">
                        ({cycle.roi_pct >= 0 ? '+' : ''}{fmtVES(cycle.roi_pct)}%)
                      </span>
                    )}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-2 items-center justify-between text-sm text-gray-400">
                <span>Abierto {formatDate(cycle.opened_at)}</span>
                {cycle.status === 'active' && (
                  confirmClose === cycle.id ? (
                    <div className="flex gap-2">
                      <button
                        onClick={() => setConfirmClose(null)}
                        className="text-gray-500 hover:text-gray-300"
                      >Cancelar</button>
                      <button
                        onClick={() => closeCycle(cycle.id)}
                        className="text-red-400 hover:text-red-300 font-medium"
                      >Confirmar</button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmClose(cycle.id)}
                      className="text-amber-400 hover:text-amber-300 transition-colors"
                    >
                      Cerrar ciclo
                    </button>
                  )
                )}
                {cycle.status === 'closed' && cycle.closed_at && (
                  <span>Cerrado {formatDate(cycle.closed_at)}</span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* New cycle drawer */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !saving && setShowNew(false)} />
          <div role="dialog" aria-modal="true" aria-label="Nuevo ciclo P2P" className="cycle-form relative w-full max-w-md bg-surface border-l border-gray-700 p-5 sm:p-7 overflow-y-auto">
            <div className="flex items-center justify-between gap-2 flex-wrap mb-6">
              <h2 className="text-xl font-semibold text-white">Nuevo ciclo P2P</h2>
              <button aria-label="Cerrar" disabled={saving} onClick={() => setShowNew(false)} className="text-gray-500 hover:text-gray-300">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <form onSubmit={createCycle} className="flex flex-col gap-4">
              <Input
                label="Nombre del ciclo"
                placeholder="ej: Ciclo USDT VES Julio"
                value={name}
                onChange={e => setName(e.target.value)}
                autoFocus
              />

              {/* Exchange */}
              <div>
                <label className="text-xs font-medium text-gray-400 uppercase tracking-wider block mb-1.5">Exchange</label>
                <div className="flex gap-2">
                  {(['binance', 'bybit'] as const).map(ex => (
                    <button
                      type="button"
                      key={ex}
                      onClick={() => setExchange(ex)}
                      className={[
                        'flex-1 py-2 rounded-lg text-xs font-semibold transition-all capitalize',
                        exchange === ex
                          ? 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                          : 'bg-gray-800 text-gray-500 hover:text-gray-300',
                      ].join(' ')}
                    >
                      {ex}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fiat */}
              <div>
                <label className="text-xs font-medium text-gray-400 uppercase tracking-wider block mb-1.5">Moneda fiat</label>
                <div className="flex flex-wrap gap-1.5">
                  {FIATS.map(f => (
                    <button
                      type="button"
                      key={f.value}
                      onClick={() => setFiat(f.value)}
                      className={[
                        'flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium transition-all',
                        fiat === f.value
                          ? 'bg-blue-500/15 text-blue-400 border border-blue-500/30'
                          : 'bg-gray-800 text-gray-500 hover:text-gray-300',
                      ].join(' ')}
                    >
                      {f.flag} {f.value}
                    </button>
                  ))}
                </div>
              </div>

              <NumInput
                label={`Capital inicial en ${fiat}`}
                placeholder="100.000,00"
                value={capital}
                onChange={setCapital}
              />
              <NumInput
                label="USDT iniciales (opcional)"
                placeholder="0,00"
                value={capitalUsdt}
                onChange={setCapitalUsdt}
              />

              <p className="text-gray-400 text-sm">Si empiezas solo con {fiat}, deja los USDT en blanco.</p>
            {formError && (
              <div role="alert" className="mb-1 px-3 py-2 bg-red-500/10 border border-red-500/20 rounded-lg text-sm text-red-400">
                {formError}
              </div>
            )}

              <div className="sticky bottom-0 bg-surface py-3 flex gap-3 mt-2">
                <Button type="button" variant="secondary" disabled={saving} className="flex-1" onClick={() => setShowNew(false)}>
                  Cancelar
                </Button>
                <Button type="submit" className="flex-1" loading={saving}>
                  Crear ciclo
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
