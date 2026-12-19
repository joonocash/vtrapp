// Tester för Aktier-fliken: räknereglerna, Discord-texten och hela API:t mot en
// låtsas-Yahoo. Kör: node frontend/tests/aktier.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import * as A from '../../backend/src/aktier/analys.js'
import { byggDiscord, kortNamn, rorelse } from '../../backend/src/aktier/discord.js'
import { lasAiSvar } from '../../backend/src/aktier/ai.js'
import { chart, startaYahoo, BOLAG } from './aktier-yahoo.mjs'

let passed = 0
const test = async (name, fn) => {
  await fn()
  passed++
  console.log('ok  ' + name)
}
const tid = (iso) => Date.parse(iso)

// ---------- räkneregler ----------

await test('läser tickers ur fri text', () => {
  assert.deepEqual(A.lasSymboler('qs, NVAX $asts;asti  qs'), ['QS', 'NVAX', 'ASTS', 'ASTI'])
  assert.deepEqual(A.lasSymboler('../../etc <script>'), [])
  assert.deepEqual(A.lasSymboler('BRK-B volv-b.st'), ['BRK-B', 'VOLV-B.ST'])
})

await test('dagsförändringen räknas mot gårdagens stängning', () => {
  const nu = tid('2026-12-18T20:00:00Z')
  const c = A.lasChart(chart('UPPAT', nu / 1000))
  const n = A.nyckeltal(c, nu)
  assert.ok(Math.abs(n.idag - 2.1) < 0.2, `fick ${n.idag}`)
  assert.equal(c.kursDag, '2026-12-18')
  assert.ok(n.snitt50 && n.snitt200 && n.m6)
})

await test('på en måndag före öppning är fredagens kurs den senaste', () => {
  const nu = tid('2026-12-21T09:00:00Z')
  const c = A.lasChart(chart('SPY', nu / 1000))
  assert.equal(c.kursDag, '2026-12-18')
  assert.deepEqual(A.marknadslage(c, nu), { handelsdag: false, oppen: false })
})

await test('öppet och stängt', () => {
  const oppet = tid('2026-12-18T18:00:00Z')
  assert.deepEqual(A.marknadslage(A.lasChart(chart('SPY', oppet / 1000)), oppet), { handelsdag: true, oppen: true })
  const kvall = tid('2026-12-18T21:10:00Z') // 22:10 i Sverige
  assert.deepEqual(A.marknadslage(A.lasChart(chart('SPY', kvall / 1000)), kvall), { handelsdag: true, oppen: false })
})

await test('volymen räknas upp mitt på dagen', () => {
  const nu = tid('2026-12-18T17:45:00Z') // halva dagen har gått
  const c = A.lasChart(chart('LUGN', nu / 1000))
  assert.equal(A.andelAvDagen(c, nu), 0.5)
})

await test('stadig uppgång får hög poäng, rusning och skräp sållas bort', () => {
  const nu = tid('2026-12-18T21:10:00Z')
  const rad = (s) => {
    const tal = A.nyckeltal(A.lasChart(chart(s, nu / 1000)), nu)
    return { symbol: s, tal, bedomning: A.bedom(tal) }
  }
  const rader = ['UPPAT', 'LUGN', 'RAKET', 'NERAT', 'SMA'].map(rad)
  const b = Object.fromEntries(rader.map((r) => [r.symbol, r.bedomning]))
  assert.ok(b.UPPAT.poang >= 80, `UPPAT fick ${b.UPPAT.poang}`)
  assert.ok(b.RAKET.het)
  assert.ok(b.NERAT.poang < 30, `NERAT fick ${b.NERAT.poang}`)
  assert.equal(b.SMA.uteslut, 'kostar under 2 dollar')
  assert.ok(rader.every((r) => r.bedomning.emot.length > 0), 'alla ska ha ett skäl emot')
  const val = A.valjKandidater(rader).map((r) => r.symbol)
  assert.deepEqual(val.filter((s) => ['RAKET', 'NERAT', 'SMA'].includes(s)), [])
  assert.equal(val[0], 'UPPAT')
})

await test('resultat i dollar och kronor', () => {
  const r = A.resultat({ kurs: 100, usdsek: 10 }, 110, 9)
  assert.ok(Math.abs(r.procent - 10) < 1e-9)
  assert.ok(Math.abs(r.procentSek + 1) < 1e-9) // dollarn föll mer än aktien steg
  assert.equal(A.resultat({ kurs: 100, usdsek: null }, 110, 9).procentSek, null)
})

