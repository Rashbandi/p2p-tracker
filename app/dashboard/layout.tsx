'use client'
import { useEffect } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import Link from 'next/link'
import { useAuth } from '@/hooks/useAuth'
import { InactivityWarning } from '@/components/auth/InactivityWarning'
import { APP_NAME } from '@/lib/constants'

const NAV = [
  {
    href: '/dashboard',
    label: 'Dashboard',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
          d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
      </svg>
    ),
  },
  {
    href: '/cycles',
    label: 'Ciclos',
    icon: (
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
      </svg>
    ),
  },
  { href: '/dashboard/settings', label: 'Configuración', icon: null },
]

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router   = useRouter()
  const pathname = usePathname()
  const { user, loading, warning, countdown, signOut, stayLoggedIn } = useAuth()

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/auth/login')
    }
  }, [user, loading, router])

  if (loading) {
    return (
      <div className="min-h-screen bg-theme flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-green-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-gray-500">Cargando…</p>
        </div>
      </div>
    )
  }

  if (!user) return null

  return (
    <div className="min-h-screen bg-theme flex flex-col">
      {/* Inactivity warning overlay */}
      {warning && (
        <InactivityWarning
          countdown={countdown}
          onStay={stayLoggedIn}
          onLogout={signOut}
        />
      )}

      {/* Top bar */}
      <header className="account-bar">
        <div className="bar-inner flex-wrap">
          <Link href="/dashboard" aria-label={APP_NAME} className="flex gap-2.5 items-center shrink-0">
            <svg viewBox="0 0 44 32" width="38" height="32" fill="none" aria-hidden="true">
              <path d="M22 16C15 6 13 5 10 5C-1 5-1 27 10 27C17 27 26 5 34 5C45 5 45 27 34 27C30 27 27 23 22 16Z" stroke="#51e2b5" strokeWidth="4" strokeLinecap="round"/>
            </svg>
            <span className="font-semibold text-white hidden sm:block">{APP_NAME}</span>
          </Link>
          <nav aria-label="Principal" className="flex gap-1">
            {NAV.map(item => <Link key={item.href} href={item.href}
              aria-current={pathname===item.href?'page':undefined}
              className={`flex items-center gap-2 px-2 sm:px-4 py-2 rounded-xl text-sm font-medium [&>svg]:hidden min-[420px]:[&>svg]:block ${pathname===item.href?'bg-green-500/10 text-green-400':'text-gray-400 hover:bg-gray-800 hover:text-white'}`}>
              {item.icon}{item.label}
            </Link>)}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden sm:grid place-items-center w-8 h-8 rounded-full bg-gray-700 text-sm text-white">
              {(user.user_metadata?.full_name || user.email || '?')[0].toUpperCase()}
            </span>
            <button onClick={signOut} className="text-sm text-gray-400 hover:text-white py-2">Salir</button>
          </div>
        </div>
      </header>
      <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-7xl mx-auto w-full min-w-0">
        {children}
      </main>
    </div>
  )
}
