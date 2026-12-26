import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('route.ts') ? [p] : []
  })
}

describe('schemas das rotas', () => {
  it('nao usam z.any() obrigatorio (zod 4 exige a chave e quebra clientes que omitem o campo)', () => {
    const bad = walk('app/api').filter((f) => /z\.any\(\)(?!\.optional\(\))/.test(readFileSync(f, 'utf8')))
    expect(bad).toEqual([])
  })
})
