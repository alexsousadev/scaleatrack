import { panelGuard } from '@/lib/auth/panel-auth'
import { NextRequest, NextResponse } from 'next/server'
import { buildEmail, cleanRecovery } from '@/lib/recovery/recovery-plan'
import { getRecovery } from '@/lib/recovery/recovery'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Previa com dados de exemplo, usando o texto ainda nao salvo que a tela mandar. */
export async function POST(req: NextRequest) {
  { const denied = await panelGuard(); if (denied) return denied }
  try {
    const body = await req.json().catch(() => ({}))
    const saved = await getRecovery()
    const s = cleanRecovery({ ...saved, templates: body.templates ?? saved.templates, variants: body.variants ?? saved.variants }, saved)
    const lang = body.lang === 'es' ? 'es' : 'pt'
    const step = [1, 2, 3].includes(Number(body.step)) ? (Number(body.step) as 1 | 2 | 3) : 1
    const mail = buildEmail({
      step, lang, templates: s.templates, variants: s.variants, variant: body.variant === 'B' ? 'B' : 'A', name: lang === 'es' ? 'María López' : 'Maria Silva',
      product: lang === 'es' ? 'Guía Visual de Hidroponía' : 'Guia Visual de Hidroponia', method: 'pix',
      link: 'https://exemplo.com/checkout', discountLabel: '50% OFF', discountHours: s.discountHours,
      optoutUrl: 'https://exemplo.com/sair', sender: s.fromName || 'Seu nome',
    })
    return NextResponse.json({ subject: mail.subject, html: mail.html })
  } catch (e) {
    return errorResponse(e)
  }
}
