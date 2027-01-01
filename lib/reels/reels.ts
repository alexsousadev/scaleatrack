import { randomBytes } from 'node:crypto'
import { db, initDb, newId } from '../db'
import { unseal } from '../auth/secret-box'
import { API, accountsOf, call } from '../directs/directs'
import { deletePost, insertPost } from '../repo/organic-profiles'
import { CHUNK, MAX_CAPTION, MAX_SIZE } from './limits'

export type ReelJob = {
  id: string; dashboard_id: string; profile_id: string; post_id: string; caption: string; cta_word: string; publish_at: string
  planned_date: string; size: number; secret: string; mime: string; status: string; container_id: string; permalink: string; error: string; origin: string
  fb_status: string; fb_video_id: string; fb_permalink: string; fb_error: string
}

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

async function jobById(dashboardId: string, id: string) {
  await initDb()
  const r = await db.execute({ sql: `SELECT * FROM reel_jobs WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] })
  return r.rows[0] as unknown as ReelJob | undefined
}

const set = (id: string, status: string, extra: { container_id?: string; permalink?: string; error?: string } = {}) =>
  db.execute({
    sql: `UPDATE reel_jobs SET status = ?, container_id = COALESCE(?, container_id), permalink = COALESCE(?, permalink), error = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [status, extra.container_id ?? null, extra.permalink ?? null, extra.error ?? '', id],
  })

export async function listJobs(dashboardId: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT id, profile_id, caption, publish_at, status, permalink, error, fb_status, fb_permalink, fb_error FROM reel_jobs WHERE dashboard_id = ? AND status <> 'enviando' ORDER BY publish_at DESC LIMIT 50`,
    args: [dashboardId],
  })
  return r.rows as unknown as ReelJob[]
}

export async function createJob(dashboardId: string, input: any) {
  await initDb()
  const profileId = clean(input?.profileId, 40)
  if (!(await accountsOf(dashboardId)).some((a) => a.profile_id === profileId)) throw new Error('Escolha um perfil conectado.')
  const size = Number(input?.size)
  if (!(size > 0 && size <= MAX_SIZE)) throw new Error('O vídeo precisa ter até 100 MB.')
  const at = Date.parse(String(input?.publishAt))
  if (!at) throw new Error('Informe o dia e a hora.')
  const planned = /^\d{4}-\d{2}-\d{2}$/.test(input?.plannedDate) ? input.plannedDate : new Date(at).toISOString().slice(0, 10)
  // Envios abandonados no meio nao ficam ocupando o banco.
  await db.execute(`DELETE FROM reel_chunks WHERE job_id IN (SELECT id FROM reel_jobs WHERE status = 'enviando' AND created_at < datetime('now', '-1 day'))`)
  await db.execute(`DELETE FROM reel_jobs WHERE status = 'enviando' AND created_at < datetime('now', '-1 day')`)
  const id = newId()
  await db.execute({
    sql: `INSERT INTO reel_jobs (id, dashboard_id, profile_id, caption, cta_word, publish_at, planned_date, size, secret, mime, fb_status, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,'enviando')`,
    args: [id, dashboardId, profileId, clean(input?.caption, MAX_CAPTION), clean(input?.ctaWord, 60), new Date(at).toISOString(), planned, size, randomBytes(24).toString('hex'), input?.mime === 'video/quicktime' ? 'video/quicktime' : 'video/mp4', input?.facebook === true ? 'pendente' : ''],
  })
  return id
}

export async function addChunk(dashboardId: string, id: string, idx: number, data: Uint8Array) {
  const job = await jobById(dashboardId, id)
  if (!job || job.status !== 'enviando') throw new Error('Envio não encontrado.')
  if (!Number.isInteger(idx) || idx < 0 || idx >= Math.ceil(job.size / CHUNK) || data.length > CHUNK) throw new Error('Pedaço inválido.')
  await db.execute({ sql: `INSERT OR REPLACE INTO reel_chunks (job_id, idx, data) VALUES (?, ?, ?)`, args: [id, idx, data] })
}

/** Fim do upload: confere o tamanho, programa e coloca o reel na fila do perfil. */
export async function scheduleJob(dashboardId: string, id: string, origin: string) {
  const job = await jobById(dashboardId, id)
  if (!job || job.status !== 'enviando') throw new Error('Envio não encontrado.')
  const r = await db.execute({ sql: `SELECT SUM(LENGTH(data)) AS n FROM reel_chunks WHERE job_id = ?`, args: [id] })
  if (Number((r.rows[0] as any).n) !== Number(job.size)) throw new Error('O vídeo não chegou inteiro. Envie de novo.')
  const postId = newId()
  await insertPost(postId, dashboardId, {
    profile_id: job.profile_id, code: '', title: job.caption.split('\n')[0].slice(0, 120) || 'Reel programado', cta_word: job.cta_word,
    status: 'agendado', script_path: '', video_path: '', post_url: '', planned_date: job.planned_date, posted_at: null,
    views: 0, comments: 0, saves: 0, notes: '',
  })
  await db.execute({ sql: `UPDATE reel_jobs SET status = 'agendado', post_id = ?, origin = ?, updated_at = datetime('now') WHERE id = ?`, args: [postId, origin, id] })
}

export async function cancelJob(dashboardId: string, id: string) {
  const job = await jobById(dashboardId, id)
  if (!job) return
  if (job.status === 'preparando' || job.status === 'publicando' || job.fb_status === 'publicando') throw new Error('Este reel está sendo publicado agora.')
  if (job.status !== 'publicado' && job.fb_status !== 'publicado' && job.post_id) await deletePost(dashboardId, job.post_id)
  await db.execute({ sql: `DELETE FROM reel_chunks WHERE job_id = ?`, args: [id] })
  await db.execute({ sql: `DELETE FROM reel_jobs WHERE id = ?`, args: [id] })
}

export async function retryJob(dashboardId: string, id: string, origin: string) {
  const job = await jobById(dashboardId, id)
  // So repete o que falhou: o que ja saiu nunca e publicado de novo.
  if (job?.status === 'erro') await db.execute({ sql: `UPDATE reel_jobs SET status = 'agendado', container_id = '', error = '', origin = ?, updated_at = datetime('now') WHERE id = ?`, args: [origin, id] })
  if (job?.fb_status === 'erro') await db.execute({ sql: `UPDATE reel_jobs SET fb_status = 'pendente', fb_video_id = '', fb_error = '', origin = ?, updated_at = datetime('now') WHERE id = ?`, args: [origin, id] })
}

/** Troca de status que so um processo consegue fazer: evita publicar duas vezes. */
async function claim(id: string, from: string, to: string) {
  const r = await db.execute({ sql: `UPDATE reel_jobs SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = ?`, args: [to, id, from] })
  return !!r.rowsAffected
}

/** Video de um job em andamento, para a Meta baixar. Sem a chave certa, nada. */
export async function videoFor(id: string, secret: string) {
  await initDb()
  const r = await db.execute({
    sql: `SELECT size, mime FROM reel_jobs WHERE id = ? AND secret = ? AND status IN ('preparando', 'processando', 'publicando')`,
    args: [id, secret],
  })
  return r.rows[0] as unknown as { size: number; mime: string } | undefined
}

/** Le so os pedacos que cobrem o intervalo pedido, um por vez. */
export async function* videoBytes(id: string, start: number, end: number) {
  for (let i = Math.floor(start / CHUNK); i * CHUNK <= end; i++) {
    const r = await db.execute({ sql: `SELECT data FROM reel_chunks WHERE job_id = ? AND idx = ?`, args: [id, i] })
    if (!r.rows.length) throw new Error('Video incompleto.')
    const data = Buffer.from((r.rows[0] as any).data)
    yield data.subarray(Math.max(0, start - i * CHUNK), Math.min(data.length, end + 1 - i * CHUNK))
  }
}

/** Apaga o video quando todos os destinos ja publicaram. */
const dropVideo = (id: string) => db.execute({
  sql: `DELETE FROM reel_chunks WHERE job_id IN (SELECT id FROM reel_jobs WHERE id = ? AND status = 'publicado' AND fb_status IN ('', 'publicado'))`,
  args: [id],
})

const setFb = (id: string, status: string, extra: { videoId?: string; permalink?: string; error?: string } = {}) =>
  db.execute({
    sql: `UPDATE reel_jobs SET fb_status = ?, fb_video_id = COALESCE(?, fb_video_id), fb_permalink = COALESCE(?, fb_permalink), fb_error = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [status, extra.videoId ?? null, extra.permalink ?? null, extra.error ?? '', id],
  })

