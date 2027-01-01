import { APP_NAME } from '@/lib/brand'

/**
 * Marca grafica do painel. Enquanto NEXT_PUBLIC_APP_NAME nao for definido,
 * aparece so o simbolo — nenhum nome inventado no lugar do seu.
 */
export default function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.svg" alt="" width={32} height={32} className="h-8 w-8 shrink-0" />
      {APP_NAME && <span className="font-semibold truncate">{APP_NAME}</span>}
    </div>
  )
}
