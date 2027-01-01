import { NextRequest, NextResponse } from 'next/server'
import { resourceMetadata } from '@/lib/mcp/mcp-oauth'

export const dynamic = 'force-dynamic'

export function GET(req: NextRequest) {
  return NextResponse.json(resourceMetadata(req), { headers: { 'Access-Control-Allow-Origin': '*' } })
}