async function wholeVideo(job: ReelJob) {
  const parts: Buffer[] = []
  for await (const part of videoBytes(job.id, 0, job.size - 1)) parts.push(part)
  return Buffer.concat(parts)
}

async function advanceFacebook(job: ReelJob, wait: number) {
  const acc = (await accountsOf(job.dashboard_id)).find((a) => a.profile_id === job.profile_id)
  if (!acc) { await setFb(job.id, 'erro', { error: 'Conta desconectada. Conecte e tente de novo.' }); return }
  const token = unseal(acc.token)
  try {
    // O token guardado e o da Pagina ligada ao Instagram: /me devolve a propria Pagina.
    const page = await call<{ id: string }>(`${API}/me?fields=id`, token)
    const edge = `${API}/${page.id}/video_reels`
    let videoId = job.fb_video_id
    if (job.fb_status === 'pendente') {
      const r = await db.execute({ sql: `UPDATE reel_jobs SET fb_status = 'publicando', updated_at = datetime('now') WHERE id = ? AND fb_status = 'pendente'`, args: [job.id] })
      if (!r.rowsAffected) return
      const start = await call<{ video_id?: string; upload_url?: string }>(edge, token, { upload_phase: 'start' })
      if (!start.video_id) throw new Error('O Facebook não criou o envio.')
      videoId = start.video_id
      const res = await fetch(start.upload_url || `https://rupload.facebook.com/video-upload/v27.0/${videoId}`, {
        method: 'POST',
        // Os bytes vao direto: se o Facebook baixasse do nosso link, a hospedagem recusava com 429.
        headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(job.size), 'Content-Type': 'application/octet-stream' },
        body: new Uint8Array(await wholeVideo(job)),
        signal: AbortSignal.timeout(240_000),
      })
      const json: any = await res.json().catch(() => null)
      if (!res.ok || json?.success === false) throw new Error(String(json?.debug_info?.message || json?.error?.message || `O Facebook não recebeu o vídeo (${res.status}).`))
      await call(edge, token, { upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED', description: job.caption })
      await setFb(job.id, 'processando', { videoId })
    }
    for (let tries = 0; ; tries++) {
      const { status: s } = await call<{ status?: any }>(`${API}/${videoId}?fields=status`, token)
      const failed = [s?.uploading_phase, s?.processing_phase, s?.publishing_phase].find((p) => p?.status === 'error')
      if (failed || ['error', 'expired', 'upload_failed'].includes(s?.video_status)) throw new Error(failed?.error?.message || 'O Facebook recusou o vídeo.')
      if (s?.publishing_phase?.publish_status === 'published' || s?.publishing_phase?.status === 'complete') break
      if (tries >= 8) return
      await new Promise((r) => setTimeout(r, wait))
    }
    await setFb(job.id, 'publicado', { permalink: `https://www.facebook.com/reel/${videoId}` })
    await dropVideo(job.id)
  } catch (e) {
    await setFb(job.id, 'erro', { error: String((e as Error).message).slice(0, 300) })
  }
}

async function advance(job: ReelJob, origin: string, wait: number) {
  const acc = (await accountsOf(job.dashboard_id)).find((a) => a.profile_id === job.profile_id)
  if (!acc) { await set(job.id, 'erro', { error: 'Conta desconectada. Conecte e tente de novo.' }); return }
  const token = unseal(acc.token)
  try {
    let containerId = job.container_id
    if (job.status === 'agendado') {
      if (!(await claim(job.id, 'agendado', 'preparando'))) return
      // A Meta baixa o video deste link; funciona com qualquer tipo de login.
      const query = new URLSearchParams({ media_type: 'REELS', video_url: `${job.origin || origin}/api/reels/video/${job.id}/${job.secret}`, caption: job.caption, share_to_feed: 'true' })
      const container = await call<{ id?: string }>(`${API}/${acc.ig_user_id}/media?${query}`, token, {})
      if (!container.id) throw new Error('A Meta não criou o envio.')
      containerId = container.id
      await set(job.id, 'processando', { container_id: containerId })
    }
    // A Meta leva alguns segundos para processar; o que nao ficar pronto agora sai na proxima rodada.
    for (let tries = 0; ; tries++) {
      const s = await call<{ status_code?: string; status?: string }>(`${API}/${containerId}?fields=status_code,status`, token)
      if (s.status_code === 'FINISHED') break
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error(s.status || 'A Meta recusou o vídeo.')
      if (tries >= 8) return
      await new Promise((r) => setTimeout(r, wait))
    }
    if (!(await claim(job.id, 'processando', 'publicando'))) return
    const done = await call<{ id?: string }>(`${API}/${acc.ig_user_id}/media_publish`, token, { creation_id: containerId })
    const permalink = await call<{ permalink?: string }>(`${API}/${done.id}?fields=permalink`, token).then((m) => m.permalink ?? '').catch(() => '')
    await set(job.id, 'publicado', { permalink })
    await db.execute({
      sql: `UPDATE organic_posts SET status = 'postado', posted_at = ?, post_url = ?, updated_at = datetime('now') WHERE id = ?`,
      args: [new Date().toISOString().slice(0, 10), permalink, job.post_id],
    })
    await dropVideo(job.id)
  } catch (e) {
    await set(job.id, 'erro', { error: String((e as Error).message).slice(0, 300) })
  }
}

/** Publica o que ja chegou na hora. Com id, so aquele (botao "publicar agora"). */
export async function processDue(origin: string, id = '', wait = 5000) {
  await initDb()
  // Parado no envio: volta para a fila. Parado na publicacao: nao repete, para nao sair duas vezes.
  await db.execute(`UPDATE reel_jobs SET status = 'agendado' WHERE status = 'preparando' AND updated_at < datetime('now', '-10 minutes')`)
  await db.execute(`UPDATE reel_jobs SET status = 'erro', error = 'A publicação foi interrompida. Confira no Instagram antes de tentar de novo.' WHERE status = 'publicando' AND updated_at < datetime('now', '-10 minutes')`)
  await db.execute(`UPDATE reel_jobs SET fb_status = 'erro', fb_error = 'A publicação foi interrompida. Confira a Página antes de tentar de novo.' WHERE fb_status = 'publicando' AND updated_at < datetime('now', '-10 minutes')`)
  const r = await db.execute({
    sql: `SELECT * FROM reel_jobs WHERE status <> 'enviando' AND (status IN ('agendado', 'processando') OR fb_status IN ('pendente', 'processando')) AND publish_at <= ? AND (? = '' OR id = ?) ORDER BY publish_at LIMIT 3`,
    args: [new Date().toISOString(), id, id],
  })
  for (const job of r.rows as unknown as ReelJob[]) {
    if (job.status === 'agendado' || job.status === 'processando') await advance(job, origin, wait)
    if (job.fb_status === 'pendente' || job.fb_status === 'processando') await advanceFacebook(job, wait)
  }
  return r.rows.length
}
