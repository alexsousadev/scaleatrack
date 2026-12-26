import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import { GET, HEAD } from '@/app/l/[slug]/route'
import { db, initDb, newId } from '@/lib/db'
import { MIGRATIONS } from '@/lib/db/migrations'
import { ingestOrder } from '@/lib/orders/orders'
import type { NormalizedOrder } from '@/lib/orders/adapters/base'
import { buildTrackedUrl, campaignSlug, httpUrl, newSlug, shortUrl, validSlug } from '@/lib/organic/organic-links'
import { insertOrganicLink, organicLinkStats } from '@/lib/repo/organic'
import { detectTrafficSource, organicChannelOf } from '@/lib/tracking/utm'
import { freshDashboard } from './helpers'

const hit = (slug: string, qs = '') => GET(new NextRequest(`http://localhost/l/${slug}${qs}`), { params: Promise.resolve({ slug }) })

async function seedLink(over: Partial<Parameters<typeof insertOrganicLink>[0]> = {}) {
  const dashboard_id = await freshDashboard()
  const link = { id: newId(), dashboard_id, offer_id: 'of1', channel: 'instagram', placement: 'bio', campaign: 'lancamento', slug: newSlug(), target_url: 'https://lp.test/oferta?ref=abc', ...over }
  await insertOrganicLink(link)
  return link
}
const clicks = async (id: string) => Number((await db.execute({ sql: `SELECT clicks FROM organic_links WHERE id = ?`, args: [id] })).rows[0].clicks)

describe('migracao 4', () => {
  it('cria organic_links e as colunas novas, com traffic_mode pago por padrao', async () => {
    await initDb()
    expect(MIGRATIONS.map((m) => m.version)).toContain(4)
    expect((await db.execute(`PRAGMA table_info(organic_links)`)).rows.map((r) => r.name)).toEqual(expect.arrayContaining(['dashboard_id', 'offer_id', 'channel', 'placement', 'campaign', 'slug', 'target_url', 'clicks', 'archived']))
    expect((await db.execute(`PRAGMA table_info(orders)`)).rows.map((r) => r.name)).toEqual(expect.arrayContaining(['organic_channel', 'organic_link_id']))
    const d = await freshDashboard()
    await db.execute({ sql: `INSERT INTO offers (id, dashboard_id, name) VALUES ('o-old', ?, 'Antiga')`, args: [d] })
    expect((await db.execute(`SELECT traffic_mode FROM offers WHERE id = 'o-old'`)).rows[0].traffic_mode).toBe('paid')
  })

  it('slug e unico', async () => {
    const l = await seedLink()
    await expect(insertOrganicLink({ ...l, id: newId() })).rejects.toThrow(/unique/i)
  })
})

describe('URL e UTMs do link', () => {
  const p = { channel: 'instagram', placement: 'bio', campaign: 'verao-26', slug: 'abc23xy' }

  it('gera as quatro UTMs', () => {
    const u = new URL(buildTrackedUrl('https://lp.test/oferta', p))
    expect(Object.fromEntries(u.searchParams)).toEqual({ utm_source: 'instagram', utm_medium: 'bio', utm_campaign: 'verao-26', utm_content: 'abc23xy' })
  })

  it('preserva querystring e hash, e troca utm_* repetidas', () => {
    const u = new URL(buildTrackedUrl('https://lp.test/oferta?ref=a&utm_source=velho#topo', p))
    expect(u.searchParams.get('ref')).toBe('a')
    expect(u.searchParams.getAll('utm_source')).toEqual(['instagram'])
    expect(u.hash).toBe('#topo')
  })

  it('so aceita http/https', () => {
    expect(() => buildTrackedUrl('javascript:alert(1)', p)).toThrow()
    expect(httpUrl('ftp://x.com')).toBeNull()
    expect(httpUrl('https://x.com/a')?.hostname).toBe('x.com')
  })

  it('slug curto valido e campanha em slug', () => {
    for (let i = 0; i < 50; i++) expect(validSlug(newSlug())).toBe(true)
    expect(validSlug('1234567')).toBe(false)
    expect(validSlug('../etc')).toBe(false)
    expect(campaignSlug('Lançamento Verão 26!')).toBe('lancamento-verao-26')
    expect(shortUrl('https://x.com/', 'abc')).toBe('https://x.com/l/abc')
  })
})

