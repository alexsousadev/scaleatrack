export type Alias = { name: string; alias: string }

/** Troca nomes por apelidos. Maiores primeiro: "Guia + BONOS" nao vira "Oferta 1 + BONOS". */
export function masker(list: Alias[]): (text: string) => string {
  const key = (v: string) => v.normalize('NFC').toLowerCase().replace(/\s+/g, ' ')
  const entries = list.map((a) => ({ name: a.name.normalize('NFC').trim(), alias: a.alias })).filter((a) => a.name.length > 2)
  if (!entries.length) return (text) => text
  const aliases = new Map<string, string>()
  for (const a of entries) if (!aliases.has(key(a.name))) aliases.set(key(a.name), a.alias)
  const pattern = [...new Set(entries.map((a) => a.name))].sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|')
  // Nome curto dentro de outra palavra nao conta.
  const find = new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, 'giu')
  return (text) => text.normalize('NFC').replace(find, (hit) => aliases.get(key(hit)) ?? 'Oferta')
}
