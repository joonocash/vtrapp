// Tester för Aktier-fliken: räknereglerna, Discord-texten och hela API:t mot en
// låtsas-Yahoo. Kör: node frontend/tests/aktier.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import * as A from '../../backend/src/aktier/analys.js'
import { byggDiscord, kortNamn, PASSAR, rorelse } from '../../backend/src/aktier/discord.js'
import * as P from '../../backend/src/aktier/panel.js'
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

await test('Discord visar vad tipset passar för och din plan', () => {
  const tal = { kurs: 80, idag: 1, hog: 82, lag: 78, relVolym: 1 }
  const bas = { namn: 'X', valuta: 'USD', avanza: 'https://www.avanza.se/x', tal }
  const t = byggDiscord({
    dag: '2026-12-18',
    innehav: [{ ...bas, symbol: 'A', procent: 1, plan: 'veckor', dagar: 11 }, { ...bas, symbol: 'B', procent: 1, plan: 'veckor', dagar: 70 }, { ...bas, symbol: 'C', procent: 1, plan: 'lang', dagar: 70 }, { ...bas, symbol: 'D', procent: 1, plan: null, dagar: 3 }],
    foljer: [],
    kandidater: [{ ...bas, symbol: 'E', poang: 90, bast: 'lang', varfor: 'För', emot: 'Emot' }, { ...bas, symbol: 'F', poang: 80, varfor: 'För', emot: 'Emot' }],
  }).join('\n')
  assert.ok(t.includes('⏱️ Plan: några veckor, dag 12') && t.includes('⏰ Planen var några veckor, nu är det dag 71') && t.includes('🌳 Plan: ett år eller mer, dag 71'))
  assert.equal(t.match(/Plan(en var|:)/g).length, 3)
  assert.ok(t.includes(`90 poäng · ${PASSAR.lang}\n`) && t.includes('80 poäng\n'))
})

// ---------- panelen ----------

await test('siffror som AI:n hittat på upptäcks', () => {
  const u = 'Försäljningen: upp 18,4 %\nBörsvärde: 1,7 miljarder dollar\nNer 1 234,5 % under 50 dagar'
  assert.deepEqual(P.okandaSiffror('Växer 18,4 %, alltså runt 18 %, värt 1.7 miljarder sen 2024. Två av 3 tror på det. 1 234,5', u), [])
  assert.deepEqual(P.okandaSiffror('Vinsten steg 45 % och kursen kan nå 120', u), [45, 120])
})

const chef = (veckor, lang) => ({ veckor: { omdome: veckor, text: 'v' }, lang: { omdome: lang, text: 'l' } })
const stortBolag = { borsvarde: 4e9, bransch: 'x', beskrivning: 'y', tillvaxt: 0.1, marginal: 0.1 }
await test('Vakten kan sänka omdömet men aldrig höja det', () => {
  const kor = (c, x = {}) => P.vakten(c, { tal: { svang: 2.1 }, bolag: stortBolag, allvar: 1, ...x })
  assert.equal(kor(chef('rimligt', 'rimligt')).bast, 'bada')
  assert.equal(kor(chef('rimligt', 'avsta')).bast, 'veckor')
  assert.equal(kor(chef('tveksamt', 'rimligt')).bast, 'lang')
  assert.equal(kor(chef('avsta', 'tveksamt')).bast, 'inget')
  const t = (x) => { const r = kor(chef('rimligt', 'rimligt'), x); return [r.veckor.omdome, r.lang.omdome, r.sparrar.length] }
  assert.deepEqual(t({ allvar: 3 }), ['avsta', 'avsta', 1])
  assert.deepEqual(t({ uteslut: 'kostar under 2 dollar' }), ['tveksamt', 'tveksamt', 1])
  assert.deepEqual(t({ bolag: { ...stortBolag, borsvarde: 7e6 } }), ['tveksamt', 'tveksamt', 1])
  assert.deepEqual(t({ varning: true }), ['tveksamt', 'rimligt', 1])
  assert.deepEqual(t({ dagarTillRapport: 4 }), ['tveksamt', 'rimligt', 1])
  assert.deepEqual(t({ dagarTillRapport: 30 }), ['rimligt', 'rimligt', 0])
  assert.deepEqual(t({ bolag: null }), ['rimligt', 'tveksamt', 1])
  const redanNej = kor(chef('avsta', 'avsta'), { allvar: 2, varning: true, uteslut: 'handlas för lite' })
  assert.deepEqual([redanNej.veckor.omdome, redanNej.lang.omdome, redanNej.sparrar], ['avsta', 'avsta', []])
  const en = kor(chef('rimligt', 'rimligt'), { dagarTillRapport: 3 })
  assert.deepEqual([en.veckor.sankt.length, en.lang.sankt.length, en.bast], [1, 0, 'lang'])
})

