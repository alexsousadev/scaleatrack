import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { panelGuard } from '../auth/panel-auth'
import { requireCronSecret } from '../auth/cron-auth'
import { bad, errorResponse } from '../request'

z.config(z.locales.pt())

export { z }

type Schema = z.ZodType | undefined
type Parsed<S extends Schema> = S extends z.ZodType ? z.infer<S> : undefined

export type RouteOptions<B extends Schema, Q extends Schema> = {
  auth: 'panel' | 'cron' | 'none'
  body?: B
  query?: Q
  /** Resposta para erros lancados pelo handler. Padrao: errorResponse. */
  onError?: (e: unknown) => Response
}

export type RouteContext<B extends Schema, Q extends Schema, P> = {
  req: NextRequest
  body: Parsed<B>
  query: Parsed<Q>
  params: P
}

function describe(e: z.ZodError) {
  const i = e.issues[0]
  const path = i.path.join('.')
  return path ? `${path}: ${i.message}` : i.message
}

/**
 * Casca padrao das rotas: autenticacao, leitura segura do corpo/querystring, validacao e try/catch.
 * O handler devolve uma Response ou dados (viram JSON 200); Response lancada ou Error passam por errorResponse.
 */
export function route<B extends Schema = undefined, Q extends Schema = undefined, P = any>(
  opts: RouteOptions<B, Q>,
  handler: (c: RouteContext<B, Q, P>) => Promise<unknown> | unknown,
) {
  return async (req: NextRequest, ctx: { params: Promise<P> }): Promise<Response> => {
    try {
      if (opts.auth === 'panel') {
        const denied = await panelGuard()
        if (denied) return denied
      } else if (opts.auth === 'cron') {
        const denied = requireCronSecret(req)
        if (denied) return denied
      }

      let body: unknown
      if (opts.body) {
        let raw: unknown
        const text = await req.text().catch(() => '')
        if (text.trim()) {
          try { raw = JSON.parse(text) } catch { return bad('JSON inválido no corpo da requisição.') }
        }
        const r = opts.body.safeParse(raw)
        if (!r.success) return bad(`Dados inválidos: ${describe(r.error)}`)
        body = r.data
      }

      let query: unknown
      if (opts.query) {
        const r = opts.query.safeParse(Object.fromEntries(req.nextUrl.searchParams))
        if (!r.success) return bad(`Parâmetros inválidos: ${describe(r.error)}`)
        query = r.data
      }

      const params = (ctx?.params ? await ctx.params : {}) as P
      const out = await handler({ req, body, query, params } as RouteContext<B, Q, P>)
      return out instanceof Response ? out : NextResponse.json(out)
    } catch (e) {
      return (opts.onError || errorResponse)(e)
    }
  }
}
