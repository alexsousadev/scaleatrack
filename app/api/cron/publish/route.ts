import { baseUrl } from '@/lib/directs/oauth'
import { route } from '@/lib/http/route'
import { processDue } from '@/lib/reels/reels'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

export const GET = route({ auth: 'cron' }, async ({ req }) => ({ processed: await processDue(baseUrl(req.nextUrl.origin)) }))
