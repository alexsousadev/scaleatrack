const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const ts = require('typescript')

function loadTs(relPath) {
  const full = path.resolve(relPath)
  const dir = path.dirname(full)
  const src = ts.transpileModule(fs.readFileSync(full, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const mod = { exports: {} }
  const customRequire = (id) => (id.startsWith('.') ? loadTs(path.resolve(dir, id.endsWith('.ts') ? id : `${id}.ts`)) : require(id))
  new Function('module', 'exports', 'require', src)(mod, mod.exports, customRequire)
  return mod.exports
}

const L = loadTs('lib/launch/launch.ts')
const M = loadTs('lib/mcp/mcp-launch-config.ts')

test('cleanMcpLaunchPolicy forces allowActivate=false when disabled', () => {
  assert.deepEqual(M.cleanMcpLaunchPolicy(undefined), { enabled: false, allowActivate: false })
  assert.deepEqual(M.cleanMcpLaunchPolicy({ enabled: false, allowActivate: true }), { enabled: false, allowActivate: false })
  assert.deepEqual(M.cleanMcpLaunchPolicy({ enabled: true, allowActivate: false }), { enabled: true, allowActivate: false })
  assert.deepEqual(M.cleanMcpLaunchPolicy({ enabled: true, allowActivate: true }), { enabled: true, allowActivate: true })
})

test('checkMcpLaunchPermission blocks disabled publish and activation separately', () => {
  assert.match(M.checkMcpLaunchPermission({ enabled: false, allowActivate: false }, false), /desativada/i)
  assert.equal(M.checkMcpLaunchPermission({ enabled: true, allowActivate: false }, false), null)
  assert.match(M.checkMcpLaunchPermission({ enabled: true, allowActivate: false }, true), /ativar/i)
  assert.equal(M.checkMcpLaunchPermission({ enabled: true, allowActivate: true }, true), null)
})

test('mergeMcpLaunchConfig builds 1-1-X CBO and ABO configs from Portuguese args', () => {
  let seq = 0
  const makeId = () => `id${++seq}`
  const cfg = M.mergeMcpLaunchConfig(
    L.emptyLaunch(),
    {
      preset: 'br-1-1-x',
      nome: '20-DEZ-OFERTA-1-1-X',
      conta: '12345',
      nivel_orcamento: 'abo',
      orcamento_diario: 45.5,
      pagina_id: '999',
      texto: 'Copy principal',
      anuncios: [
        { nome: 'CT1', tipo: 'image', hash: 'abc123' },
        { name: 'CT2', kind: 'video', video_id: '777', mensagem: 'Copy do vídeo' },
      ],
    },
    {
      currency: 'BRL',
      offer: { id: 'off1', pageUrl: 'https://exemplo.com/lp', pixelId: '555666' },
      defaultUrlTags: 'utm_source=FB',
      makeId,
    },
  )

  assert.equal(cfg.name, '20-DEZ-OFERTA-1-1-X')
  assert.equal(cfg.accountId, '12345')
  assert.equal(cfg.offerId, 'off1')
  assert.equal(cfg.structure, 'single')
  assert.equal(cfg.budgetLevel, 'adset')
  assert.equal(cfg.budgetCents, 4550)
  assert.equal(cfg.link, 'https://exemplo.com/lp')
  assert.equal(cfg.pixelId, '555666')
  assert.equal(cfg.urlTags, 'utm_source=FB')
  assert.equal(cfg.ads.length, 2)
  assert.equal(cfg.ads[0].id, 'id1')
  assert.equal(cfg.ads[0].kind, 'image')
  assert.equal(cfg.ads[1].kind, 'video')
  assert.equal(cfg.ads[1].videoId, '777')
  assert.equal(cfg.ads[1].message, 'Copy do vídeo')
  assert.deepEqual(L.launchProblems(cfg, 1000), [])
  assert.deepEqual(L.launchPlan(cfg).map((p) => p.adsets.map((s) => s.ads.length)), [[2]])
  assert.equal(L.dailyTotal(cfg), 4550)
})

test('mergeMcpLaunchConfig keeps explicit link/pixel over offer fallback', () => {
  const cfg = M.mergeMcpLaunchConfig(
    L.emptyLaunch(),
    { link: 'https://proprio.com/vendas', pixel_id: '999888', estrutura: '1-1-X', nivel_orcamento: 'cbo' },
    { offer: { id: 'off1', pageUrl: 'https://oferta.com', pixelId: '111222' } },
  )
  assert.equal(cfg.link, 'https://proprio.com/vendas')
  assert.equal(cfg.pixelId, '999888')
  assert.equal(cfg.structure, 'single')
  assert.equal(cfg.budgetLevel, 'campaign')
})
