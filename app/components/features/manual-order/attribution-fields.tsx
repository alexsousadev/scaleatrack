import { Field } from '../../ui/ui'
import { statusTag, type ManualOrderCtx } from './use-manual-order'

export default function AttributionFields({ m }: { m: ManualOrderCtx }) {
  const { sendToMeta, setSendToMeta, accounts, campaignSearch, setCampaignSearch, campaignId, setCampaignId, adsets, adsetId, setAdsetId, adId, setAdId, setManualOverride, loadingCampaigns, loadingAdsets, targets, filteredCampaigns, flatAds, selectedCampaign, selectedAdset, selectedAd } = m
  return (
    <>
      <div className="space-y-3 rounded-lg border border-line bg-ink/40 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium">Campanha e anúncio (Meta)</span>
          {loadingCampaigns && <span className="text-xs text-muted">Carregando campanhas...</span>}
        </div>
      
        <input
          type="search"
          value={campaignSearch}
          onChange={(e) => setCampaignSearch(e.target.value)}
          placeholder="Buscar campanha, oferta ou conta"
          aria-label="Buscar campanha"
          className="field w-full text-xs"
        />
      
        <Field label="Campanha">
          <select
            value={campaignId}
            onChange={(e) => {
              setManualOverride(true)
              setCampaignId(e.target.value)
              setAdsetId('')
              setAdId('')
            }}
            className="field w-full"
          >
            <option value="">Automático pelas UTMs / Sem campanha</option>
            {filteredCampaigns.map((c) => {
              const detail = [c.offer || accounts[c.accountId], statusTag(c.status)].filter(Boolean).join(' · ')
              return (
                <option key={c.id} value={c.id}>
                  {c.name}{detail ? ` (${detail})` : ''}
                </option>
              )
            })}
          </select>
        </Field>
      
        {campaignId && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Conjunto (opcional)">
              <select
                value={adsetId}
                disabled={loadingAdsets}
                onChange={(e) => {
                  const nextSet = e.target.value
                  setManualOverride(true)
                  setAdsetId(nextSet)
                  if (nextSet && adId) {
                    const belongs = adsets.find((s) => s.id === nextSet)?.ads.some((a) => a.id === adId)
                    if (!belongs) setAdId('')
                  }
                }}
                className="field w-full"
              >
                <option value="">{loadingAdsets ? 'Carregando conjuntos...' : 'Sem conjunto específico'}</option>
                {adsets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({statusTag(s.status)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Anúncio (opcional)">
              <select
                value={adId}
                disabled={loadingAdsets}
                onChange={(e) => {
                  const nextAd = e.target.value
                  setManualOverride(true)
                  setAdId(nextAd)
                  if (nextAd) {
                    const parent = adsets.find((s) => s.ads.some((a) => a.id === nextAd))
                    if (parent) setAdsetId(parent.id)
                  }
                }}
                className="field w-full"
              >
                <option value="">{loadingAdsets ? 'Carregando anúncios...' : 'Sem anúncio específico'}</option>
                {flatAds.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({statusTag(a.status)})
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
      
        {selectedCampaign ? (
          <p className="text-xs text-good">
            Conectada: {[selectedCampaign.name, selectedAdset?.name, selectedAd?.name].filter(Boolean).join(' → ')}
            {selectedCampaign.offer ? ` · Oferta: ${selectedCampaign.offer}` : ''}
            {accounts[selectedCampaign.accountId] ? ` · Conta: ${accounts[selectedCampaign.accountId]}` : ''}
          </p>
        ) : (targets.campaignId || targets.campaignName) && !loadingCampaigns ? (
          <p className="text-xs text-warn">
            Campanha das UTMs ({targets.campaignName || targets.campaignId}) não encontrada nas campanhas sincronizadas — selecione manualmente ou sincronize a conta.
          </p>
        ) : (
          <p className="text-xs text-muted">
            Cole o texto da Cakto ou escolha a campanha acima para que a venda conte no ROAS da campanha e ache o pixel certo.
          </p>
        )}
      </div>
      
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={sendToMeta} onChange={(e) => setSendToMeta(e.target.checked)} />
        Enviar IC + Compra para a Meta (se dentro de 7 dias)
      </label>
    </>
  )
}
