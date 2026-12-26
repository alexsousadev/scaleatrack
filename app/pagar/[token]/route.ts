import { NextRequest, NextResponse } from 'next/server'
import QRCode from 'qrcode'
import { resolveClick } from '@/lib/recovery/recovery'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const T = {
  pt: {
    title: 'Pague com Pix', scan: 'Abra o app do seu banco e escaneie o QR Code', or: 'Ou copie o código e cole em Pix Copia e Cola:',
    copy: 'Copiar código Pix', copied: 'Código copiado!', expired: 'O Pix expirou ou não funciona?', again: 'Gerar um novo Pix',
    paid: 'Pagamento confirmado!', paidText: 'Seu pagamento já foi aprovado. Confira seu e-mail para acessar a compra.',
    invalid: 'Link inválido ou expirado.',
  },
  es: {
    title: 'Paga con Pix', scan: 'Abre la app de tu banco y escanea el código QR', or: 'O copia el código y pégalo en Pix Copia y Pega:',
    copy: 'Copiar código Pix', copied: '¡Código copiado!', expired: '¿El Pix venció o no funciona?', again: 'Generar un nuevo pago',
    paid: '¡Pago confirmado!', paidText: 'Tu pago ya fue aprobado. Revisa tu correo para acceder a tu compra.',
    invalid: 'Enlace inválido o vencido.',
  },
}

const page = (lang: 'pt' | 'es', title: string, body: string, status = 200) =>
  new NextResponse(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b}main{max-width:420px;margin:0 auto;padding:24px 16px}.card{background:#fff;border-radius:14px;padding:24px;text-align:center}
h1{font-size:20px;margin:0 0 6px}p{color:#52525b;line-height:1.5}.qr{width:240px;max-width:100%;margin:12px auto}.code{font-family:monospace;font-size:12px;word-break:break-all;background:#f4f4f5;border-radius:8px;padding:10px;text-align:left}
button,a.btn{display:block;width:100%;box-sizing:border-box;border:0;border-radius:10px;padding:14px;font-size:16px;font-weight:bold;cursor:pointer;text-decoration:none;margin-top:12px}
button{background:#16a34a;color:#fff}a.btn{background:#e4e4e7;color:#18181b}.small{font-size:13px;margin-top:20px}</style></head>
<body><main><div class="card">${body}</div></main></body></html>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } })

export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const { token } = await ctx.params
  const r = await resolveClick(token, Number(req.nextUrl.searchParams.get('p')) || 1)
  if (r.type === 'redirect') return NextResponse.redirect(r.url, 302)
  if (r.type === 'invalid') return page('pt', T.pt.invalid, `<h1>${T.pt.invalid}</h1><p>${T.es.invalid}</p>`, 404)
  const t = T[r.lang]
  if (r.type === 'paid') return page(r.lang, t.paid, `<h1>✅ ${t.paid}</h1><p>${t.paidText}</p>`)

  const qr = await QRCode.toString(r.code, { type: 'svg', margin: 1, width: 240 })
  const amount = r.currency === 'BRL' && r.amountCents ? `<p><b>${(r.amountCents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</b></p>` : ''
  return page(r.lang, t.title, `<h1>${t.title}</h1>${r.product ? `<p>${esc(r.product)}</p>` : ''}${amount}
<p>${t.scan}</p><div class="qr">${qr}</div>
<p>${t.or}</p><div class="code" id="c">${esc(r.code)}</div>
<button type="button" id="b" onclick="navigator.clipboard.writeText(document.getElementById('c').textContent).then(function(){document.getElementById('b').textContent='${t.copied}'})">${t.copy}</button>
${r.checkout ? `<p class="small">${t.expired}</p><a class="btn" href="${esc(r.checkout)}">${t.again}</a>` : ''}`)
}