await test('bara Avanza-länkar sparas, utan spårning', () => {
  assert.equal(A.rensaAvanzaLank('https://www.avanza.se/aktier/om-aktien.html/5269/volvo-b?ATVID=x'), 'https://www.avanza.se/aktier/om-aktien.html/5269/volvo-b')
  for (const l of ['javascript:alert(1)', 'https://avanza.se.ond.se/x', 'http://www.avanza.se/x', 'https://ond.se/?avanza.se', '']) assert.equal(A.rensaAvanzaLank(l), null, l)
})

await test('Avanza-länken: sparad först, sen känt nummer, sen sökning', () => {
  assert.equal(A.avanzaFalt('ASTS').avanza, 'https://www.avanza.se/aktier/om-aktien.html/1211629')
  assert.equal(A.avanzaFalt('ASTS', { ASTS: 'https://www.avanza.se/x' }).avanza, 'https://www.avanza.se/x')
  assert.deepEqual(A.avanzaFalt('TENB', {}, 'Tenable Holdings, Inc.'), { avanza: 'https://www.avanza.se/sok.html', harLank: false, sokord: 'Tenable' })
  assert.equal(A.avanzaFalt('QS', {}, 'QuantumScape Corporation').sokord, 'QuantumScape')
  assert.equal(A.avanzaFalt('COST', {}, 'Costco Wholesale Corporation').sokord, 'Costco Wholesale')
  assert.equal(A.avanzaFalt('XYZ').sokord, 'XYZ')
})

await test('facit jämför förslagen med index', () => {
  const logg = [{ datum: '2026-01-01', spy: 100, forslag: [{ symbol: 'A', kurs: 10 }, { symbol: 'B', kurs: 10 }], efter5: { spy: 101, kurser: { A: 11, B: 9.5 } } }, { datum: '2026-01-02', spy: 100, forslag: [{ symbol: 'A', kurs: 10 }] }]
  const f = A.facit(logg, 'efter5')
  assert.equal(f.antal, 2)
  assert.ok(Math.abs(f.aktie - 2.5) < 1e-9 && Math.abs(f.index - 1) < 1e-9)
  assert.equal(f.slogIndex, 50)
  assert.deepEqual(A.facit(logg, 'efter20'), { antal: 0 })
})

// ---------- Discord och AI ----------

await test('Discord-texten delas upp och klipps aldrig mitt i en aktie', () => {
  const tal = { kurs: 1234.5, idag: 3.2, hog: 1300, lag: 1200, relVolym: 3.4 }
  const innehav = Array.from({ length: 30 }, (_, i) => ({ symbol: `AKT${i}`, valuta: 'USD', avanza: `https://www.avanza.se/aktier/om-aktien.html/${i}`, tal, procent: i % 2 ? -4 : 12.4, procentSek: 10 }))
  const delar = byggDiscord({ dag: '2026-12-18', innehav, foljer: [], kandidater: [] })
  assert.ok(delar.length > 1 && delar.every((d) => d.length <= 1900))
  const allt = delar.join('\n')
  for (const r of innehav) assert.ok(allt.includes(`[${r.symbol}](<${r.avanza}>)`))
  assert.ok(allt.includes('$1 234,50') && allt.includes('+12,4 %') && allt.includes('−4,0 %') && allt.includes('🔥'))
  assert.ok(byggDiscord({ dag: '2026-12-18', innehav: [], foljer: [], kandidater: [] })[0].includes('Inga köp'))
})

await test('samma symboler som i gamla börsöversikten', () => {
  assert.deepEqual([4, 3, 2.9, 0, -2.9, -3, null].map(rorelse), ['🚀', '🚀', '🟢', '🟢', '🔴', '💥', '⚪'])
  const rad = (relVolym) => byggDiscord({ dag: '2026-12-18', innehav: [], kandidater: [], foljer: [{ symbol: 'ASTS', namn: 'AST SpaceMobile, Inc.', valuta: 'USD', avanza: 'https://www.avanza.se/x', tal: { kurs: 80, idag: 1, hog: 82, lag: 78, relVolym } }] })[0]
  assert.ok(rad(3).includes('🔥3,0×') && rad(0.3).includes('😴0,3×') && rad(1).includes('volym 1,0×'))
  assert.ok(rad(1).includes('🟢 **[ASTS](<https://www.avanza.se/x>)** AST SpaceMobile · $80,00 (+1,0 %)'))
  assert.ok(rad(1).includes('H 82,00 / L 78,00') && rad(1).includes('[graf](<https://finance.yahoo.com/quote/ASTS>)'))
})

