'use client'
import { useState, useEffect } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { SmartStrategies } from '@/components/dashboard/SmartStrategies'
import { RatesPanel } from '@/components/dashboard/RatesPanel'
import { Calculator } from '@/components/dashboard/Calculator'
import { DonutChart } from '@/components/dashboard/DonutChart'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { fmtVES } from '@/lib/utils'
import { RatesProvider } from '@/context/RatesContext'
import type { P2PCycle } from '@/types'

const CHART_COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899']

export default function DashboardPage() {
  const { user } = useAuth()
  const [failed, setFailed] = useState(false)
  const [cycles, setCycles]         = useState<P2PCycle[]>([])
  const [hideSaldos, setHideSaldos] = useState(false)

  useEffect(() => {
    if (!user) return
    supabase
      .from('p2p_cycles')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .then(({data,error})=>{setFailed(!!error);if(data)setCycles(data as P2PCycle[])})
  }, [user])

  const activeCycles  = cycles.filter(c => c.status === 'active')
  const closedCycles  = cycles.filter(c => c.status === 'closed')
  const closedVES = closedCycles.filter(c => c.fiat === 'VES')
  const totalFiat     = activeCycles.filter(c => c.fiat === "VES").reduce((s, c) => s + (c.available_fiat ?? 0), 0)
  const totalUsdt     = activeCycles.reduce((s, c) => s + (c.available_usdt ?? 0), 0)
  const totalProfit   = closedVES.reduce((s, c) => s + (c.profit_fiat ?? 0), 0)

  // Donut chart data per fiat
  const fiatMap: Record<string, number> = {}
  for (const c of activeCycles) {
    fiatMap[c.fiat] = (fiatMap[c.fiat] ?? 0) + 1
  }
  const chartData = Object.entries(fiatMap)
    .map(([label, value], i) => ({ label, value, color: CHART_COLORS[i % CHART_COLORS.length] }))

  const maskVal = (v: string) => failed ? '—' : hideSaldos ? '••••••' : v

  return (
    <RatesProvider>
    <div className="fade-in">
      {failed && <p role="alert" className="text-red-300 mb-5">No se pudieron cargar los saldos. Recarga para volver a intentar.</p>}
      <div className="flex items-center justify-between gap-3 flex-wrap mb-6">
        <div>
          <h1 className="page-heading">
            Resumen P2P
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">Saldos y resultados de tus ciclos</p>
        </div>
        <button
          onClick={() => setHideSaldos(v => !v)}
          className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-gray-800 text-sm text-gray-400 hover:text-gray-200 transition-colors"
        >
          {hideSaldos ? (
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
            </svg>
          ) : (
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
            </svg>
          )}
          {hideSaldos ? 'Mostrar' : 'Ocultar'} saldos
        </button>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 min-[920px]:grid-cols-4 gap-3 sm:gap-4 mb-5">
        {[
          {
            label: 'Disponible · VES',
            val: maskVal(fmtVES(totalFiat)),
            sub: 'Ciclos abiertos',
            color: 'text-blue-400',
            icon: 'M3 6h18v13H3z M3 6l14-3v3 M21 11h-6v4h6',
          },
          {
            label: 'Saldo USDT',
            val: maskVal(totalUsdt.toLocaleString('es-VE',{minimumFractionDigits:2,maximumFractionDigits:8})),
            sub: 'Ciclos abiertos',
            color: 'text-amber-400',
            icon: 'M9 9h6m-3 0v7m-4-4h8 M22 12a10 10 0 1 0-20 0a10 10 0 1 0 20 0',
          },
          {
            label: 'Resultado · VES',
            val: maskVal(fmtVES(totalProfit)),
            sub: closedVES.length===1?'1 ciclo cerrado':closedVES.length+' ciclos cerrados',
            color: totalProfit >= 0 ? 'text-green-400' : 'text-red-400',
            icon: 'M3 18l6-7 4 4 8-10m-6 0h6v6',
          },
          {
            label: 'Ciclos activos',
            val: failed?'—':String(activeCycles.length),
            sub: cycles.length===1?'1 ciclo registrado':cycles.length+' ciclos registrados',
            color: 'text-green-400',
            icon: 'M3 11a9 9 0 0 1 16-5l2 3m0-5v5h-5M21 13a9 9 0 0 1-16 5l-2-3m0 5v-5h5',
          },
        ].map((kpi, i) => (
          <Card key={i} padding="md">
            <div className="flex items-center justify-between gap-1 mb-3">
              <span className="text-[13px] sm:text-sm text-gray-300 font-medium">{kpi.label}</span>
              <svg viewBox="0 0 24 24" className={'w-5 h-5 shrink-0 hidden min-[440px]:block '+kpi.color} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={kpi.icon}/></svg>
            </div>
            <p className={`stat ${kpi.color} mb-1`}>{kpi.val}</p>
            <p className="text-xs text-gray-600">{kpi.sub}</p>
          </Card>
        ))}
      </div>

      <div className="grid min-[900px]:grid-cols-3 gap-5 mb-5">
        <Card className="min-[900px]:col-span-2 min-w-0">
          <CardHeader>
            <CardTitle>Ciclos activos</CardTitle>
            <a href="/cycles?new=1" className="action">+ Nuevo ciclo</a>
          </CardHeader>
          {failed?<p>Revisa tu conexión.</p>:activeCycles.length===0?(
            <div className="rounded-xl border border-dashed border-gray-700 text-center py-9 px-4">
              <p className="font-medium text-gray-100">Aún no tienes ciclos activos</p>
              <p className="text-sm text-gray-400 mt-2">Abre un ciclo para registrar tus compras y ventas.</p>
            </div>
          ):(
            <div className="space-y-2 max-h-72 overflow-auto">
              {activeCycles.map(cycle=>
                <a key={cycle.id} href={'/cycles?id='+cycle.id} className="flex items-center justify-between gap-3 p-4 bg-gray-800 hover:bg-gray-700 rounded-xl">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{cycle.name}</p>
                    <p className="text-sm text-gray-400 mt-1 capitalize">{cycle.exchange} · {cycle.fiat}</p>
                  </div>
                  <div className="text-right text-sm">
                    <p className="font-semibold text-blue-400">{maskVal(fmtVES(cycle.available_fiat))} {cycle.fiat}</p>
                    <p className="text-gray-300 mt-1">{maskVal(cycle.available_usdt.toLocaleString('es-VE',{maximumFractionDigits:8}))} USDT</p>
                  </div>
                </a>)}
            </div>
          )}
          <a href="/cycles" className="inline-block text-sm font-semibold text-green-400 hover:text-green-300 mt-4">Ver todos los ciclos →</a>
        </Card>
        <Card className="min-w-0">
          <CardHeader><CardTitle>Ciclos por moneda</CardTitle></CardHeader>
          {chartData.length > 0 ? <DonutChart data={chartData} /> :
            <div className="grid justify-items-center gap-3 py-2">
              <div className="grid place-items-center w-28 h-28 rounded-full border-[12px] border-gray-700 text-2xl font-semibold">{failed?'—':'0'}</div>
              <p className="text-sm text-gray-400">Sin ciclos activos</p>
            </div>}
        </Card>
      </div>
      <div className="grid xl:grid-cols-3 gap-5 mb-5 items-start">
        <div className="xl:col-span-2 min-w-0"><RatesPanel /></div>
        <SmartStrategies />
      </div>
      <Calculator />
    </div>
    </RatesProvider>
  )
}
