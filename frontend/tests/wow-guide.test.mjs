// Tester för valen i yrkesguiden. Kör: node frontend/tests/wow-guide.test.mjs
import assert from 'node:assert/strict'
import { guideVag, jamforLank, stadaVal } from '../src/wow/guide.js'

let passed = 0
const test = (name, fn) => {
  fn()
  passed++
  console.log('ok  ' + name)
}

test('städar sparade och inskrivna val', () => {
  assert.deepEqual(stadaVal(), { yrke: '', lage: 'billigast', fran: null, till: null })
  assert.deepEqual(stadaVal({ yrke: 'Tailoring', lage: 'vinst', fran: '137', till: '300' }), { yrke: 'Tailoring', lage: 'vinst', fran: 137, till: 300 })
  assert.deepEqual(stadaVal({ yrke: 5, lage: 'x', fran: '', till: 999 }), { yrke: '', lage: 'billigast', fran: null, till: 300 })
  assert.equal(stadaVal({ fran: 200, till: 150 }).till, null) // baklänges: strunta i till
  assert.equal(stadaVal({ fran: 300 }).fran, 299)
  assert.equal(stadaVal({ fran: 0 }).fran, 1)
})

test('bygger vägen till API:t', () => {
  assert.equal(guideVag(stadaVal()), 'craft')
  assert.equal(guideVag(stadaVal({ yrke: 'First Aid', lage: 'vinst', fran: 1, till: 300 })), 'craft?prof=First+Aid&mode=vinst&from=1&to=300')
})

test('länkar till samma rutt på ForeverWowCraft', () => {
  const lank = jamforLank({ realm: 'EU PvP', faction: 'Alliance' }, { profession: 'First Aid', skill: 1, target: 250 })
  assert.equal(lank, 'https://foreverwowcraft.com/?realm=EU+PvP&faction=Alliance&profession=first-aid&skill=1-250')
  assert.equal(jamforLank(null, { profession: 'x' }), null)
})

console.log(`\n${passed} tester ok`)