await test('bolagsnamn kortas och kan inte förstöra länkarna', () => {
  assert.equal(kortNamn('QuantumScape Corporation', 'QS'), ' QuantumScape')
  assert.equal(kortNamn('QS', 'QS'), '')
  assert.equal(kortNamn('Ond](<https://x>) **AB**', 'X'), ' Ondhttps://x AB')
  assert.ok(kortNamn('A'.repeat(80), 'X').length <= 29)
})

await test('AI-svar som inte ser ut som de ska ignoreras', () => {
  const ut = lasAiSvar(JSON.stringify({ A: { varfor: 'Bra', emot: 'Dyr', varning: 'ja' }, B: 'trams', C: { varfor: 'x', emot: 'y', varning: true } }), ['A', 'B'])
  assert.deepEqual(ut, { A: { varfor: 'Bra', emot: 'Dyr', varning: false } })
})

// ---------- hela API:t ----------

const yahoo = await startaYahoo()
const mapp = fs.mkdtempSync(path.join(os.tmpdir(), 'aktier-'))
process.env.AKTIER_YAHOO_URL = `http://127.0.0.1:${yahoo.address().port}`
process.env.AKTIER_DATA_DIR = mapp
delete process.env.GROQ_API_KEY
const express = createRequire(new URL('../../backend/package.json', import.meta.url))('express')
const { default: router, dagligtFacit } = await import('../../backend/src/routes/aktier.js')
const { lager } = await import('../../backend/src/aktier/lager.js')
const app = express().use(express.json()).use('/api/aktier', router).use((e, q, s, n) => s.status(500).json({ error: e.message }))
const server = await new Promise((k) => { const s = app.listen(0, '127.0.0.1', () => k(s)) })
const api = async (metod, vag, body) => {
  const r = await fetch(`http://127.0.0.1:${server.address().port}/api/aktier/${vag}`, { method: metod, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  return [r.status, await r.json()]
}
const paDisk = () => JSON.parse(fs.readFileSync(path.join(mapp, 'aktier.json'), 'utf8'))
const kursen = (s) => chart(s).chart.result[0].meta.regularMarketPrice

// Bara delen "Mina aktier" ur Discord-texten
const mina = (d) => d.meddelanden.join('\n').split('**💼 Mina aktier**')[1].split('\n**👀')[0].split('\n**🧗')[0]

let id
await test('ett köp sparar kursen just nu', async () => {
  const [kod, j] = await api('POST', 'kop', { symbol: 'qsx' })
  assert.equal(kod, 201)
  assert.equal(j.kop.kurs, kursen('QSX'))
  assert.equal(j.kop.antal, null)
  assert.ok(j.kop.usdsek > 5 && j.kop.spy > 100)
  id = j.kop.id
  assert.equal(paDisk().innehav[0].symbol, 'QSX')
})

await test('okända aktier och trasiga antal ger tydliga fel', async () => {
  assert.equal((await api('POST', 'kop', { symbol: 'FINNSEJ' }))[0], 404)
  assert.equal((await api('POST', 'kop', {}))[0], 400)
  assert.equal((await api('POST', 'kop', { symbol: 'QSX', antal: '-3' }))[0], 400)
  assert.equal(lager.innehav.length, 1)
})

await test('priset går att rätta, även med komma', async () => {
  const [, j] = await api('PATCH', `innehav/${id}`, { kurs: '8,50', antal: '20' })
  assert.deepEqual([j.kop.kurs, j.kop.antal], [8.5, 20])
  assert.equal((await api('PATCH', `innehav/${id}`, { kurs: 'abc' }))[0], 400)
  const [, o] = await api('GET', 'oversikt')
  assert.ok(Math.abs(o.innehav[0].procent - (kursen('QSX') / 8.5 - 1) * 100) < 1e-6)
})

await test('följa flera på en gång, och en ägd aktie visas bara en gång', async () => {
  const [, j] = await api('POST', 'folj', { symboler: 'QSX, LUGN, HITTEPÅ, NERAT' })
  assert.deepEqual(j.tillagda, ['QSX', 'LUGN', 'NERAT'])
  const [, o] = await api('GET', 'oversikt')
  assert.deepEqual(o.foljer.map((x) => x.symbol), ['LUGN', 'NERAT'])
  await api('DELETE', 'folj/NERAT')
  assert.deepEqual(lager.foljer, ['QSX', 'LUGN'])
})

await test('Avanza-länken följer med när den sparats', async () => {
  let [, o] = await api('GET', 'oversikt')
  assert.deepEqual([o.innehav[0].avanza, o.innehav[0].harLank, o.innehav[0].sokord], ['https://www.avanza.se/sok.html', false, 'Batteri Test'])
  assert.equal((await api('PUT', 'avanza/QSX', { lank: 'https://ond.se' }))[0], 400)
  await api('PUT', 'avanza/QSX', { lank: 'https://www.avanza.se/aktier/om-aktien.html/123/batteri?x=1' })
  ;[, o] = await api('GET', 'oversikt')
  assert.equal(o.innehav[0].avanza, 'https://www.avanza.se/aktier/om-aktien.html/123/batteri')
  assert.equal(o.innehav[0].harLank, true)
})

await test('skannern visar rörelser och förslag', async () => {
  const [kod, f] = await api('GET', 'forslag')
  assert.equal(kod, 200)
  assert.ok(f.helaUsa)
  assert.equal(f.kandidater[0].symbol, 'UPPAT')
  assert.ok(f.kandidater.every((k) => k.varfor && k.emot && !['RAKET', 'NERAT'].includes(k.symbol)))
  assert.equal(f.rorelser.upp[0].symbol, 'RAKET')
  assert.ok(!f.rorelser.upp.some((r) => r.symbol === 'SMA'), 'småbolag under 300 miljoner ska bort')
  assert.equal(f.rorelser.ner[0].symbol, 'NERAT')
  assert.deepEqual(f.kandidater[0].nyheter.map((n) => n.lank), ['https://example.com/1'])
})

await test('n8n får mina aktier, och en såld försvinner', async () => {
  let [, d] = await api('GET', 'discord')
  assert.match(mina(d), /\[QSX\].*sen köp/)
  assert.equal(typeof d.skicka, 'boolean')
  // Dubbelklick ska inte sälja två gånger
  const svar = await Promise.all([api('POST', `salj/${id}`), api('POST', `salj/${id}`)])
  assert.deepEqual(svar.map((x) => x[0]).sort(), [200, 404])
  await api('DELETE', 'folj/QSX')
  ;[, d] = await api('GET', 'discord')
  assert.ok(!mina(d).includes('QSX') && mina(d).includes('Inga köp'))
  const [, f] = await api('GET', 'facit')
  assert.equal(f.salda.length, 1)
  assert.equal(f.salda[0].saljkurs, kursen('QSX'))
  assert.equal(paDisk().innehav.length, 0)
})

await test('en försäljning går att ångra', async () => {
  const [, j] = await api('POST', `salda/${id}/angra`)
  assert.equal(j.kop.kurs, 8.5)
  assert.equal(j.kop.saljkurs, undefined)
  assert.equal(lager.salda.length, 0)
  await api('DELETE', `innehav/${id}`)
  assert.equal(lager.innehav.length, 0)
})

await test('dagens förslag loggas en gång, efter stängning', async () => {
  const s = chart('SPY').chart.result[0].meta.currentTradingPeriod.regular
  const dag = A.borsdag(s.start)
  assert.equal(await dagligtFacit((s.start + 3600) * 1000), false) // börsen är öppen
  if (Date.now() / 1000 > s.end) {
    // Ett förslag från åtta handelsdagar sedan ska få sitt 5-dagarsfacit, men inte 20
    const dagar = A.lasChart(chart('UPPAT')).dagar
    lager.logg.push({ datum: dagar.at(-9).d, spy: 100, forslag: [{ symbol: 'UPPAT', kurs: 50, poang: 90 }] })
    assert.equal(await dagligtFacit((s.end + 600) * 1000), true)
    assert.equal(await dagligtFacit((s.end + 1200) * 1000), false)
    assert.equal(lager.logg.length, 2)
    assert.equal(lager.logg[0].efter5.kurser.UPPAT, dagar.at(-4).c)
    assert.equal(lager.logg[0].efter20, undefined)
    assert.equal(lager.logg[1].datum, dag)
    assert.equal(lager.logg[1].forslag[0].symbol, 'UPPAT')
  }
})

await test('om Yahoo är nere finns köpen kvar', async () => {
  await api('POST', 'kop', { symbol: 'LUGN' })
  yahoo.nere = true
  const [kod, j] = await api('POST', 'kop', { symbol: 'SMA' })
  assert.deepEqual([kod, /Yahoo/.test(j.error)], [502, true])
  const [k2, o] = await api('GET', 'oversikt')
  assert.deepEqual([k2, o.innehav.length], [200, 1])
  yahoo.nere = false
})

server.close()
yahoo.close()
server.closeAllConnections()
yahoo.closeAllConnections()
fs.rmSync(mapp, { recursive: true, force: true })
assert.ok(BOLAG.SPY)
console.log(`\n${passed} tester ok`)
