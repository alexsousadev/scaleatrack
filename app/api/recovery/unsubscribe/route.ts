import { NextRequest, NextResponse } from 'next/server'
import { optOut } from '@/lib/recovery/recovery'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const page = (ok: boolean) =>
  new NextResponse(
    `<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>E-mails</title></head>
<body style="font-family:Arial,sans-serif;max-width:480px;margin:60px auto;padding:0 16px;color:#18181b;text-align:center">
<h1 style="font-size:20px">${ok ? 'Pronto! Você não vai mais receber estes avisos.' : 'Link inválido.'}</h1>
<p style="color:#71717a">${ok ? '¡Listo! Ya no recibirás estos avisos.' : 'Enlace inválido.'}</p></body></html>`,
    { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )

async function handle(req: NextRequest) {
  const q = req.nextUrl.searchParams
  return page(await optOut(q.get('e') || '', q.get('t') || ''))
}

export const GET = handle
/** Descadastro em um clique do Gmail/Outlook (List-Unsubscribe-Post). */
export const POST = handle
