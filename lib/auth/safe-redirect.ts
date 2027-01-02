/** Garante que o destino pos-login seja sempre um caminho interno do mesmo origin. */
export function safeRedirectPath(value: string, origin: string): string {
  const trimmed = String(value ?? '').trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) return '/dashboard'
  try {
    const u = new URL(trimmed, origin)
    if (u.origin === origin && u.pathname.startsWith('/') && !u.pathname.startsWith('//')) {
      return u.pathname + u.search + u.hash
    }
  } catch { /* cai no padrao */ }
  return '/dashboard'
}
