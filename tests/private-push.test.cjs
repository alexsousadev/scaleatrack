const assert = require('node:assert/strict'); const fs = require('node:fs'); const test = require('node:test'); const vm = require('node:vm')

async function push(hidden, data) {
  const on = {}; let shown, wait
  const self = { addEventListener: (t, f) => { on[t] = f }, registration: { showNotification: async (title, o) => { shown = { title, body: o.body } } } }
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), { self, caches: { match: async () => (hidden ? {} : undefined) }, URL })
  on.push({ data: { json: () => data }, waitUntil: (p) => { wait = p } })
  await wait
  return shown
}

test('System notifications drop the product name while names are hidden', async () => {
  const sale = { title: 'Venda realizada! R$ 10,00', body: 'Guia Visual', tag: 'hotmart-1-paid' }
  assert.equal((await push(false, sale)).body, 'Guia Visual')
  assert.deepEqual({ ...(await push(true, sale)) }, { title: sale.title, body: '' })
  assert.equal((await push(true, { title: 'Resumo', body: 'Lucro R$ 1', tag: 'summary-x' })).body, 'Lucro R$ 1')
})
