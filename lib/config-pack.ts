import { db, initDb, newId } from './db'
import { PACK_FORMAT, PACK_VERSION, SECTIONS, validatePack, type Pack, type Section } from './config-pack-schema'
import { getCriteria, saveCriteria } from './creatives/creative-test-criteria'
import { getGoal, saveGoal } from './insights'
import { normalizeLaunch } from './launch/launch'
import { listOffers, offerIds } from './offers/offer-config'
import { getRecovery, saveRecovery } from './recovery/recovery'
import { listRules, ruleOffers, saveRule } from './rules/rules'

/** Exporta so configuracao reutilizavel: nada de tokens, contas, pixels, pedidos ou e-mails de remetente. */
export async function exportPack(dashboardId: string): Promise<Pack> {
  await initDb()
  const [rules, offers, recovery, templates, criteria, goal] = await Promise.all([
    listRules(dashboardId), listOffers(dashboardId), getRecovery(),
    db.execute({ sql: `SELECT name, config FROM launches WHERE dashboard_id = ? AND status = 'template' ORDER BY updated_at DESC LIMIT 100`, args: [dashboardId] }),
    getCriteria(dashboardId), getGoal(dashboardId),
  ])
  const nameOf = (id: string) => offers.find((o) => offerIds(o).includes(id))?.name
  const pack: Pack = {
    format: PACK_FORMAT, version: PACK_VERSION, exportedAt: new Date().toISOString(),
    rules: rules.map((r) => ({ name: r.name, offerNames: [...new Set(ruleOffers(r.offerId).flatMap((id) => nameOf(id) ?? []))], config: r.config })),
    recovery: { delays: recovery.delays, discountHours: recovery.discountHours, templates: recovery.templates },
    launchTemplates: (templates.rows as any[]).map((t) => ({ name: String(t.name), config: { ...normalizeLaunch(JSON.parse(String(t.config))), name: '', startAt: '', ads: [], accountId: '', offerId: '', pageId: '', instagramId: '', pixelId: '' } })),
    criteria, goal,
  }
  const checked = validatePack(pack)
  return 'pack' in checked ? checked.pack : (() => { throw new Error('Não foi possível montar o pacote.') })()
}

export type ImportPlan = { section: Section; label: string; count: number; notes: string[] }

/** Prévia (apply = false) ou gravação das seções escolhidas. Regras entram desligadas e simulando. */
export async function importPack(dashboardId: string, pack: Pack, chosen: Section[], apply: boolean): Promise<ImportPlan[]> {
  await initDb()
  const offers = chosen.includes('rules') && pack.rules?.length ? await listOffers(dashboardId) : []
  const plan: ImportPlan[] = []
  for (const section of SECTIONS) {
    if (!chosen.includes(section) || pack[section] === undefined) continue

    if (section === 'rules') {
      const notes: string[] = []
      let count = 0
      for (const r of pack.rules!) {
        const ids: string[] = []
        const missing: string[] = []
        for (const n of r.offerNames) {
          const o = offers.find((x) => x.name.trim().toLowerCase() === n.trim().toLowerCase())
          if (o) ids.push(o.id); else missing.push(n)
        }
        // Regra que era de certas ofertas nao pode virar "todas as ofertas" por falta de nome igual.
        if (r.offerNames.length && !ids.length) { notes.push(`"${r.name}" ignorada: nenhuma oferta com o mesmo nome aqui.`); continue }
        if (missing.length) notes.push(`"${r.name}": sem oferta equivalente para ${missing.join(', ')}.`)
        count++
        if (apply) {
          const saved = await saveRule(dashboardId, { name: r.name, offerId: ids.join(','), config: r.config })
          if ('id' in saved) await db.execute({ sql: `UPDATE rules SET enabled = 0, live = 0 WHERE id = ? AND dashboard_id = ?`, args: [saved.id, dashboardId] })
          else notes.push(`"${r.name}" não foi importada: ${saved.error}`)
        }
      }
      plan.push({ section, label: 'Regras (entram desligadas)', count, notes })
    } else if (section === 'recovery') {
      if (apply) {
        const current = await getRecovery()
        await saveRecovery({ ...current, delays: pack.recovery!.delays, discountHours: pack.recovery!.discountHours, templates: pack.recovery!.templates })
      }
      plan.push({ section, label: 'Recuperação: prazos e e-mails', count: 1, notes: ['Configuração global de recuperação (vale para todas as operações). Remetente, chaves e modos por oferta não são alterados.'] })
    } else if (section === 'launchTemplates') {
      if (apply) {
        for (const t of pack.launchTemplates!) {
          await db.execute({ sql: `INSERT INTO launches (id, dashboard_id, name, status, config) VALUES (?,?,?,?,?)`, args: [newId(), dashboardId, t.name, 'template', JSON.stringify(t.config)] })
        }
      }
      plan.push({ section, label: 'Modelos de /subir', count: pack.launchTemplates!.length, notes: ['Conta, página, pixel e oferta precisam ser escolhidos de novo.'] })
    } else if (section === 'criteria') {
      if (apply) await saveCriteria(dashboardId, pack.criteria)
      plan.push({ section, label: 'Critérios de testes', count: 1 + Object.keys(pack.criteria!.offers).length, notes: ['Substitui os critérios atuais.'] })
    } else if (section === 'goal') {
      if (apply) await saveGoal(dashboardId, pack.goal)
      plan.push({ section, label: 'Metas', count: 1, notes: ['Substitui a meta atual.'] })
    }
  }
  return plan
}