describe('/l/[slug]', () => {
  it('redireciona 302 para o destino salvo e conta o clique', async () => {
    const l = await seedLink()
    const res = await hit(l.slug)
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://lp.test/oferta?ref=abc')
    await hit(l.slug)
    expect(await clicks(l.id)).toBe(2)
  })

  it('slug inexistente ou invalido responde 404 sem contar', async () => {
    expect((await hit('naoexiste')).status).toBe(404)
    expect((await hit('..%2F..%2Fx')).status).toBe(404)
    expect((await hit('a')).status).toBe(404)
  })

  it('nao ha open redirect: parametros da requisicao nao mudam o destino', async () => {
    const l = await seedLink()
    const res = await hit(l.slug, '?url=https://evil.test&next=https://evil.test&target_url=https://evil.test')
    expect(res.headers.get('location')).toBe('https://lp.test/oferta?ref=abc')
  })

  it('destino salvo com esquema perigoso nunca e seguido', async () => {
    const l = await seedLink({ target_url: 'javascript:alert(1)' })
    expect((await hit(l.slug)).status).toBe(404)
  })

  it('HEAD nao conta clique', async () => {
    const l = await seedLink()
    const res = await HEAD(new NextRequest(`http://localhost/l/${l.slug}`, { method: 'HEAD' }), { params: Promise.resolve({ slug: l.slug }) })
    expect(res.status).toBe(302)
    expect(await clicks(l.id)).toBe(0)
  })
})

describe('atribuicao organica', () => {
  it('instagram/whatsapp/tiktok sem anuncio sao organicos com canal', () => {
    for (const [source, channel] of [['instagram', 'instagram'], ['ig', 'instagram'], ['WhatsApp', 'whatsapp'], ['wa', 'whatsapp'], ['tiktok', 'tiktok'], ['tt', 'tiktok']]) {
      const utms = { utm_source: source, utm_medium: 'bio', utm_campaign: 'x', utm_content: 'abc23xy' }
      expect(detectTrafficSource(utms)).toBe('organic')
      expect(organicChannelOf(utms)).toBe(channel)
    }
  })

  it('tiktok pago continua pago: ttclid, medium de anuncio ou ids de campanha', () => {
    expect(detectTrafficSource({ utm_source: 'tiktok' }, { ttclid: 'T1' })).toBe('tiktok')
    expect(detectTrafficSource({ utm_source: 'tiktok', utm_medium: 'cpc' })).toBe('tiktok')
    expect(detectTrafficSource({ utm_source: 'TIKTOK', utm_campaign: 'Camp|1700000000000001', utm_medium: 'Conj|1700000000000002' })).toBe('tiktok')
    expect(organicChannelOf({ utm_source: 'tiktok' }, { ttclid: 'T1' })).toBeNull()
  })

  it('Instagram/Facebook de anuncio continuam meta', () => {
    expect(detectTrafficSource({ utm_source: 'ig', utm_campaign: 'C|120210987654320123' })).toBe('meta')
    expect(detectTrafficSource({ utm_source: 'instagram' }, { fbclid: 'F1' })).toBe('meta')
    expect(detectTrafficSource({ utm_source: 'FB' })).toBe('meta')
  })

  const order = (over: Partial<NormalizedOrder>): NormalizedOrder => ({
    externalId: newId(), status: 'paid', grossCents: 10000, netCents: 9000, utms: {}, createdAt: new Date().toISOString(),
    items: [{ productName: 'Curso', priceCents: 10000 }], ...over,
  } as NormalizedOrder)
  const saved = async (d: string, externalId: string) => (await db.execute({ sql: `SELECT traffic_source, organic_channel, organic_link_id, campaign_id FROM orders WHERE dashboard_id = ? AND external_id = ?`, args: [d, externalId] })).rows[0]

  it('venda pelo link rastreado vira organica com canal e link, mesmo com fbclid', async () => {
    const l = await seedLink({ channel: 'whatsapp', placement: 'grupo' })
    const o = order({ utms: { utm_source: 'whatsapp', utm_medium: 'grupo', utm_campaign: 'lancamento', utm_content: l.slug }, clickIds: { fbclid: 'F1' } })
    await ingestOrder(l.dashboard_id, 'kirvano', o, {})
    expect(await saved(l.dashboard_id, o.externalId)).toMatchObject({ traffic_source: 'organic', organic_channel: 'whatsapp', organic_link_id: l.id, campaign_id: null })
    const [row] = await organicLinkStats(l.dashboard_id, ['of1'], '2000-01-01', '2100-01-01')
    expect(row).toMatchObject({ sales: 1, revenue: 9000 })
  })

  it('utm_source=instagram sem slug tambem e organica; tiktok com ttclid segue paga', async () => {
    const d = await freshDashboard()
    const ig = order({ utms: { utm_source: 'instagram', utm_medium: 'stories', utm_campaign: 'promo' } })
    const tt = order({ utms: { utm_source: 'tiktok', utm_campaign: 'promo' }, clickIds: { ttclid: 'T9' } })
    await ingestOrder(d, 'kirvano', ig, {})
    await ingestOrder(d, 'kirvano', tt, {})
    expect(await saved(d, ig.externalId)).toMatchObject({ traffic_source: 'organic', organic_channel: 'instagram', organic_link_id: null })
    expect(await saved(d, tt.externalId)).toMatchObject({ traffic_source: 'tiktok', organic_channel: null })
  })

  it('slug de outra operacao nao atribui', async () => {
    const l = await seedLink()
    const d = await freshDashboard()
    const o = order({ utms: { utm_source: 'instagram', utm_content: l.slug } })
    await ingestOrder(d, 'kirvano', o, {})
    expect((await saved(d, o.externalId)).organic_link_id).toBeNull()
  })
})
