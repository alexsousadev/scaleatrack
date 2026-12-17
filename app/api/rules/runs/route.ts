import { NextRequest, NextResponse } from 'next/server'
import { db, initDb } from '@/lib/db'
import { errorResponse } from '@/lib/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  try {
    const q = req.nextUrl.searchParams
    await initDb()
    const r = await db.execute({ sql: `SELECT id, object_name, action, result, detail, created_at FROM rule_runs WHERE dashboard_id = ? AND rule_id = ? ORDER BY id DESC LIMIT 100`, args: [q.get('dashboardId') || '', q.get('id') || ''] })
    return NextResponse.json({ runs: r.rows })
  } catch (e) {
    return errorResponse(e)
  }
}
