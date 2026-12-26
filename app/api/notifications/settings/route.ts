import { getSettings, pushPublicKey, saveSettings } from '@/lib/notifications/notifications'

import { route, z } from '@/lib/http/route'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const GET = route({ auth: 'panel' }, async () => ({ settings: await getSettings(), publicKey: await pushPublicKey() }))

export const PUT = route({ auth: 'panel', body: z.looseObject({}) }, async ({ body }) => ({ settings: await saveSettings(body) }))
