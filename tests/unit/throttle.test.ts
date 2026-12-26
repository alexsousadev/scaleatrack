import { describe, expect, it, vi } from 'vitest'
import { throttled } from '@/lib/http/throttle'

describe('throttled', () => {
  it('executa no maximo 1x por intervalo e volta a executar depois', async () => {
    const fn = vi.fn()
    expect(throttled('t', 60_000, fn, 1000)).toBe(true)
    expect(throttled('t', 60_000, fn, 30_000)).toBe(false)
    expect(throttled('other', 60_000, fn, 30_000)).toBe(true)
    expect(throttled('t', 60_000, fn, 61_001)).toBe(true)
    await new Promise((r) => setTimeout(r))
    expect(fn).toHaveBeenCalledTimes(3)
  })

  it('erro da tarefa nao vira rejeicao solta', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    throttled('boom', 1, () => { throw new Error('x') }, 5)
    await new Promise((r) => setTimeout(r))
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})
