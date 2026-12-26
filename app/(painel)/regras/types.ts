import type { RuleConfig, Values } from '@/lib/rules/rule-config'

export type Offer = { id: string; name: string }
export type Campaign = { id: string; name: string; account: string; active: boolean; offerId: string | null }
export type Rule = { id: string; dashboardId: string; offerId: string; offerIds: string[]; offerNames: string[]; removed: number; name: string; config: RuleConfig; enabled: boolean; live: boolean; lastRunAt: string | null; lastResult: string | null }
export type Verdict = { id: string; name: string; offer: string | null; values: Values; outcome: 'act' | 'skip'; detail: string }
