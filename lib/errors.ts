/** Mensagem de qualquer valor lancado, sem assumir que e um Error. Vazia quando nao ha mensagem. */
export function errMessage(e: unknown): string {
  const m = (e as { message?: unknown } | null | undefined)?.message
  return m == null ? '' : typeof m === 'string' ? m : String(m)
}

/** Propriedade solta de um valor lancado (statusCode, cause, help...), ou undefined. */
export function errProp(e: unknown, key: string): unknown {
  return e != null && typeof e === 'object' ? (e as Record<string, unknown>)[key] : undefined
}

export function errHelp(e: unknown): string | undefined {
  const h = errProp(e, 'help')
  return typeof h === 'string' ? h : undefined
}
