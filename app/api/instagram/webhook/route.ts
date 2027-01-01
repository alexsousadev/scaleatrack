import { after, NextRequest } from 'next/server'
import { handleIncoming } from '@/lib/directs/directs'
import { parseIncoming, validSignature } from '@/lib/directs/dm-rules'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams
  const token = process.env.IG_WEBHOOK_VERIFY_TOKEN
  if (token && q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === token) {
    return new Response(q.get('hub.challenge'))
  }
  return new Response('forbidden', { status: 403 })
}

export async function POST(req: NextRequest) {
  const raw = await req.text()
  // A Meta assina com a chave do app; a documentacao nao diz se e a do Instagram ou a principal.
  const signature = req.headers.get('x-hub-signature-256')
  if (![process.env.IG_APP_SECRET, process.env.IG_WEBHOOK_SECRET].some((secret) => validSignature(raw, signature, secret))) {
    return new Response('bad signature', { status: 401 })
  }
  let body: unknown
  try { body = JSON.parse(raw) } catch { return new Response('bad json', { status: 400 }) }
  const items = parseIncoming(body)
  after(() => handleIncoming(items))
  return new Response('ok')
}
