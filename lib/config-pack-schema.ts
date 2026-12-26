import { normalizeLaunch } from './launch/launch'
import { cleanRule, type RuleConfig } from './rules/rule-config'

/* Pacote de configuracao entre operacoes. Validacao estrita: chave desconhecida ou tipo errado recusa o pacote inteiro. */

export const PACK_FORMAT = 'scaletrack-config'
export const PACK_VERSION = 1
export const MAX_PACK_CHARS = 2_000_000
export const SECTIONS = ['rules', 'recovery', 'launchTemplates', 'criteria', 'goal'] as const
export type Section = (typeof SECTIONS)[number]

export type PackRule = { name: string; offerNames: string[]; config: RuleConfig }
export type PackCriteria = { matureDays: number; pauseBelow: number; scaleAbove: number; cpvShare: number; checkoutShare: number }
export type PackTemplate = { subject: string; body: string; cta: string }
export type Pack = {
  format: typeof PACK_FORMAT; version: typeof PACK_VERSION; exportedAt?: string
  rules?: PackRule[]
  recovery?: { delays: [number, number, number]; discountHours: number; templates: Record<'pt' | 'es', Record<'1' | '2' | '3', PackTemplate>> }
  launchTemplates?: { name: string; config: ReturnType<typeof normalizeLaunch> }[]
  criteria?: { base: PackCriteria; offers: Record<string, PackCriteria> }
  goal?: { dailyCents: number; monthlyCents: number }
}

class Bad extends Error {}
const fail = (path: string, why: string): never => { throw new Bad(`${path}: ${why}`) }
const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)

function exact(v: unknown, keys: readonly string[], path: string, optional: readonly string[] = []): Record<string, any> {
  if (!isObj(v)) return fail(path, 'esperado um objeto')
  for (const k of Object.keys(v)) if (!keys.includes(k)) fail(path, `campo desconhecido "${k}"`)
  for (const k of keys) if (!optional.includes(k) && !(k in v)) fail(path, `falta o campo "${k}"`)
  return v
}
const str = (v: unknown, path: string, min: number, max: number) => {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) fail(path, `texto de ${min} a ${max} caracteres`)
  return v as string
}
const numIn = (v: unknown, path: string, min: number, max: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail(path, `número entre ${min} e ${max}`)
  return v as number
}
const list = (v: unknown, path: string, max: number): unknown[] => {
  if (!Array.isArray(v) || v.length > max) fail(path, `lista de até ${max} itens`)
  return v as unknown[]
}

function criteria(v: unknown, path: string): PackCriteria {
  const c = exact(v, ['matureDays', 'pauseBelow', 'scaleAbove', 'cpvShare', 'checkoutShare'], path)
  const out = {
    matureDays: numIn(c.matureDays, `${path}.matureDays`, 0, 14), pauseBelow: numIn(c.pauseBelow, `${path}.pauseBelow`, 0, 20),
    scaleAbove: numIn(c.scaleAbove, `${path}.scaleAbove`, 0, 50), cpvShare: numIn(c.cpvShare, `${path}.cpvShare`, 0.001, 1),
    checkoutShare: numIn(c.checkoutShare, `${path}.checkoutShare`, 0.001, 1),
  }
  if (out.scaleAbove < out.pauseBelow) fail(path, 'scaleAbove menor que pauseBelow')
  return out
}

