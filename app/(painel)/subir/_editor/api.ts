export const call = async (url: string, body: unknown) => {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
  const j = await res?.json().catch(() => null)
  if (!res?.ok) throw Object.assign(new Error(j?.error || 'Não foi possível concluir. Tente de novo.'), { help: j?.help as string | undefined })
  return j
}
export const uid = () => Math.random().toString(36).slice(2, 10)
