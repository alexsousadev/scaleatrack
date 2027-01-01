import type { LaunchConfig, LaunchPageOption } from '@/lib/launch/launch'


export type PageDiagnostics = {
  isSystemUser: boolean
  missingPermissions: string[]
  personalCount: number
  promoteCount: number
  errors: string[]
}
export type Options = {
  currency: string; minBudget: number; warnings: string[]; business: { id: string; name: string } | null
  pages: LaunchPageOption[]; pixels: { id: string; name: string }[]; pageDiagnostics?: PageDiagnostics
  recent: { id: string; name: string; config: Partial<LaunchConfig> }[]
}
export type Upload = { id: string; name: string; progress: number; error?: string }
export type Notice = { tone: 'good' | 'bad' | 'info'; text: string; help?: string }
