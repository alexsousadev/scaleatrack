/** Celula de CSV segura: aspas escapadas e prefixo de formula (=, +, -, @, tab, CR) neutralizado com apostrofo. */
export function csvCell(v: unknown) {
  let s = String(v ?? '')
  // Numero/valor formatado pelo proprio painel (ex.: -12,50) continua numero.
  if (/^[\t\r\n]*[=+\-@]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

export const toCsv = (rows: unknown[][]) => rows.map((line) => line.map(csvCell).join(';')).join('\n')
