import { NextRequest, NextResponse } from 'next/server'
import { revokeToken } from '@/lib/mcp/mcp-oauth'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const token = new URLSearchParams(await req.text()).get('token')
  if (token) await revokeToken(token)
  return new NextResponse(null, { status: 200 })
}
