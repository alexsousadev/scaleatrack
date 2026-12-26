import { db, initDb, newId } from '../db'
import { typedRows } from '../db/query'
import { findOffer, offerIds } from './offer-config'

export type OfferNote = { id: string; offerId: string | null; date: string; text: string }

const DATE = /^\d{4}-\d{2}-\d{2}$/

async function scope(dashboardId: string, offerId: string) {
  const offer = await findOffer(dashboardId, offerId)
  return offer ? offerIds(offer) : [offerId]
}

/** Notas do diario de bordo da oferta (e das juntadas a ela), da mais recente para a mais antiga. */
export async function getOfferNotes(dashboardId: string, offerId: string, from?: string, to?: string): Promise<OfferNote[]> {
  await initDb()
  const ids = await scope(dashboardId, offerId)
  const r = await db.execute({
    sql: `SELECT id, offer_id, date, text FROM offer_notes WHERE dashboard_id = ? AND offer_id IN (SELECT value FROM json_each(?))
          AND (? IS NULL OR date >= ?) AND (? IS NULL OR date <= ?) ORDER BY date DESC, created_at DESC LIMIT 200`,
    args: [dashboardId, JSON.stringify(ids), from ?? null, from ?? null, to ?? null, to ?? null],
  })
  return typedRows<{ id: string; offer_id: string | null; date: string; text: string }>(r).map((n) => ({ id: String(n.id), offerId: n.offer_id ?? null, date: String(n.date), text: String(n.text) }))
}

export async function addOfferNote(dashboardId: string, offerId: string, date: string, text: string): Promise<{ id: string } | { error: string }> {
  await initDb()
  const clean = text.trim().slice(0, 500)
  if (!clean) return { error: 'Escreva a anotação.' }
  if (!DATE.test(date)) return { error: 'Data inválida.' }
  const offer = await findOffer(dashboardId, offerId)
  if (!offer) return { error: 'Oferta não encontrada.' }
  const id = newId()
  await db.execute({ sql: `INSERT INTO offer_notes (id, dashboard_id, offer_id, date, text) VALUES (?,?,?,?,?)`, args: [id, dashboardId, offer.id, date, clean] })
  return { id }
}

export async function deleteOfferNote(dashboardId: string, id: string) {
  await initDb()
  await db.execute({ sql: `DELETE FROM offer_notes WHERE id = ? AND dashboard_id = ?`, args: [id, dashboardId] })
}

/** Trecho em markdown para o prompt da analise com IA. Vazio quando nao ha notas. */
export const notesPromptSection = (notes: OfferNote[]) =>
  notes.length ? `\n## Diário de bordo (mudanças feitas fora da Meta)\n${[...notes].reverse().map((n) => `- ${n.date}: ${n.text}`).join('\n')}\nConsidere essas mudanças ao explicar variações nos números.\n` : ''
