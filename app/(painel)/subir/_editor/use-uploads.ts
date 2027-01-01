import { errMessage } from '@/lib/errors'
import { uploadMedia } from '../media'
import { useState } from 'react'
import { uid } from './api'
import type { Upload, Notice } from './types'
import type { LaunchAd, LaunchCard, LaunchConfig } from '@/lib/launch/launch'
import { list } from './parts'

export function useUploads({ c, setC, setDirty, setShown, setNotice, dashboardId, account }: {
  c: LaunchConfig
  setC: React.Dispatch<React.SetStateAction<LaunchConfig>>
  setDirty: (v: boolean) => void
  setShown: (id: string) => void
  setNotice: (n: Notice | null) => void
  dashboardId: string
  account: React.RefObject<string>
}) {
  const [uploads, setUploads] = useState<Upload[]>([])
  const nextCtName = (list: LaunchAd[]) => {
    const maxCt = list.reduce((m, a) => {
      const match = /^CT(\d+)$/i.exec(a.name.trim())
      return match ? Math.max(m, Number(match[1])) : m
    }, 0)
    let n = maxCt + 1
    while (list.some((a) => a.name.toLowerCase() === `ct${n}`)) n++
    return `CT${n}`
  }

  /** `group`: id do conjunto onde os arquivos entram. `sameGroup`: agrupa um arraste com varios arquivos no mesmo conjunto (1-1-X). */
  async function addFiles(files: File[], opts?: { group?: string; sameGroup?: boolean }) {
    const accountId = c.accountId
    let targetGroup = opts?.group
    const queue = files.map((file) => ({ file, up: { id: uid(), name: file.name, progress: 0 } as Upload }))
    setUploads((u) => [...u, ...queue.map((q) => q.up)])
    for (const { file, up } of queue) {
      const patch = (p: Partial<Upload>) => setUploads((u) => u.map((x) => (x.id === up.id ? { ...x, ...p } : x)))
      try {
        const media = await uploadMedia(file, { dashboardId, accountId }, (progress) => patch({ progress }))
        if (account.current !== accountId) return
        const groupForFile = targetGroup
        if (!targetGroup && opts?.sameGroup) targetGroup = up.id
        setUploads((u) => u.filter((x) => x.id !== up.id))
        setDirty(true)
        setC((old) => {
          const lead = groupForFile ? old.ads.find((a) => (a.group || a.id) === groupForFile) : undefined
          if (lead) {
            // Igual a Meta: o segundo criativo do conjunto CT3 se chama CT3-1.
            const leadGroup = lead.group || lead.id
            let k = 1
            while (old.ads.some((a) => a.name === `${lead.name}-${k}`)) k++
            const at = old.ads.reduce((last, a, i) => ((a.group || a.id) === leadGroup ? i : last), -1) + 1
            return { ...old, ads: [...old.ads.slice(0, at), { id: up.id, name: `${lead.name}-${k}`, group: leadGroup, ...media }, ...old.ads.slice(at)] }
          }
          return { ...old, ads: [...old.ads, { id: up.id, name: nextCtName(old.ads), ...media }] }
        })
        setShown(up.id)
      } catch (e) {
        patch({ error: errMessage(e) })
      }
    }
  }

  /** Varios arquivos viram um anuncio so, em carrossel. Quando `group` e informado, entra no mesmo conjunto. */
  async function addCarousel(files: File[], group?: string) {
    if (files.length < 2 || files.length > 10) { setNotice({ tone: 'bad', text: 'O carrossel precisa de 2 a 10 arquivos, escolhidos de uma vez.' }); return }
    const accountId = c.accountId
    const up: Upload = { id: uid(), name: `Carrossel com ${files.length} arquivos`, progress: 0 }
    setUploads((u) => [...u, up])
    const patch = (p: Partial<Upload>) => setUploads((u) => u.map((x) => (x.id === up.id ? { ...x, ...p } : x)))
    try {
      const cards: LaunchCard[] = []
      for (const [i, file] of files.entries()) {
        const media = await uploadMedia(file, { dashboardId, accountId }, (r) => patch({ progress: (i + r) / files.length }))
        cards.push({ id: uid(), ...media, kind: media.kind as LaunchCard['kind'] })
        patch({ progress: (i + 1) / files.length })
      }
      if (account.current !== accountId) return
      setUploads((u) => u.filter((x) => x.id !== up.id))
      setDirty(true)
      setC((old) => {
        const lead = group ? old.ads.find((a) => (a.group || a.id) === group) : undefined
        if (lead) {
          const leadGroup = lead.group || lead.id
          let k = 1
          while (old.ads.some((a) => a.name === `${lead.name}-${k}`)) k++
          const at = old.ads.reduce((last, a, i) => ((a.group || a.id) === leadGroup ? i : last), -1) + 1
          return { ...old, ads: [...old.ads.slice(0, at), { id: up.id, name: `${lead.name}-${k}`, group: leadGroup, kind: 'carousel', thumb: cards[0].thumb, cards }, ...old.ads.slice(at)] }
        }
        return { ...old, ads: [...old.ads, { id: up.id, name: nextCtName(old.ads), kind: 'carousel', thumb: cards[0].thumb, cards }] }
      })
      setShown(up.id)
    } catch (e) {
      patch({ error: errMessage(e) })
    }
  }
  return { uploads, setUploads, addFiles, addCarousel }
}
