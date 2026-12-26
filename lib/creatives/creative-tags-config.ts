export const PRESET_TAGS = ['UGC', 'Dor', 'Prova Social', 'Estático', 'Hook', 'Depoimento', 'Demonstração']
export const MAX_TAGS = 2

export const cleanTag = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 24)
