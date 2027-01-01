/** Relogio dos reels programados: roda dentro do proprio servidor, sem depender de cron externo. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NODE_ENV !== 'production') return
  const { processDue } = await import('./lib/reels/reels')
  let running = false
  setInterval(async () => {
    if (running) return
    running = true
    try { await processDue('') } catch (e) { console.error('reels', (e as Error).message) } finally { running = false }
  }, 60_000).unref()
}