/** Devolve o pacote limpo ou a mensagem de erro. */
export function validatePack(input: unknown): { pack: Pack } | { error: string } {
  try {
    const p = exact(input, ['format', 'version', 'exportedAt', ...SECTIONS], 'pacote', ['exportedAt', ...SECTIONS])
    if (p.format !== PACK_FORMAT) fail('format', 'não é um pacote do ScaleTrack')
    if (p.version !== PACK_VERSION) fail('version', `versão ${PACK_VERSION} esperada`)
    const pack: Pack = { format: PACK_FORMAT, version: PACK_VERSION }
    if (p.exportedAt !== undefined) pack.exportedAt = str(p.exportedAt, 'exportedAt', 1, 40)

    if (p.rules !== undefined) {
      pack.rules = list(p.rules, 'rules', 100).map((r, i) => {
        const x = exact(r, ['name', 'offerNames', 'config'], `rules[${i}]`)
        const config = cleanRule(x.config)
        if (typeof config === 'string') fail(`rules[${i}].config`, config)
        return {
          name: str(x.name, `rules[${i}].name`, 1, 80).trim(),
          offerNames: list(x.offerNames, `rules[${i}].offerNames`, 200).map((n, k) => str(n, `rules[${i}].offerNames[${k}]`, 1, 200)),
          config: config as RuleConfig,
        }
      })
    }

    if (p.recovery !== undefined) {
      const r = exact(p.recovery, ['delays', 'discountHours', 'templates'], 'recovery')
      const d = list(r.delays, 'recovery.delays', 3)
      if (d.length !== 3) fail('recovery.delays', 'três prazos')
      const delays = d.map((n, i) => numIn(n, `recovery.delays[${i}]`, 0.25, 168)) as [number, number, number]
      if (!(delays[0] < delays[1] && delays[1] < delays[2])) fail('recovery.delays', 'prazos devem ser crescentes')
      const t = exact(r.templates, ['pt', 'es'], 'recovery.templates')
      const templates = {} as NonNullable<Pack['recovery']>['templates']
      for (const lang of ['pt', 'es'] as const) {
        const steps = exact(t[lang], ['1', '2', '3'], `recovery.templates.${lang}`)
        templates[lang] = {} as (typeof templates)['pt']
        for (const s of ['1', '2', '3'] as const) {
          const tpl = exact(steps[s], ['subject', 'body', 'cta'], `recovery.templates.${lang}.${s}`)
          templates[lang][s] = {
            subject: str(tpl.subject, `recovery.templates.${lang}.${s}.subject`, 1, 200), body: str(tpl.body, `recovery.templates.${lang}.${s}.body`, 1, 3000),
            cta: str(tpl.cta, `recovery.templates.${lang}.${s}.cta`, 1, 60),
          }
        }
      }
      pack.recovery = { delays, discountHours: numIn(r.discountHours, 'recovery.discountHours', 0.25, 168), templates }
    }

    if (p.launchTemplates !== undefined) {
      pack.launchTemplates = list(p.launchTemplates, 'launchTemplates', 100).map((l, i) => {
        const x = exact(l, ['name', 'config'], `launchTemplates[${i}]`)
        if (!isObj(x.config)) fail(`launchTemplates[${i}].config`, 'esperado um objeto')
        // Ids da conta, pagina, pixel e oferta sao da operacao de origem: nao viajam.
        return { name: str(x.name, `launchTemplates[${i}].name`, 1, 120).trim(), config: { ...normalizeLaunch(x.config), name: '', startAt: '', ads: [], accountId: '', offerId: '', pageId: '', instagramId: '', pixelId: '' } }
      })
    }

    if (p.criteria !== undefined) {
      const c = exact(p.criteria, ['base', 'offers'], 'criteria')
      if (!isObj(c.offers) || Object.keys(c.offers).length > 100) fail('criteria.offers', 'objeto de até 100 ofertas')
      const offers: Record<string, PackCriteria> = {}
      for (const [name, v] of Object.entries(c.offers)) offers[str(name, 'criteria.offers', 1, 200)] = criteria(v, `criteria.offers["${name}"]`)
      pack.criteria = { base: criteria(c.base, 'criteria.base'), offers }
    }

    if (p.goal !== undefined) {
      const g = exact(p.goal, ['dailyCents', 'monthlyCents'], 'goal')
      pack.goal = { dailyCents: numIn(g.dailyCents, 'goal.dailyCents', 0, 1e13), monthlyCents: numIn(g.monthlyCents, 'goal.monthlyCents', 0, 1e13) }
    }
    return { pack }
  } catch (e) {
    if (e instanceof Bad) return { error: e.message }
    throw e
  }
}