await test('över dagen är alltid nej, med skälet i siffror', () => {
  const { dag } = P.vakten(chef('rimligt', 'rimligt'), { tal: { svang: 2.14 }, bolag: stortBolag, allvar: 1 })
  assert.equal(dag.omdome, 'avsta')
  assert.ok(dag.text.includes('2,1\u00a0%') && dag.text.includes('runt 1\u00a0%'))
})

// ---------- hela API:t ----------

const yahoo = await startaYahoo()
const mapp = fs.mkdtempSync(path.join(os.tmpdir(), 'aktier-'))
process.env.AKTIER_YAHOO_URL = `http://127.0.0.1:${yahoo.address().port}`
process.env.AKTIER_DATA_DIR = mapp
process.env.GROQ_URL = `http://127.0.0.1:${yahoo.address().port}/groq`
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

const vantaPanel = async (symbol) => {
  for (let i = 0; i < 100; i++) {
    const [, p] = await api('GET', `panel/${symbol}`)
    if (p.status !== 'kor') return p
    await new Promise((k) => setTimeout(k, 50))
  }
  throw new Error('panelen blev aldrig klar')
}

await test('utan nyckel säger panelen vad som saknas', async () => {
  const [kod, j] = await api('POST', 'panel/UPPAT')
  assert.deepEqual([kod, j.error.includes('GROQ_API_KEY')], [503, true])
  assert.equal((await api('GET', 'panel/UPPAT'))[1].ai, false)
})

await test('panelen: varje agent får bara sitt eget underlag', async () => {
  process.env.GROQ_API_KEY = 'test'
  yahoo.anrop = []
  assert.equal((await api('POST', 'panel/UPPAT'))[0], 202)
  assert.equal((await api('POST', 'panel/UPPAT'))[0], 202) // dubbelklick startar inte om
  const p = await vantaPanel('UPPAT')
  assert.equal(p.status, 'klar')
  const r = p.resultat
  assert.deepEqual([r.veckor.omdome, r.lang.omdome, r.bast, r.dag.omdome], ['rimligt', 'tveksamt', 'veckor', 'avsta'])
  assert.deepEqual(r.rapporter.map((x) => x.id), ['nyheter', 'bolag', 'kurs', 'skeptiker'])
  assert.deepEqual(r.rapporter.flatMap((x) => x.okanda), [])
  assert.equal(yahoo.anrop.length, 5)
  const u = Object.fromEntries(yahoo.anrop.map((x) => [x.roll, x]))
  assert.ok(u.Nyhetsagenten.underlag.includes('raises full-year') && !u.Nyhetsagenten.underlag.includes('%'))
  assert.ok(u.Bolagsagenten.underlag.includes('upp 18,4 %') && !u.Bolagsagenten.underlag.includes('tre månader'))
  assert.ok(u.Kursagenten.underlag.includes('tre månader') && !u.Kursagenten.underlag.includes('Vinstmarginal'))
  assert.ok(u.Skeptikern.underlag.includes('Vinstmarginal') && u.Skeptikern.underlag.includes('tre månader'))
  assert.ok(u.Chefen.underlag.includes('Skeptikern (allvar 2 av 3)'))
  assert.notEqual(u.Kursagenten.modell, u.Chefen.modell)
  assert.equal(paDisk().panel.UPPAT.bast, 'veckor')
  // Ett färskt svar återanvänds
  await api('POST', 'panel/UPPAT'); await vantaPanel('UPPAT')
  assert.equal(yahoo.anrop.length, 5)
})

