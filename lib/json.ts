export type JsonObject = Record<string, unknown>

export const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Valor de entrada sem forma conhecida -> objeto onde cada campo e unknown (ou vazio). */
export const asObject = (v: unknown): JsonObject => (isObject(v) ? v : {})

export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
