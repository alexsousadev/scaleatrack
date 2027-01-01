'use client'

import { useState } from 'react'
import Logo from '../components/ui/logo'

// Resolve com o mesmo parser do navegador: \t, \n e \r somem antes e nao contornam a checagem.
function safeRedirectPath(value: string) {
  try {
    const u = new URL(value, window.location.origin)
    if (u.origin === window.location.origin && value.trim().startsWith('/')) return u.pathname + u.search + u.hash
  } catch { /* cai no padrao */ }
  return '/dashboard'
}

export default function LoginPage() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    setLoading(true)

    const next = new URLSearchParams(window.location.search).get('next') || '/dashboard'
    try {
      const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })

      if (!res.ok) {
        setError(res.status === 401
          ? 'Senha incorreta.'
          : res.status === 429
            ? 'Muitas tentativas. Aguarde 15 minutos e tente novamente.'
            : res.status === 503
              ? 'A senha do painel não está configurada no servidor.'
              : 'Não foi possível entrar. Tente novamente.')
        return
      }

      window.location.href = safeRedirectPath(next)
    } catch {
      setError('Não foi possível conectar ao servidor. Tente novamente.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen grid place-items-center p-4">
      <form onSubmit={submit} className="w-full max-w-sm card space-y-5 p-6">
        <Logo />
        <div>
          <label htmlFor="password" className="block text-sm text-muted mb-2">
            Senha do painel
          </label>
          <input
            id="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            type="password"
            autoComplete="current-password"
            autoFocus
            className="field w-full"
          />
        </div>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <button
          disabled={loading || !password}
          className="btn btn-primary w-full"
        >
          {loading ? 'Entrando...' : 'Entrar'}
        </button>
      </form>
    </main>
  )
}
