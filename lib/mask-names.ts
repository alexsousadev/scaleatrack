/** Acha os nomes dentro de um texto. Devolve [inicio, fim] de cada trecho; maiores primeiro, para cobrir "Guia + BONOS" inteiro. */
export function finder(names: string[]): (text: string) => [number, number][] {
  // O mesmo acento pode vir gravado de dois jeitos: procura pelos dois, sem mexer no texto da tela.
  const forms = new Set(names.map((n) => n.trim()).filter((n) => n.length > 2).flatMap((n) => [n.normalize('NFC'), n.normalize('NFD')]))
  if (!forms.size) return () => []
  const pattern = [...forms].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|')
  // Nome curto dentro de outra palavra nao conta.
  const find = new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}\\p{M}])`, 'giu')
  return (text) => [...text.matchAll(find)].map((m) => [m.index, m.index + m[0].length])
}