await test('panelen klarar kvotstopp, trasiga svar och agenter som inte svarar', async () => {
  yahoo.groq = { kvot: 1, vanta: 1 }
  await api('POST', 'panel/NERAT')
  assert.equal((await vantaPanel('NERAT')).status, 'klar')

  yahoo.groq = { nere: ['Skeptikern'], svar: { Chefen: { lang: { omdome: 'rimligt', text: 'Bra bolag.' } } } }
  await api('POST', 'panel/UPPAT', { igen: true })
  let p = await vantaPanel('UPPAT')
  assert.equal(p.resultat.bast, 'inget', 'utan Skeptikern blir det aldrig ja')
  assert.ok(p.resultat.rapporter[3].fel)

  yahoo.groq = { trasig: ['Chefen'] }
  await api('POST', 'panel/UPPAT', { igen: true })
  p = await vantaPanel('UPPAT')
  assert.deepEqual([p.status, p.fel], ['fel', 'AI:n svarade med trasig text'])
  assert.equal(p.resultat.bast, 'inget', 'förra svaret ligger kvar')

  yahoo.groq = { kvot: 99, vanta: 900 }
  await api('POST', 'panel/UPPAT', { igen: true })
  assert.match((await vantaPanel('UPPAT')).fel, /gratiskvot/)

  // Otydligt omdöme och påhittade siffror
  yahoo.groq = { svar: { Chefen: { veckor: { omdome: 'KÖP!!', text: 'Kan stiga 85 % på en månad.' } } } }
  await api('POST', 'panel/UPPAT', { igen: true })
  p = await vantaPanel('UPPAT')
  assert.equal(p.resultat.veckor.omdome, 'tveksamt')
  assert.deepEqual(p.resultat.okanda, [85])
  yahoo.groq = {}
})

await test('utan bolagssiffror frågas inte Bolagsagenten, och lång sikt blir aldrig ja', async () => {
  yahoo.anrop = []
  yahoo.groq = { svar: { Chefen: { lang: { omdome: 'rimligt', text: 'Ja.' } } } }
  await api('POST', 'panel/QSX')
  const p = await vantaPanel('QSX')
  assert.ok(!yahoo.anrop.some((x) => x.roll === 'Bolagsagenten'))
  assert.equal(p.resultat.lang.omdome, 'tveksamt')
  yahoo.groq = {}
})

await test('kortet, köpet och Discord får med panelens svar', async () => {
  await api('POST', 'panel/UPPAT', { igen: true }); await vantaPanel('UPPAT')
  const [, f] = await api('GET', 'forslag')
  assert.equal(f.kandidater.find((k) => k.symbol === 'UPPAT').panel.bast, 'veckor')
  const [, d] = await api('GET', 'discord')
  const t = d.meddelanden.join('\n')
  assert.match(t, /UPPAT.*passar några veckor/)
  assert.ok(t.includes('-# Emot: Priset är redan 6,8 gånger'))
  // LUGN har rapport om fyra dagar: Vakten sänker, och då får texten inte låta som ett ja
  const rad = t.slice(t.indexOf('[LUGN]', t.indexOf('🧗'))).split('\n')
  assert.ok(rad[0].includes('panelen avstår') && rad[1].includes('50- och 200-dagarssnittet') && rad[2].includes('Rapporten kommer inom en vecka'), rad.slice(0, 3).join('|'))
  const [, k] = await api('POST', 'kop', { symbol: 'UPPAT', plan: 'veckor' })
  assert.equal(k.kop.plan, 'veckor')
  await api('PATCH', `innehav/${k.kop.id}`, { plan: 'trams' })
  assert.equal(lager.innehav[0].plan, null)
  await api('DELETE', `innehav/${k.kop.id}`)
})

await test('facit skiljer på panelens ja och nej', () => {
  const e = { spy: 101, kurser: { A: 12, B: 9 } }
  const logg = [{ datum: '2026-01-01', spy: 100, efter20: e, forslag: [{ symbol: 'A', kurs: 10, panel: { veckor: 'rimligt' } }, { symbol: 'B', kurs: 10, panel: { veckor: 'avsta' } }] }]
  assert.ok(Math.abs(A.facit(logg, 'efter20', (x) => x.panel?.veckor === 'rimligt').aktie - 20) < 1e-9)
  assert.equal(A.facit(logg, 'efter20', (x) => x.panel?.veckor !== 'rimligt').antal, 1)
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
