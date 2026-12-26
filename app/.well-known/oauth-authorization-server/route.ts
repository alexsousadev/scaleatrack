import { NextRequest, NextResponse } from 'next/server'
import { authServerMetadata } from '@/lib/mcp/mcp-oauth'

export const dynamic = 'force-dynamic'

export function GET(req: NextRequest) {
  return NextResponse.json(authServerMetadata(req), { headers: { 'Access-Control-Allow-Origin': '*' } })
}
