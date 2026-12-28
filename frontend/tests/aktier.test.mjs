// Tester för Aktier-fliken: räknereglerna, Discord-texten och hela API:t mot en
// låtsas-Yahoo. Kör: node frontend/tests/aktier.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import * as A from '../../backend/src/aktier/analys.js'
import { byggDiscord, kortNamn, PASSAR, rorelse } from '../../backend/src/aktier/discord.js'
import * as P from '../../backend/src/aktier/panel.js'
import { glomVila } from '../../backend/src/aktier/ai.js'
import { hittaOverlevnad, rensaHtml, senasteRapport } from '../../backend/src/aktier/sec.js'
import * as V from '../../backend/src/aktier/veckoregler.js'
import { chart, handelsdagar, hoppaRapporter, kvartal, startaYahoo, BOLAG } from './aktier-yahoo.mjs'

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
  assert.ok(n.manad > n.vecka && n.manad < n.m3)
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
  assert.equal(A.avanzaFalt('KO', {}, 'Coca-Cola Company (The)').sokord, 'Coca-Cola')
  assert.equal(A.avanzaFalt('XYZ').sokord, 'XYZ')
})

await test('bara rubriker som handlar om bolaget, inga köptips', () => {
  const kvar = (symbol, namn, ...rubriker) => A.omBolaget(rubriker.map((rubrik) => ({ rubrik })), symbol, namn).map((n) => rubriker.indexOf(n.rubrik))
  // Riktiga rubriker från provkörningen den 19 december
  assert.deepEqual(kvar('KO', 'Coca-Cola Company (The)',
    'Coca-Cola (KO) Could Be 6% Undervalued On Nordic Bottling Realignment',
    "Coca-Cola Stock Has Survived Every Crash Since 1919. Here's How It Held Up in the Last 3.",
    'Their House Is Paid Off and Two Pensions Cover the Bills. A $350,000 Dividend Portfolio Is Their Travel Fund',
    "Warren Buffett's Most Timeless Investing Rule Points Straight to These 3 Stocks",
    '3 Dividend Stocks to Buy in 2027 and Hold Until 2032 (or Later)'), [1])
  assert.deepEqual(kvar('PANW', 'Palo Alto Networks, Inc.',
    'Palo Alto Networks vs. Atlassian: Which Stock Is a Better Buy for 2027?',
    'Okta Stock: CFO Sold $11.8 Million 2 Days Before Cyber Stocks Took Off',
    'Wells Fargo Raises Its Palo Alto Networks Target to $540. Is It Still Too Low?',
    'Mobile Security Software Market Forecast to Grow from $12.70 Billion (2025) to $44.37 Billion by 2034, Profiling Microsoft, Palo Alto Networks, CrowdStrike & 7 Other Key Players',
    'PANW Stock Jumps 7% on Wedbush Top Pick, Clutch Deal'), [2, 4])
  assert.deepEqual(kvar('ASTS', 'AST SpaceMobile, Inc.',
    'Intuitive Machines Is Down 33% in 2026: Dead Money, or Due for a Bounce?',
    'Hold AST SpaceMobile Near $26: Why 670% Trailing Growth Still Faces a $628M Reality Check',
    "SPCX Outruns PL And RKLB But Can't Catch ASTS In This Week's Space Race"), [1, 2])
  assert.deepEqual(kvar('ASTI', 'Ascent Solar Technologies, Inc', 'SolarEdge Technologies (SEDG) Q3 Earnings Surpass Estimates', 'Ascent Solar Technologies Inc. (ASTI) Reports Q3 Loss'), [1])
  assert.deepEqual(kvar('GOOGL', 'Alphabet Inc.', 'Google wins appeal', 'Microsoft earnings'), [0])
  assert.deepEqual(kvar('AMAT', 'Applied Materials, Inc.', 'Applied Digital soars', 'Applied Materials beats', 'AMAT falls'), [1, 2])
  assert.deepEqual(kvar('T', 'AT&T Inc.', 'T cells and cancer', 'AT&T (T) settles', 'NYSE: T rises'), [1, 2])
})

await test('facit jämför förslagen med index', () => {
  const logg = [{ datum: '2026-01-01', spy: 100, forslag: [{ symbol: 'A', kurs: 10 }, { symbol: 'B', kurs: 10 }], efter5: { spy: 101, kurser: { A: 11, B: 9.5 } } }, { datum: '2026-01-02', spy: 100, forslag: [{ symbol: 'A', kurs: 10 }] }]
  const f = A.facit(logg, 'efter5')
  assert.equal(f.antal, 2)
  assert.ok(Math.abs(f.aktie - 2.5) < 1e-9 && Math.abs(f.index - 1) < 1e-9)
  assert.equal(f.slogIndex, 50)
  assert.deepEqual(A.facit(logg, 'efter20'), { antal: 0 })
})

await test('volymen de senaste två veckorna jämförs med månaderna innan', () => {
  // 63 dagar med volym 100, sen tio dagar där sju steg med volym 300 och tre föll med 100
  const dagar = [{ c: 10, v: 100 }, ...Array.from({ length: 63 }, () => ({ c: 10, v: 100 }))]
  for (let i = 0; i < 10; i++) dagar.push({ c: dagar.at(-1).c + (i < 7 ? 1 : -1), v: i < 7 ? 300 : 100 })
  const l = A.volymlage(dagar)
  assert.ok(Math.abs(l.volymNu - 2.4) < 1e-9 && Math.abs(l.volymUpp - 87.5) < 1e-9, JSON.stringify(l))
  assert.deepEqual(A.volymlage(dagar.slice(-30)), { volymNu: null, volymUpp: null })

  const bas = { kurs: 50, idag: 1, relVolym: 1, m3: 12, m6: 20, snitt50: 48, snitt200: 45, fran52: -2, svang: 1, omsattning: 1e9, dagar: 250 }
  const p = (x) => A.bedom({ ...bas, ...x })
  assert.equal(p({ volymNu: 1.6, volymUpp: 70 }).poang - p({}).poang, 5)
  assert.equal(p({ volymNu: 1.6, volymUpp: 30 }).poang - p({}).poang, -5)
  assert.equal(p({ volymNu: 1.1, volymUpp: 90 }).poang, p({}).poang)
  assert.ok(p({ volymNu: 1.6, volymUpp: 70 }).skal.at(-1).includes('volymen har ökat') && p({ volymNu: 1.6, volymUpp: 30 }).emot[0].includes('kursen föll'))
})

await test('mitt på dagen räknas bara hela dagar in i volymen', () => {
  const oppet = tid('2026-12-18T15:00:00Z')
  const c = A.lasChart(chart('SOLX', oppet / 1000))
  const n = A.nyckeltal(c, oppet)
  assert.ok(n.volymNu > 1.7, `fick ${n.volymNu}`)
  assert.deepEqual(A.nyckeltal({ ...c, volym: 9e12 }, oppet).volymNu, n.volymNu)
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
const kor = (c, x = {}) => P.vakten(c, { tal: { kurs: 50, svang: 2.1 }, bolag: stortBolag, allvar: 1, ...x })
await test('Vakten kan sänka omdömet men aldrig höja det', () => {
  assert.equal(kor(chef('rimligt', 'rimligt')).bast, 'bada')
  assert.equal(kor(chef('rimligt', 'avsta')).bast, 'veckor')
  assert.equal(kor(chef('tveksamt', 'rimligt')).bast, 'lang')
  assert.equal(kor(chef('avsta', 'tveksamt')).bast, 'inget')
  const t = (x) => { const r = kor(chef('rimligt', 'rimligt'), x); return [r.veckor.omdome, r.lang.omdome, r.sparrar.length] }
  assert.deepEqual(t({ allvar: 3 }), ['avsta', 'avsta', 1])
  assert.deepEqual(t({ uteslut: 'kostar under 2 dollar' }), ['tveksamt', 'tveksamt', 1])
  assert.deepEqual(t({ bolag: { ...stortBolag, borsvarde: 7e6 } }), ['tveksamt', 'tveksamt', 1])
  assert.deepEqual(t({ varning: 'nyemission' }), ['tveksamt', 'rimligt', 1])
  assert.deepEqual(t({ dagarTillRapport: 4 }), ['tveksamt', 'rimligt', 1])
  assert.deepEqual(t({ dagarTillRapport: 30 }), ['rimligt', 'rimligt', 0])
  assert.deepEqual(t({ bolag: null }), ['rimligt', 'tveksamt', 1])
  const redanNej = kor(chef('avsta', 'avsta'), { allvar: 2, varning: 'utredning', uteslut: 'handlas för lite' })
  assert.deepEqual([redanNej.veckor.omdome, redanNej.lang.omdome, redanNej.sparrar], ['avsta', 'avsta', []])
  const en = kor(chef('rimligt', 'rimligt'), { dagarTillRapport: 3 })
  assert.deepEqual([en.veckor.sankt.length, en.lang.sankt.length, en.bast], [1, 0, 'lang'])
})

await test('under 1 dollar, snart tom kassa eller en varning i rapporten är alltid avstå', () => {
  const forlust = { ...stortBolag, netto: -5e6, rorelsekassa: -6e6, kassaflode: -3e6 }
  const t = (x) => { const r = kor(chef('rimligt', 'tveksamt'), x); return [r.veckor.omdome, r.lang.omdome, r.bast, r.sparrar.length, r.veckor.sankt.length] }
  const nej = ['avsta', 'avsta', 'inget', 1, 1]
  assert.deepEqual(t({ tal: { kurs: 0.72 } }), nej)
  assert.deepEqual(t({ bolag: { ...forlust, kassa: 5e6 } }), nej) // 10 månader
  assert.deepEqual(t({ rapport: { citat: 'raises substantial doubt' } }), nej)
  assert.deepEqual(t({ bolag: { ...forlust, kassa: 9e6 } }), ['rimligt', 'tveksamt', 'veckor', 0, 0]) // 18 månader
  assert.deepEqual(t({ rapport: { citat: null } }), ['rimligt', 'tveksamt', 'veckor', 0, 0])
  assert.deepEqual(t({ rapport: { fel: true } }), ['rimligt', 'tveksamt', 'veckor', 0, 0])
  assert.deepEqual(t({ tal: { kurs: 0.72 }, valuta: 'SEK' }), ['rimligt', 'tveksamt', 'veckor', 0, 0])
  const redan = kor(chef('avsta', 'avsta'), { tal: { kurs: 0.72 } })
  assert.deepEqual([redan.veckor.sankt, redan.sparrar.length], [[], 1], 'skälet finns kvar till Discord')
})

await test('kassan: bara bolag som bränner pengar får en slutdag', () => {
  const b = { kassa: 12e6, netto: -7e6, rorelsekassa: -7.2e6, kassaflode: -3.4e6 }
  assert.equal(P.kassaManader(b), 20) // den värsta av de två siffrorna
  assert.equal(P.kassaManader({ ...b, kassaflode: -14.4e6 }), 10)
  assert.equal(P.kassaManader({ ...b, netto: 5e6 }), null) // en bank, till exempel
  assert.equal(P.kassaManader({ ...b, rorelsekassa: 1e6 }), null) // bygger ut med egna pengar
  assert.equal(P.kassaManader({ ...b, rorelsekassa: undefined }), 12e6 / 3.4e6 * 12)
  assert.deepEqual([P.kassaManader(null), P.kassaManader({ kassa: 5 })], [null, null])
})

await test('volymen: koden säger om den är ett plus eller minus, inte AI:n', () => {
  const u = (volymNu, volymUpp = 24) => P.kursUnderlag({ kurs: 5, relVolym: 1.1, volymNu, volymUpp })
  assert.ok(u(0.7).includes('två veckorna: 30 % lägre än månaderna innan. Det säger inget särskilt') && !u(0.7).includes('24 %'), u(0.7))
  assert.ok(u(1.2, 64).includes('ungefär som månaderna innan. Det säger inget särskilt') && u(1.2).includes('senaste dagen: ungefär som vanligt'))
  assert.ok(u(1.8).includes('1,8 gånger så hög som månaderna innan. Bara 24 % av den kom på dagar då kursen steg, vilket är ett litet minus'))
  assert.ok(u(1.8, 70).includes('70 % av den kom på dagar då kursen steg, vilket är ett litet plus') && u(1.8, 50).includes('så det säger inget särskilt'))
})

await test('kvartalet: driften jämförs med året innan, och vinst från annat än driften syns', () => {
  const k = A.lasKvartal(kvartal([309e6, null, 96e6], [334e6, 400e6, 482e6]))
  assert.deepEqual(k, { datum: '2026-10-31', drift: 96e6, driftForra: 309e6, netto: 482e6 })
  assert.deepEqual([A.lasKvartal({}), A.lasKvartal({ timeseries: { result: [{ meta: {} }] } })], [null, null])
  const u = (kv) => P.bolagsUnderlag({ ...stortBolag, kvartal: kv, kurs: 487, riktkurs: 433.6, analytiker: 51 })
  assert.ok(u(k).includes('Vinsten från själva driften var 96,0 miljoner dollar senaste kvartalet. Den är 69 % lägre än samma kvartal förra året (309,0 miljoner dollar)') && u(k).includes('Hela vinsten samma kvartal var 482,0 miljoner dollar, så det mesta kom från annat'), u(k))
  assert.ok(!u({ ...k, netto: 80e6 }).includes('annat än driften') && !u(null).includes('driften'))
  const d = (drift, driftForra) => u({ ...k, drift, driftForra, netto: 3e6 })
  assert.ok(d(-5e6, 309e6).includes('gick med förlust senaste kvartalet: 5,0 miljoner dollar. Samma kvartal förra året var det en vinst på 309,0 miljoner') && d(-5e6, 309e6).includes('annat än driften'))
  assert.ok(d(-5e6, -2e6).includes('gick med förlust senaste kvartalet: 5,0 miljoner dollar. Förlusten är 150 % större än samma kvartal') && d(5e6, -2e6).includes('var det en förlust på 2,0 miljoner'))
  assert.ok(d(50e6, 9.8e6).includes('5,1 gånger så stor som') && d(50e6, 49.5e6).includes('ungefär lika stor som') && !d(50e6, null).includes('förra året ('))
  const kort = (manad) => P.kursUnderlag({ kurs: 50, manad })
  assert.ok(kort(47).includes('Upp 47,0 % på en månad\nKursen har alltså rusat') && !kort(12).includes('rusat'))
  assert.ok(u(k).includes('11,0 % under dagens kurs (51 analytiker). Snittet släpar efter'))
  const rikt = (x) => P.bolagsUnderlag({ ...stortBolag, kurs: 400, riktkurs: 433.6, analytiker: 25, ...x })
  assert.ok(rikt().includes('8,4 % över dagens kurs (25 analytiker)') && !rikt().includes('släpar'))
  for (const x of [{ analytiker: 1 }, { analytiker: undefined }, { riktkurs: 400 * 27.9 }, { riktkurs: undefined }]) assert.ok(!rikt(x).includes('riktkurs'), JSON.stringify(x))
})

await test('Nyhetsagenten kan bara varna för riktiga skäl som syns i en rubrik', () => {
  const v = (x, ...rubriker) => P.lasVarning(x, rubriker.map((rubrik) => ({ rubrik })))
  assert.equal(v('nyemission', 'Nvidia selloff', 'Ascent announces $25 million private placement'), 'nyemission')
  assert.equal(v('Utredning', 'DOJ opens probe into Palo Alto Networks'), 'utredning')
  assert.equal(v('sänkt prognos', 'X cuts full-year guidance'), 'sänkt prognos')
  assert.equal(v('vd slutar', 'CEO to step down'), 'vd slutar')
  for (const x of ['nyemission', 'utredning', 'konkursrisk', true, 'Nvidia faller', null, undefined]) assert.equal(v(x, 'Nvidia Selloff Puts Palo Alto Networks Stock In Focus'), null, String(x))
  assert.equal(kor(chef('rimligt', 'rimligt'), { varning: 'nyemission' }).sparrar[0], 'Nyheterna varnar för nyemission')
})

await test('Skeptikern får bara säga låt bli när något pekar på riktig fara', () => {
  const bolag = { ...stortBolag, netto: -628e6, rorelsekassa: -3e8, kassaflode: -1.87e9, kassa: 2.8e9 } // 18 månader
  const f = (x) => P.riktigFara({ tal: { kurs: 26 }, bolag, rapport: { citat: null }, nyheter: [], ...x })
  assert.equal(f(), false)
  for (const x of [{ tal: { kurs: 0.7 } }, { bolag: { ...bolag, kassa: 1e9 } }, { rapport: { citat: 'x' } }, { rapport: { fel: 'x' } }, { bolag: null }, { nyheter: [{ rubrik: 'DOJ probes X over fraud' }] }]) assert.equal(f(x), true, JSON.stringify(x))
})

await test('tveksamt och avstå är olika svar', () => {
  const s = (v, l) => P.slutsats(kor(chef(v, l)))
  assert.deepEqual([s('tveksamt', 'tveksamt'), s('avsta', 'tveksamt'), s('avsta', 'avsta'), s('rimligt', 'avsta')], ['tveksam', 'tveksam', 'inget', 'veckor'])
})

await test('bolagets siffror blir begripliga', () => {
  const u = P.bolagsUnderlag({ valuta: 'USD', bransch: 'Sol', borsvarde: 7e6, omsattning: 337e3, tillvaxt: 5.143, netto: -7.9e6, marginal: -23.4, rorelsekassa: -7.1e6, kassaflode: -3.4e6, kassa: 12.991e6, skuld: 965073 })
  for (const t of ['337 000 dollar, alltså nästan ingenting', 'säger lite', 'Förlust senaste året: 7,9 miljoner', '23 gånger så stor', 'räcker ungefär 22 månader', 'större än hela börsvärdet', '965 000 dollar']) assert.ok(u.includes(t), `${t}\n${u}`)
  assert.ok(!u.includes('Vinstmarginal') && !u.includes('kassaflöde'))
  assert.ok(P.bolagsUnderlag({ valuta: 'EUR', bransch: 'x', borsvarde: 4e11, omsattning: 3e10, netto: 8e9, marginal: 0.27, kassa: 1e10 }).includes('Vinst senaste året: 8,0 miljarder EUR'))
})

await test('varningen i SEC-rapporten: standardtext räknas inte, bara när bolaget menar det', () => {
  // Formuleringar av den sort som finns i riktiga rapporter
  const ja = [
    'These conditions raise substantial doubt about the Company’s ability to continue as a going concern within one year.',
    'This raises substantial doubt as to our ability to continue as a going concern, and if we do not raise capital we may stop.',
    'As a result, substantial doubt about the Company’s ability to continue as a going concern exists.',
    'Our auditors have expressed an opinion that substantial doubt exists as to whether we can continue as a going concern.',
    'We have not generated profits, which raises substantial doubt about our ability to continue as a going concern.',
    'There is substantial doubt about our ability to continue as a going concern. There can be no assurance that our plans will alleviate the substantial doubt.',
  ]
  const nej = [
    'Management evaluates whether there are conditions that raise substantial doubt about our ability to continue as a going concern.',
    'If we fail to raise capital, there would be substantial doubt about our ability to continue as a going concern.',
    'A lack of funding could raise substantial doubt about our ability to continue as a going concern.',
    'We did not identify any conditions that raise substantial doubt about our ability to continue as a going concern.',
    'Management concluded there is no substantial doubt about the Company’s ability to continue as a going concern.',
    'The footnotes should state that there is substantial doubt about the entity’s ability to continue as a going concern.',
    'These conditions raise substantial doubt about our ability to continue as a going concern. Management concluded that its plans alleviate the substantial doubt.',
    'These factors raise substantial doubt about our ability to continue as a going concern. The substantial doubt has been alleviated.',
    'We sell software.',
  ]
  for (const t of ja) assert.ok(hittaOverlevnad(t), t)
  for (const t of nej) assert.equal(hittaOverlevnad(t), null, t)
  // En punkt ur en lista duger om inget annat finns, men då utan prick och semikolon
  const punkt = '•The substantial doubt about our ability to continue as a going concern;'
  assert.equal(hittaOverlevnad(punkt), 'The substantial doubt about our ability to continue as a going concern')
  assert.equal(hittaOverlevnad(`${punkt}\n${ja[0]}`), ja[0])
  assert.equal(hittaOverlevnad(rensaHtml('<p>Losses raise <b>substantial</b>&nbsp;doubt about our ability to continue as a <i>going&#160;concern</i>.</p>')), 'Losses raise substantial doubt about our ability to continue as a going concern.')
  assert.equal(senasteRapport({ cik: '1', filings: { recent: { form: ['4', '8-K'], primaryDocument: ['a', 'b'] } } }), null)
  assert.equal(senasteRapport({}), null)
})

await test('över dagen är alltid nej, med skälet i siffror', () => {
  const { dag } = P.vakten(chef('rimligt', 'rimligt'), { tal: { kurs: 50, svang: 2.14 }, bolag: stortBolag, allvar: 1 })
  assert.equal(dag.omdome, 'avsta')
  assert.ok(dag.text.includes('2,1\u00a0%') && dag.text.includes('runt 1\u00a0%'))
})

// ---------- veckans aktier ----------

await test('veckan: valet gäller den här veckan till onsdag, sen nästa', () => {
  const v = (iso) => V.nyVecka(tid(iso))
  assert.deepEqual(v('2026-12-27T15:00:00Z'), { id: '2026-12-28', kopDag: '2026-12-28' }) // söndag
  assert.deepEqual(v('2026-12-28T13:00:00Z'), { id: '2026-12-28', kopDag: '2026-12-28' }) // måndag 8:00 i New York
  assert.deepEqual(v('2026-12-28T15:00:00Z'), { id: '2026-12-28', kopDag: '2026-12-29' }) // börsen har öppnat
  assert.deepEqual(v('2026-12-30T13:00:00Z'), { id: '2026-12-28', kopDag: '2026-12-30' }) // onsdag morgon
  assert.deepEqual(v('2026-12-30T15:00:00Z'), { id: '2027-01-04', kopDag: '2027-01-04' }) // onsdag efter öppning
  assert.deepEqual(v('2027-01-01T23:00:00Z'), { id: '2027-01-04', kopDag: '2027-01-04' }) // fredag kväll
  assert.equal(V.veckonummer('2026-12-28'), 53)
  assert.equal(V.veckonummer('2027-01-04'), 1)
  assert.equal(V.veckonummer('2026-06-15'), 25)
  assert.equal(V.oppnarISverige('2026-12-28'), '15:30')
  assert.equal(V.oppnarISverige('2027-03-15'), '14:30') // USA har bytt till sommartid, Sverige inte än
  assert.equal(V.dagText('2027-01-04'), 'måndag 4 jan')
})

await test('veckan: rapporterna från Nasdaq, och vilka som räknas', () => {
  const r = V.lasRapporter({ data: { rows: [
    { symbol: 'aapl', marketCap: '$3,912,000,000,000', time: 'time-after-hours' },
    { symbol: 'BRK/B', marketCap: 'N/A', time: 'time-pre-market' },
    { symbol: '<script>', marketCap: '$1' },
  ] } }, '2026-12-29')
  assert.deepEqual(r, [
    { symbol: 'AAPL', datum: '2026-12-29', tid: 'efter', borsvarde: 3.912e12 },
    { symbol: 'BRK-B', datum: '2026-12-29', tid: 'fore', borsvarde: null },
  ])
  assert.deepEqual(V.lasRapporter({ data: { rows: null } }, '2026-12-29'), [])
  const med = (datum, tid) => V.rapportIVeckan({ datum, tid }, '2026-12-28', '2026-12-28')
  assert.equal(med('2026-12-28', 'fore'), false) // syns redan i köpkursen
  assert.equal(med('2026-12-28', 'efter'), true)
  assert.equal(med('2027-01-01', null), true)
  assert.equal(med('2027-01-04', 'fore'), false)
  assert.equal(med('2026-12-25', 'efter'), false)
  // Yahoo ska vara överens inom tre dagar, eller inte veta något
  assert.equal(V.rapportStammer('2026-12-29', null), true)
  assert.equal(V.rapportStammer('2026-12-29', tid('2027-01-01T13:00:00Z')), true)
  assert.equal(V.rapportStammer('2026-12-29', tid('2027-02-23T13:00:00Z')), false)
  assert.equal(V.rapportStammer('2026-12-29', tid('2026-12-25T13:00:00Z')), false)
})

// Ett påhittat chart: stängningskurser och volymer, sista dagen fredag 18 december
const egen = (stang, volym) => {
  const tider = handelsdagar(tid('2026-12-18T21:10:00Z') / 1000, stang.length)
  const sista = tider.at(-1)
  return A.lasChart({ chart: { result: [{
    meta: { symbol: 'X', currency: 'USD', shortName: 'X', instrumentType: 'EQUITY', exchangeTimezoneName: 'America/New_York', regularMarketPrice: stang.at(-1), regularMarketTime: sista + 6.5 * 3600, regularMarketVolume: volym.at(-1), currentTradingPeriod: { regular: { start: sista, end: sista + 6.5 * 3600 } } },
    timestamp: tider, indicators: { quote: [{ close: stang, open: stang, high: stang, low: stang, volume: volym }] },
  }] } })
}

await test('veckan: signalerna volym, studs och rapport', () => {
  const nu = tid('2026-12-20T15:00:00Z')
  const lugnt = Array.from({ length: 260 }, (_, i) => 50 + i * 0.04)
  const vanlig = lugnt.map(() => 1e6)
  // Tre gånger så mycket volym senaste veckan, men kursen står still
  const v = V.veckoSignaler(egen(lugnt, vanlig.map((x, i) => (i >= 255 ? 3e6 : x))), nu, null)
  assert.ok(v.signaler.includes('volym'), JSON.stringify(v))
  assert.ok(Math.abs(v.chock - 3) < 0.01)
  assert.ok(!V.veckoSignaler(egen(lugnt, vanlig), nu, null).signaler.includes('volym'))
  // Föll 8 % senaste veckan men ligger över 200-dagarssnittet
  const brant = lugnt.map((_, i) => 50 + i * 0.1)
  const fall = brant.map((x, i) => (i >= 255 ? brant[254] * (1 - 0.018 * (i - 254)) : x))
  const s = V.veckoSignaler(egen(fall, vanlig), nu, null)
  assert.ok(s.signaler.includes('studs') && s.rorelse5 < -6, JSON.stringify(s))
  // Rapport väger tyngst
  const r = V.veckoSignaler(egen(lugnt, vanlig), nu, { datum: '2026-12-22' })
  assert.ok(r.signaler.includes('rapport') && r.poang >= 40)
  // Billigt skräp får inga signaler alls, inte ens med rapport
  assert.deepEqual(V.veckoSignaler(egen(lugnt.map((x) => x / 40), vanlig), nu, { datum: '2026-12-22' }).signaler, [])
})

await test('veckan: Veckochefen kan bara välja bland dem panelen inte sagt nej till', () => {
  const svar = { val: [{ symbol: 'b', varfor: ' Bra  trend ', risk: 'Hög' }, { symbol: 'X' }, { symbol: 'B' }, { symbol: 'A' }, ...'CDEF'.split('').map((symbol) => ({ symbol }))], valdes_inte: [{ symbol: 'A', varfor: 'vald ändå' }, { symbol: 'Z', varfor: 'okänd' }, { symbol: 'G', varfor: 'för dyr' }], text: 'Hej' }
  const v = V.valjAi(svar, ['A', 'B', 'C', 'D', 'E', 'F', 'G'])
  assert.deepEqual(v.val.map((x) => x.symbol), ['B', 'A', 'C', 'D', 'E'])
  assert.equal(v.val[0].varfor, 'Bra trend')
  assert.deepEqual(v.inte, [{ symbol: 'G', varfor: 'för dyr' }])
  assert.deepEqual(V.valjAi(null, ['A']), { val: [], inte: [], text: '' })
  // Med kandidater: skäl som bara upprepar signalerna byts mot panelens och Skeptikerns texter
  const k = (symbol, panel) => ({ symbol, signaler: ['volym', 'trend', 'bransch'], bransch: { namn: 'Teknik' }, panel })
  const lat = V.valjAi({
    val: [{ symbol: 'A', varfor: 'Volymen har ökat kraftigt, stark trend, stark bransch (teknik).', risk: 'Hög värdering.' }, { symbol: 'B', varfor: 'Rapporten kan lyfta kursen när försäljningen växer.' }],
    valdes_inte: [{ symbol: 'C', varfor: 'Stark trend, stark bransch (teknik)' }, { symbol: 'D', varfor: 'Stark trend' }],
  }, [k('A', { text: 'Bolaget växer snabbt.' }), k('B', {}), k('C', { emot: 'Värderingen är redan hög.' }), k('D', {})])
  assert.deepEqual(lat.val.map((x) => x.varfor), ['Bolaget växer snabbt.', 'Rapporten kan lyfta kursen när försäljningen växer.'])
  assert.deepEqual(lat.inte, [{ symbol: 'C', varfor: 'Värderingen är redan hög.' }]) // D hade inget eget skäl alls
  assert.equal(V.upprepar('Rapport tisdag', { signaler: ['rapport'], rapport: { datum: '2026-12-29' } }), true)
  assert.equal(V.upprepar('Rapporten är en för stor risk.', { signaler: ['rapport'], rapport: { datum: '2026-12-29' } }), false)
})

// Två veckor på låtsas-kurserna, med fredag 18 december som "nu"
const tvaVeckor = () => {
  const k = (symbol, signaler) => ({ symbol, namn: BOLAG[symbol][0], valuta: 'USD', kurs: 1, signaler })
  return [
    { id: '2026-12-07', nummer: 50, kopDag: '2026-12-07', index: { symbol: 'SPY' }, kandidater: [k('UPPAT', ['trend']), k('LUGN', ['rapport', 'trend']), k('NERAT', ['studs'])], regler: ['LUGN', 'NERAT'], ai: { val: [{ symbol: 'UPPAT', varfor: 'A', risk: 'B' }, { symbol: 'LUGN', varfor: 'C', risk: 'D' }], inte: [] } },
    { id: '2026-12-14', nummer: 51, kopDag: '2026-12-14', index: { symbol: 'SPY' }, kandidater: [k('UPPAT', ['trend']), k('LUGN', ['trend'])], regler: ['LUGN'], ai: { val: [{ symbol: 'UPPAT', varfor: 'E', risk: 'F' }], inte: [] } },
  ]
}

await test('veckan: köp vid öppning, sälj vid öppning veckan efter, med avgifter', () => {
  const nu = tid('2026-12-18T21:10:00Z')
  const charts = new Map(['SPY', 'UPPAT', 'LUGN', 'NERAT'].map((s) => [s, A.lasChart(chart(s, nu / 1000))]))
  const [v1, v2] = tvaVeckor()
  assert.equal(V.fyllPriser(v1, charts, nu), true)
  assert.equal(V.fyllPriser(v2, charts, nu), true)
  const oppen = (s, d) => charts.get(s).dagar.find((x) => x.d === d).o
  assert.deepEqual(v1.index.kop, { d: '2026-12-07', kurs: oppen('SPY', '2026-12-07') })
  assert.deepEqual(v1.kandidater[0].salj, { d: '2026-12-14', kurs: oppen('UPPAT', '2026-12-14') })
  assert.equal(v2.index.salj, undefined) // 21 december har inte kommit
  assert.equal(V.forsokStanga(v2, [v1, v2], nu), false)
  assert.equal(V.forsokStanga(v1, [v1, v2], nu), true)
  const r = v1.resultat
  const pct = (s) => (oppen(s, '2026-12-14') / oppen(s, '2026-12-07') - 1) * 100
  // UPPAT behålls till vecka 51: bara köpavgiften. LUGN köps och säljs: båda.
  const uppat = ((1 + pct('UPPAT') / 100) / 1.005 - 1) * 100
  const lugn = ((1 + pct('LUGN') / 100) * 0.995 / 1.005 - 1) * 100
  assert.ok(Math.abs(r.ai.netto - (uppat + lugn) / 2) < 1e-9)
  assert.ok(Math.abs(r.ai.brutto - (pct('UPPAT') + pct('LUGN')) / 2) < 1e-9)
  assert.deepEqual(r.ai.rader.map((x) => x.avgift), [0.5, 1])
  assert.deepEqual(r.regler.rader.map((x) => x.avgift), [0.5, 1]) // LUGN finns kvar hos reglerna
  assert.ok(Math.abs(r.index - pct('SPY')) < 1e-9)
  const t = V.totalt([v1, v2])
  assert.equal(t.veckor, 1)
  assert.ok(Math.abs(t.ai - r.ai.netto) < 1e-9)
  // Alla tre kandidaterna räknas i signalernas facit, inte bara de som köptes
  const st = V.signalStatistik([v1, v2])
  assert.deepEqual([st.veckor, st.rader.alla.antal, st.rader.trend.antal, st.rader.studs.antal, st.rader.volym.antal], [1, 3, 2, 1, 0])
  assert.ok(Math.abs(st.rader.studs.mot - (pct('NERAT') - pct('SPY'))) < 1e-9)
  assert.equal(st.mogen('trend'), false)
  // Inga aktier = pengarna står still
  assert.deepEqual(V.portfolj(v1, []), { brutto: 0, netto: 0, rader: [] })
})

await test('veckan: dagens stapel räknas först när börsen öppnat', () => {
  const c = A.lasChart(chart('SPY', tid('2026-12-21T14:40:00Z') / 1000))
  assert.equal(V.oppning(c, '2026-12-21', tid('2026-12-21T14:33:00Z')), null)
  assert.equal(V.oppning(c, '2026-12-21', tid('2026-12-21T14:40:00Z')).d, '2026-12-21')
  assert.equal(V.oppning(c, '2026-12-19', tid('2026-12-21T14:40:00Z')).d, '2026-12-21') // helgen hoppas över
  assert.equal(V.oppning(c, '2026-12-22', tid('2026-12-21T14:40:00Z')), null)
})

await test('veckan: en lärdom måste stämma tre veckor innan den används', () => {
  let n = 0
  const id = () => `l${++n}`
  let { lardomar: l, nya } = V.uppdateraLardomar([], { nya: ['Rapporter lönar sig', 'rapporter lönar sig', 'Fall studsar'] }, 'v1', id)
  assert.deepEqual([l.map((x) => x.text), nya], [['Rapporter lönar sig', 'Fall studsar'], ['l1', 'l2']])
  // Samma vecka som den skrevs räknas inte
  ;({ lardomar: l } = V.uppdateraLardomar(l, { bedomning: [{ id: 'l1', stamde: true }] }, 'v1', id))
  assert.equal(l[0].stamde, 0)
  const vecka = (v, a, b) => ({ lardomar: l } = V.uppdateraLardomar(l, { bedomning: [{ id: 'l1', stamde: a }, { id: 'l2', stamde: b }, { id: 'l2', stamde: b }, { id: 'okand', stamde: true }] }, v, id))
  vecka('v2', true, false)
  vecka('v3', true, null)
  assert.deepEqual([l[0].status, l[0].stamde, l[1].stammeInte], ['gissning', 2, 1])
  vecka('v4', true, false)
  vecka('v5', 'ja', false)
  assert.deepEqual([l[0].status, l[0].stamde, l[1].status, l[1].stammeInte], ['anvands', 3, 'avfardad', 3])
  // Tappar den stödet blir den gissning igen
  vecka('v6', false, true)
  vecka('v7', false, true)
  assert.equal(l[0].status, 'gissning')
  assert.equal(l[1].stamde, 0) // avfärdade bedöms inte mer
  // Högst tolv i spel
  for (let i = 0; i < 6; i++) ({ lardomar: l } = V.uppdateraLardomar(l, { nya: [`a${i}`, `b${i}`, `c${i}`] }, `w${i}`, id))
  assert.equal(l.filter((x) => x.status !== 'avfardad').length, 12)
  // Lärdomen som används och den avfärdade är kvar, de äldsta gissningarna har fått gå
  assert.deepEqual(l.slice(0, 2).map((x) => x.status), ['gissning', 'avfardad'])
  assert.ok(!l.some((x) => ['a0', 'b0', 'c0', 'a1', 'b1', 'c1', 'a2'].includes(x.text)))
})

await test('veckan: Veckochefen ser lärdomar som stämt och signaler med nog många veckor', () => {
  const nu = tid('2026-12-18T21:10:00Z')
  const charts = new Map(['SPY', 'UPPAT', 'LUGN', 'NERAT'].map((s) => [s, A.lasChart(chart(s, nu / 1000))]))
  const [v1] = tvaVeckor()
  V.fyllPriser(v1, charts, nu)
  v1.stangd = 1
  const granskad = { ...v1.kandidater[1], kurs: 225.5, rorelse5: 1.23, chock: 2.5, rapport: { datum: '2026-12-31', tid: 'efter' }, panel: { veckor: 'tveksamt', text: 'Rimligt.', emot: 'Dyr.', sparrar: ['Rapporten kommer inom en vecka'] } }
  const lardomar = [{ id: 'a', text: 'Stämmer ofta', status: 'anvands' }, { id: 'b', text: 'Bara en gissning', status: 'gissning' }]
  let u = V.chefUnderlag({ id: '2026-12-28', kopDag: '2026-12-28', granskade: [granskad], agda: ['LUGN'], lardomar, statistik: V.signalStatistik([v1]) })
  for (const t of ['måndag 28 dec', 'måndag 4 jan', 'rapport torsdag efter stängning', '+1,2 %', '2,5 gånger', 'Panelen om några veckor: tveksamt', 'Skeptikern: Dyr.', 'Den köptes förra veckan', 'Stämmer ofta']) assert.ok(u.includes(t), `${t}\n${u}`)
  assert.ok(!u.includes('Bara en gissning') && !u.includes('Så har signalerna gått'))
  // Fyra veckor med tre aktier = mogen för trend? Nej, tio aktier behövs
  const fyra = [1, 2, 3, 4].map(() => ({ ...v1 }))
  assert.equal(V.signalStatistik(fyra).mogen('trend'), false)
  assert.equal(V.signalStatistik([...fyra, ...fyra]).mogen('trend'), true)
  u = V.chefUnderlag({ id: '2026-12-28', kopDag: '2026-12-28', granskade: [granskad], agda: [], lardomar: [], statistik: V.signalStatistik([...fyra, ...fyra]) })
  assert.ok(u.includes('Stark trend:') && !u.includes('Har fallit och kan studsa:'), u)
})

await test('veckan: Discord säger vad som säljs, behålls och köps', () => {
  const nu = tid('2026-12-18T21:10:00Z')
  const charts = new Map(['SPY', 'UPPAT', 'LUGN', 'NERAT'].map((s) => [s, A.lasChart(chart(s, nu / 1000))]))
  const [v1, v2] = tvaVeckor()
  V.fyllPriser(v1, charts, nu)
  V.forsokStanga(v1, [v1, v2], nu)
  v2.ai.val.push({ symbol: 'NERAT', varfor: 'Har fallit för mycket.', risk: 'Kan falla mer. @everyone <@123>' })
  v2.kandidater.push({ symbol: 'NERAT', namn: 'Nedåt Holdings', kurs: 12.5, signaler: ['studs', 'rapport'], rapport: { datum: '2026-12-17', tid: 'efter' } })
  v2.borslage = { lage: 'gul', max: 3, skal: ['S&P 500 ligger under sitt 50-dagarssnitt'] }
  const t = V.veckanDiscord({ vecka: v2, forra: v1, forraHittills: { ai: 1.25, regler: -2, index: 0.4 }, summa: V.totalt([v1, v2]), forhandel: { NERAT: { procent: 4.5 } }, lank: (k) => `https://www.avanza.se/sok.html#${k.symbol}` }).join('\n')
  for (const x of ['## 📅 Veckans aktier · vecka 51', 'måndag 21 dec', '**🔴 Sälj vid öppning** (förra veckans val)\n**[LUGN](<https://www.avanza.se/sok.html#LUGN>)** Lugn Tillväxt', '**🟡 Behåll**\n**[UPPAT]', '**[NERAT](<', '$12,50 · har fallit och kan studsa, rapport torsdag efter stängning', '-# Varför: Har fallit för mycket.', '-# Risk: Kan falla mer. @\u200beveryone <\u200b@123>', 'AI +1,3 % · reglerna −2,0 % · S&P 500 +0,4 %', '(1 vecka)', 'AI med stop', 'För tidigt att säga', '🟡 Börsläget är gult: S&P 500 ligger under sitt 50-dagarssnitt. Högst 3 köp.', '-# Har redan gått +4,5 % i förhandeln', 'råd att förlora']) assert.ok(t.includes(x), `${x}\n${t}`)
  const tom = V.veckanDiscord({ vecka: { ...v2, ai: { val: [], reserv: true } }, forra: null, summa: { veckor: 0 }, lank: () => 'x' }).join('\n')
  assert.ok(tom.includes('valde inga aktier') && tom.includes('reglerna valde') && !tom.includes('Sälj') && !tom.includes('Sedan start'))
})

await test('veckan: börsläget sätter taket, grönt fem, gult tre och rött ett', () => {
  const nu = tid('2026-12-20T15:00:00Z')
  const upp = Array.from({ length: 260 }, (_, i) => 500 + i)
  const vol = upp.map(() => 1e6)
  let l = V.borslage(egen(upp, vol), { kurs: 14.2 }, nu)
  assert.deepEqual([l.lage, l.max], ['gron', 5])
  assert.match(l.skal[0], /över sina snitt och VIX är lugn \(14,2\)/)
  // Har tappat senaste månaden men ligger kvar över 200-dagarssnittet
  const dipp = upp.map((x, i) => (i >= 235 ? 734 - (i - 234) * 2 : x))
  l = V.borslage(egen(dipp, vol), null, nu)
  assert.deepEqual([l.lage, l.max, l.skal], ['gul', 3, ['S&P 500 ligger under sitt 50-dagarssnitt']])
  const ner = upp.map((_, i) => 760 - i)
  assert.equal(V.borslage(egen(ner, vol), null, nu).lage, 'rod')
  assert.equal(V.borslage(egen(upp, vol), { kurs: 27 }, nu).lage, 'gul')
  l = V.borslage(egen(upp, vol), { kurs: 41 }, nu)
  assert.deepEqual([l.lage, l.max], ['rod', 1])
  assert.equal(V.borslage(null, null, nu), null)
})

await test('veckan: branschen jämförs med S&P 500 senaste månaden', () => {
  const nu = tid('2026-12-20T15:00:00Z')
  const vol = Array(260).fill(1e6)
  const spy = egen(Array.from({ length: 260 }, (_, i) => 500 + i * 0.5), vol)
  const charts = new Map([
    ['XLK', egen(Array.from({ length: 260 }, (_, i) => 100 + i * 0.5), vol)], // ungefär +6 % senaste månaden
    ['XLE', egen(Array.from({ length: 260 }, (_, i) => 200 - i * 0.2), vol)],
  ])
  const k = V.branschFor('Technology', charts, spy, nu)
  assert.deepEqual([k.namn, k.fond, k.lage], ['Teknik', 'XLK', 'stark'])
  assert.ok(k.mot >= 2)
  assert.equal(V.branschFor('Energy', charts, spy, nu).lage, 'svag')
  assert.equal(V.branschFor('Healthcare', charts, spy, nu), null) // ingen kurs för fonden
  assert.equal(V.branschFor(null, charts, spy, nu), null)
})

await test('veckan: stop-loss på dagens lägsta, och på öppningen om den öppnar under', () => {
  const kop = { d: '2026-12-07', kurs: 100 }
  const c = (dagar) => ({ dagar })
  const dag = (d, o, l) => ({ d, o, h: o + 2, l, c: o, v: 1 })
  assert.equal(V.stoppUtfall(c([dag('2026-12-07', 100, 93), dag('2026-12-08', 95, 92.5)]), kop), null)
  assert.deepEqual(V.stoppUtfall(c([dag('2026-12-07', 100, 93), dag('2026-12-08', 95, 91)]), kop), { d: '2026-12-08', kurs: 92 })
  assert.deepEqual(V.stoppUtfall(c([dag('2026-12-07', 100, 91.9)]), kop), { d: '2026-12-07', kurs: 92 })
  // Rapport på natten: öppnar 20 % ner och säljs då på öppningen, inte på stop-nivån
  assert.deepEqual(V.stoppUtfall(c([dag('2026-12-07', 100, 97), dag('2026-12-08', 80, 78)]), kop), { d: '2026-12-08', kurs: 80 })
  // Säljdagen räknas inte, då säljs den ändå på öppningen
  assert.equal(V.stoppUtfall(c([dag('2026-12-07', 100, 97), dag('2026-12-14', 80, 78)]), kop, '2026-12-14'), null)
  assert.equal(V.stoppUtfall(c([dag('2026-12-04', 100, 50)]), kop), null) // före köpet
  assert.equal(V.stoppUtfall(null, kop), null)
})

await test('veckan: portföljen med stop säljer på stop-nivån och betalar alltid säljavgiften', () => {
  const nu = tid('2026-12-18T21:10:00Z')
  const charts = new Map(['SPY', 'UPPAT', 'LUGN', 'NERAT'].map((s) => [s, A.lasChart(chart(s, nu / 1000))]))
  const [v1, v2] = tvaVeckor()
  V.fyllPriser(v1, charts, nu)
  V.fyllPriser(v2, charts, nu)
  assert.ok(v1.kandidater.every((k) => 'stopp' in k)) // kollat när säljet fylldes i
  const uppat = v1.kandidater[0]
  uppat.stopp = { d: '2026-12-09', kurs: uppat.kop.kurs * 0.92 }
  const r = V.veckansResultat(v1, null, v2)
  const s = r.aiStopp.rader.find((x) => x.symbol === 'UPPAT')
  assert.ok(Math.abs(s.brutto + 8) < 1e-9)
  assert.deepEqual([s.avgift, s.stoppad], [1, '2026-12-09']) // behålls inte till veckan efter, för den såldes
  assert.equal(r.ai.rader.find((x) => x.symbol === 'UPPAT').avgift, 0.5)
  // Veckan efter måste den köpas igen
  v2.index.salj = { d: '2026-12-21', kurs: 1 }
  v2.kandidater[0].salj = { d: '2026-12-21', kurs: v2.kandidater[0].kop.kurs }
  assert.equal(V.veckansResultat(v2, v1, null).aiStopp.rader[0].avgift, 1)
  assert.equal(V.veckansResultat(v2, v1, null).ai.rader[0].avgift, 0.5)
  // Gamla veckor utan stop-test räknas som utan stop
  v1.stangd = 1
  v1.resultat = { ai: { netto: 2 }, regler: { netto: 1 }, index: 0.5 }
  const t = V.totalt([v1])
  assert.equal(t.aiStopp, t.ai)
})

await test('veckan: slump-mätaren säger när skillnaden kan vara slump', () => {
  assert.match(V.slumpMatare([1, 2, 3], [0, 0, 0]).text, /För tidigt/)
  assert.match(V.slumpMatare([1, 1, 1, 1], [0, 0, 0, 0]).text, /mer än slump: bättre/)
  assert.match(V.slumpMatare([3, -2, 2, -3, 1], [0, 0, 0, 0, 0]).text, /slump än så länge/)
  const m = V.slumpMatare([2, 1, 3, 0.5, 2.5, -1], [0, 0, 0, 0, 0, 0])
  assert.ok(m.t > 2 && /mer än slump: bättre/.test(m.text), JSON.stringify(m))
  assert.match(V.slumpMatare([-1, -0.5, 0.2, -1.5, -0.8], [0, 0, 0, 0, 0]).text, /sämre/)
  assert.match(V.slumpMatare([0.4, -0.1, 0.6, 0.2, -0.2], [0, 0, 0, 0, 0]).text, /lutar åt bättre/)
})

await test('veckan: Veckochefen får börsläget, branschen och förhandeln', () => {
  const k = { symbol: 'UPPAT', namn: 'Stadig', kurs: 40, signaler: ['trend', 'bransch'], rorelse5: 1, chock: 1, bransch: { namn: 'Teknik', mot: 5.43, lage: 'stark' }, forhandel: { procent: 6.21 }, panel: { veckor: 'rimligt', text: 'Ok.', emot: '', sparrar: [] } }
  const lage = { lage: 'gul', max: 3, skal: ['S&P 500 ligger under sitt 50-dagarssnitt'] }
  const u = V.chefUnderlag({ id: '2026-12-28', kopDag: '2026-12-28', granskade: [k], agda: [], lardomar: [], statistik: V.signalStatistik([]), lage, max: 3 })
  for (const t of ['Börsläget är gult: S&P 500 ligger under sitt 50-dagarssnitt. Välj högst 3 aktier.', 'stark trend, stark bransch (teknik)', 'Branschen (teknik): +5,4 % mot S&P 500', 'Har redan gått +6,2 % i förhandeln']) assert.ok(u.includes(t), `${t}\n${u}`)
  assert.equal(V.forhandelText({ procent: -5 }), 'Har fallit -5,0 % i förhandeln. Kolla nyheterna innan köp.')
  assert.equal(V.forhandelText({ procent: 0.4 }), 'I förhandeln: +0,4 %.')
  assert.equal(V.forhandelText(null), '')
})

await test('veckan: kvällens Discord säger till när en av veckans aktier gått under stop', () => {
  const nu = tid('2026-12-18T21:10:00Z')
  const charts = new Map(['SPY', 'UPPAT', 'LUGN', 'NERAT'].map((s) => [s, A.lasChart(chart(s, nu / 1000))]))
  const [v1, v2] = tvaVeckor()
  V.fyllPriser(v2, charts, nu)
  assert.match(V.veckansKvall(v2, charts)[0], /^\*\*📅 Veckans aktier, vecka 51\*\* · AI [+−]\d/)
  v2.kandidater[0].kop.kurs *= 1.2 // köpt dyrt: under stop-nivån direkt
  const t = V.veckansKvall(v2, charts)
  assert.match(t[1], /^⛔ \*\*UPPAT\*\* gick under stop-nivån \(−8 % från köpet\) måndag 14 dec\. Portföljen med stop säljer den på \$\d/)
  assert.equal(t.length, 2)
  assert.deepEqual(V.veckansKvall(v1, charts), []) // inte köpt
  v2.stangd = 1
  assert.deepEqual(V.veckansKvall(v2, charts), [])
})

await test('Lotteri: rapportdagar från Nasdaq och hur kursen rörde sig på dem', () => {
  assert.deepEqual(V.lasRapportdagar({ data: { earningsSurpriseTable: { rows: [{ dateReported: '1/5/2026' }, { dateReported: '10/30/2025' }, { dateReported: 'trams' }, { dateReported: '1/5/2026' }] } } }), ['2026-01-05', '2025-10-30'])
  assert.deepEqual(V.lasRapportdagar({ data: null }), [])
  // Kursen står still utom två hopp: +12 % dagen efter en rapport, −10 % samma dag som en annan
  const stang = Array.from({ length: 260 }, () => 50)
  const c0 = egen(stang, stang.map(() => 1e6))
  const dag = (i) => c0.dagar[i].d
  const hopp = stang.map((x, i) => (i >= 200 ? 50 * 1.12 * (i >= 240 ? 0.9 : 1) : x))
  const vol = stang.map((_, i) => ([200, 240].includes(i) ? 6e6 : 1e6))
  const c = egen(hopp, vol)
  assert.deepEqual(V.rapportRorelser(c, [dag(240), dag(199)]), [-10, 12])
  assert.deepEqual(V.rapportRorelser(c, [dag(199)], { exakt: true }), [0]) // bara den dagen
  assert.deepEqual(V.rapportRorelser(c, [c.kursDag, '2020-01-01', dag(199)]), [12]) // idag och före grafen räknas inte
  // Utan Nasdaq: kvartalet slutade en månad före, dagen med störst rörelse gånger volym vinner
  assert.deepEqual(V.uppskattaRapportdagar(c, [V.plusDagar(dag(200), -30), V.plusDagar(dag(240), -40)]), [dag(240), dag(200)])
  assert.deepEqual(V.rapportHopp([12, -10, 4, -15]), { typisk: 11, senaste: [12, -10, 4, -15], uppskattad: false })
  assert.equal(V.rapportHopp([12]), null)
})

await test('Lotteri: chansbollar, men aldrig sådant som rusat eller sållas bort', () => {
  const bas = { rapport: { datum: '2027-01-07', tid: 'efter' }, hopp: { typisk: 11 }, blankat: 0.22, chock: 2.4, rorelse5: 6, borsvarde: 9e8, uteslut: null, het: false }
  assert.deepEqual(V.lotteriSignaler(bas), ['hopp', 'blankad', 'fart'])
  assert.equal(V.lotteriPoang(bas, ['hopp', 'blankad', 'fart']), 11 + 11 + 9.6)
  assert.deepEqual(V.lotteriSignaler({ ...bas, het: true }), [])
  assert.deepEqual(V.lotteriSignaler({ ...bas, uteslut: 'kostar under 2 dollar' }), [])
  assert.deepEqual(V.lotteriSignaler({ ...bas, hopp: { typisk: 5 }, blankat: 0.1, borsvarde: 5e9 }), [])
  assert.deepEqual(V.lotteriSignaler({ ...bas, rapport: null, blankat: 0.1, rorelse5: 30 }), []) // har redan rusat
  assert.deepEqual(V.lotteriSignaler({ ...bas, rapport: null, blankat: 0.1, rorelse5: -3 }), [])
  const t = V.lotteriVarfor(bas, ['hopp', 'blankad', 'fart'])
  for (const x of ['Rapport torsdag 7 jan efter stängning, och kursen brukar röra sig ungefär 11,0\u00a0% på rapporterna', '22\u00a0% av aktierna är blankade och volymen är 2,4 gånger det normala', 'Litet bolag där volymen är 2,4 gånger det normala och kursen gått upp 6,0\u00a0% på en vecka.']) assert.ok(t.includes(x), t)
})

await test('Lotteri: säljer på −15 %, räknas för sig i facit och syns i Discord', () => {
  const nu = tid('2026-12-18T21:10:00Z')
  const charts = new Map(['SPY', 'UPPAT', 'LUGN', 'NERAT'].map((s) => [s, A.lasChart(chart(s, nu / 1000))]))
  const [v1, v2] = tvaVeckor()
  v1.lotteri = { val: [{ symbol: 'NERAT', signaler: ['blankad'], varfor: 'Hårt blankad.' }] }
  v1.kandidater[2].lotteri = { signaler: ['blankad'], poang: 14 }
  V.fyllPriser(v1, charts, nu)
  assert.ok('stoppLotteri' in v1.kandidater[2] && !('stoppLotteri' in v1.kandidater[0]))
  v1.kandidater[2].stoppLotteri = { d: '2026-12-09', kurs: v1.kandidater[2].kop.kurs * 0.85 }
  V.forsokStanga(v1, [v1, v2], nu)
  const l = v1.resultat.lotteri
  assert.deepEqual([l.rader.length, l.rader[0].stoppad, l.rader[0].avgift], [1, '2026-12-09', 1])
  assert.ok(Math.abs(l.rader[0].brutto + 15) < 1e-9)
  assert.equal(v1.resultat.aiStopp.rader.length, 2) // AI:ns stop påverkas inte
  // Lotteriets total räknas bara på veckor som haft Lotteri
  const gammal = { stangd: 1, resultat: { ai: { netto: 1 }, regler: { netto: 1 }, index: 2 } }
  const t = V.totalt([gammal, v1])
  assert.equal(t.lotteri.veckor, 1)
  assert.ok(Math.abs(t.lotteri.total - l.netto) < 1e-9 && Math.abs(t.lotteri.index - v1.resultat.index) < 1e-9)
  // Chansbollar som bara är med i Lotteri räknas inte i signalernas facit
  const enbart = { symbol: 'X', signaler: [], kop: { d: '1', kurs: 1 }, salj: { d: '2', kurs: 9 } }
  const st = V.signalStatistik([{ ...v1, kandidater: [...v1.kandidater, enbart] }])
  assert.equal(st.rader.alla.antal, 3)
  // Discord: veckans chansbollar, förra veckans som säljs och totalen
  v2.lotteri = { val: [{ symbol: 'LUGN', signaler: ['hopp'], varfor: 'Rapport på torsdag.' }] }
  const d = V.veckanDiscord({ vecka: v2, forra: v1, summa: V.totalt([v1, v2]), lank: () => 'https://www.avanza.se/sok.html' }).join('\n')
  for (const x of ['**🎰 Lotteri** · små chansbollar, låtsas-stop −15 %', 'Förra veckans lotteri säljs vid öppning: **[NERAT]', '**[LUGN](<https://www.avanza.se/sok.html>)** Lugn Tillväxt · $1,00\n-# Rapport på torsdag.', 'går i snitt sämre än börsen', '\nLotteri ']) assert.ok(d.includes(x), `${x}\n${d}`)
  // Kvällen: Lotteriet har sin egen stop-nivå
  V.fyllPriser(v2, charts, nu)
  v2.kandidater[1].kop.kurs *= 1.25
  const k = V.veckansKvall(v2, charts).join('\n')
  assert.ok(/AI [+−][\d,]+ % · Lotteri [+−]/.test(k) && k.includes('⛔ **LUGN** gick under stop-nivån (−15 % från köpet)') && k.includes('Lotteriet säljer den'), k)
})

// ---------- hela API:t ----------

const yahoo = await startaYahoo()
const mapp = fs.mkdtempSync(path.join(os.tmpdir(), 'aktier-'))
process.env.AKTIER_YAHOO_URL = `http://127.0.0.1:${yahoo.address().port}`
process.env.AKTIER_DATA_DIR = mapp
process.env.GROQ_URL = `http://127.0.0.1:${yahoo.address().port}/groq`
process.env.GEMINI_URL = `http://127.0.0.1:${yahoo.address().port}/gemini`
process.env.SEC_URL = `http://127.0.0.1:${yahoo.address().port}`
process.env.SEC_KONTAKT = 'jag@example.com'
process.env.AKTIER_NASDAQ_URL = `http://127.0.0.1:${yahoo.address().port}`
process.env.GEMINI_PAUSER = '5,10'
// Korta pauser i Yahoo-kön och mellan Nasdaq-omgångarna, så att testerna går fort
process.env.AKTIER_YAHOO_PAUS_MS = '10'
process.env.AKTIER_YAHOO_VILA_MS = '60'
process.env.AKTIER_NASDAQ_PAUS_MS = '5'
for (const k of ['GROQ_API_KEY', 'GROQ_MODEL', 'GROQ_MODEL_LITEN', 'GEMINI_API_KEY', 'GEMINI_MODEL']) delete process.env[k]
const express = createRequire(new URL('../../backend/package.json', import.meta.url))('express')
const { default: router, dagligtFacit } = await import('../../backend/src/routes/aktier.js')
const { lager } = await import('../../backend/src/aktier/lager.js')
const W = await import('../../backend/src/aktier/veckan.js')
const Y = await import('../../backend/src/aktier/yahoo.js')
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
  yahoo.groq = { svar: { Skeptikern: { allvar: 3 } } }
  assert.equal((await api('POST', 'panel/UPPAT'))[0], 202)
  assert.equal((await api('POST', 'panel/UPPAT'))[0], 202) // dubbelklick startar inte om
  const p = await vantaPanel('UPPAT')
  assert.equal(p.status, 'klar')
  const r = p.resultat
  assert.deepEqual([r.veckor.omdome, r.lang.omdome, r.bast, r.dag.omdome], ['rimligt', 'tveksamt', 'veckor', 'avsta'])
  assert.deepEqual(r.rapporter.map((x) => x.id), ['nyheter', 'bolag', 'kurs', 'skeptiker'])
  assert.deepEqual(r.rapporter.flatMap((x) => x.okanda), [])
  assert.equal(yahoo.anrop.length, 5)
  // Utan riktig fara blir Skeptikerns 3 en 2, och sänker inte svaret till avstå
  assert.equal(r.rapporter[3].allvar, 2)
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

await test('ett bolag på väg att dö får avstå, med citatet ur SEC-rapporten', async () => {
  yahoo.anrop = []
  yahoo.groq = { svar: { Chefen: { veckor: { omdome: 'rimligt', text: 'Kan studsa.' }, lang: { omdome: 'rimligt', text: 'Växer fort.' } } } }
  await api('POST', 'panel/SOLX')
  const { resultat: r, aktie } = await vantaPanel('SOLX')
  assert.ok(aktie.tal.kurs < 1, `kursen är ${aktie.tal.kurs}`)
  assert.deepEqual([r.veckor.omdome, r.lang.omdome, r.bast, r.sparrar.length], ['avsta', 'avsta', 'inget', 2])
  assert.equal(r.rapport.citat, 'This raises substantial doubt as to the Company’s ability to continue as a going concern.')
  assert.deepEqual([r.rapport.typ, r.rapport.datum, r.rapport.lank], ['10-Q', '2026-11-06', 'https://www.sec.gov/Archives/edgar/data/77/000119312526451929/solx-10q.htm'])
  const u = Object.fromEntries(yahoo.anrop.map((x) => [x.roll, x.underlag]))
  for (const roll of ['Bolagsagenten', 'Skeptikern', 'Chefen']) assert.ok(u[roll].includes('osäkert om det kan leva vidare') && u[roll].includes('23 gånger') && !u[roll].includes('VARNING'), roll)
  assert.ok(!u.Kursagenten.includes('leva vidare') && u.Kursagenten.includes('under 1 dollar') && /två veckorna: 1,\d gånger så hög som månaderna innan\. Bara \d+ % av den/.test(u.Kursagenten), u.Kursagenten)
  assert.ok(yahoo.sec.every(([, ua]) => ua === 'vtrapp jag@example.com'))
  // En läst rapport hämtas inte igen
  const lasningar = () => yahoo.sec.filter(([p]) => p.endsWith('.htm')).length
  const fore = lasningar()
  await api('POST', 'panel/SOLX', { igen: true }); await vantaPanel('SOLX')
  assert.equal(lasningar(), fore)
  yahoo.groq = {}
})

await test('standardtext hos SEC ger ingen varning, och är SEC nere fortsätter panelen ändå', async () => {
  await api('POST', 'panel/NERAT', { igen: true })
  let { resultat: r } = await vantaPanel('NERAT')
  assert.deepEqual([r.rapport.typ, r.rapport.citat], ['10-K', null])
  yahoo.secNere = true
  await api('POST', 'panel/NERAT', { igen: true })
  ;({ resultat: r } = await vantaPanel('NERAT'))
  assert.deepEqual([Object.keys(r.rapport), r.rapporter.length], [['fel'], 4])
  assert.match(r.rapport.fel, /nekade.*SEC_KONTAKT/)
  yahoo.secNere = false
  // Utan mejladress frågar vi inte alls
  delete process.env.SEC_KONTAKT
  const fore = yahoo.sec.length
  await api('POST', 'panel/NERAT', { igen: true })
  ;({ resultat: r } = await vantaPanel('NERAT'))
  assert.match(r.rapport.fel, /SEC_KONTAKT saknas/)
  assert.equal(yahoo.sec.length, fore)
  process.env.SEC_KONTAKT = 'jag@example.com'
})

await test('med Gemini-nyckel går alla dit, med Groq som sista reserv', async () => {
  process.env.GEMINI_API_KEY = 'test'
  const kvot = (id) => JSON.stringify([{ error: { code: 429, status: 'RESOURCE_EXHAUSTED', details: [{ violations: [{ quotaId: `GenerateRequests${id}PerProjectPerModel-FreeTier` }] }] } }])
  const granska = async (fel, overlast = 0, hanger = []) => {
    yahoo.anrop = []
    yahoo.gemini = { fel, overlast, hanger }
    await api('POST', 'panel/UPPAT', { igen: true })
    const p = await vantaPanel('UPPAT')
    assert.equal(p.status, 'klar', p.fel)
    for (const x of [p.resultat, ...p.resultat.rapporter]) { assert.ok(x.av.ms >= 0); delete x.av.ms }
    return { r: p.resultat, sma: p.resultat.rapporter.slice(0, 3).map((x) => x.av.modell), modeller: yahoo.anrop.filter((x) => ['Skeptikern', 'Chefen'].includes(x.roll)).map((x) => x.modell) }
  }
  let g = await granska()
  assert.deepEqual(g.modeller, ['gemini-4-hydrogen', 'gemini-4-hydrogen'])
  assert.deepEqual(g.r.av, { tjanst: 'Gemini', modell: 'gemini-4-hydrogen' })
  assert.deepEqual(g.sma, Array(3).fill('gemini-3.5-flash-lite'))
  assert.ok(yahoo.anrop.length === 5 && yahoo.anrop.every((x) => x.tjanst === 'Gemini' && x.tank === 'medium'))
  assert.equal(g.r.bast, 'veckor', 'svaret är detsamma fast det låg i ett kodblock')

  // Tiden som delas på två modeller blir sällan ett helt antal millisekunder
  process.env.GEMINI_TID_MS = '30000.5'
  g = await granska()
  assert.deepEqual([g.modeller, g.r.av.byte], [['gemini-4-hydrogen', 'gemini-4-hydrogen'], undefined])
  delete process.env.GEMINI_TID_MS

  // Överbelastad två gånger: tredje försöket går igenom, och det räknas inte som reserv
  g = await granska(undefined, 2)
  assert.deepEqual(g.modeller, Array(4).fill('gemini-4-hydrogen'))
  assert.deepEqual([g.r.av, g.r.rapporter[3].av], Array(2).fill({ tjanst: 'Gemini', modell: 'gemini-4-hydrogen' }))
  // Överbelastad hela tiden: nästa tar över, och den överbelastade får vila
  g = await granska(undefined, 99)
  assert.deepEqual(g.modeller, [...Array(3).fill('gemini-4-hydrogen'), 'gemini-3.8-flash', 'gemini-3.8-flash'])
  assert.equal(g.r.av.byte, 'gemini-4-hydrogen var överbelastad')
  glomVila()

  // För långsam: nästa Gemini tar över, och Chefen behöver inte vänta på den långsamma igen
  process.env.GEMINI_TID_MS = '1600' // gott om marginal, så att ett hack i datorn inte fäller testet
  g = await granska(undefined, 0, ['gemini-4-hydrogen'])
  assert.deepEqual(g.modeller, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.8-flash'])
  assert.equal(g.r.av.byte, 'gemini-4-hydrogen hann inte svara')
  glomVila()
  // Båda de stora för långsamma: de delar på tiden, och sen gör den lilla jobbet direkt
  g = await granska(undefined, 0, ['gemini-4-hydrogen', 'gemini-3.8-flash'])
  assert.deepEqual(g.modeller, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite'])
  delete process.env.GEMINI_TID_MS
  glomVila()

  // Dagskvoten slut på den första: nästa modell tar över, och den första får vara i fred
  g = await granska({ 'gemini-4-hydrogen': [429, kvot('PerDay')] })
  assert.deepEqual(g.modeller, ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.8-flash'])
  assert.equal(g.r.av.byte, 'Geminis gratiskvot för idag är slut')

  // Båda de bästa slut: den lilla tar över
  g = await granska({ 'gemini-3.8-flash': [429, kvot('PerDay')] })
  assert.deepEqual(g.modeller, ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite'])

  // Alla slut: Groq, med den lilla modellen för de tre första
  g = await granska({ 'gemini-3.5-flash-lite': [429, kvot('PerDay')] })
  assert.deepEqual([g.modeller, g.sma], [Array(2).fill('openai/gpt-oss-120b'), Array(3).fill('openai/gpt-oss-20b')])
  assert.deepEqual([g.r.av.tjanst, g.r.av.byte], ['Groq', 'Geminis gratiskvot för idag är slut'])

  // Fel nyckel: prova inte den andra modellen också
  glomVila()
  g = await granska({ 'gemini-3.5-flash-lite': [400, '[{"error":{"message":"API key not valid."}}]'] })
  assert.deepEqual(g.modeller, ['openai/gpt-oss-120b', 'openai/gpt-oss-120b'])
  assert.match(g.r.av.byte, /GEMINI_API_KEY/)

  // Säger Google nej till tillvalen går det bra utan dem
  glomVila()
  g = await granska({ 'gemini-4-hydrogen': [400, '[{"error":{"message":"Invalid argument"}}]', true] })
  assert.deepEqual([g.modeller.length, g.r.av.modell], [4, 'gemini-4-hydrogen'])
  delete process.env.GEMINI_API_KEY
  glomVila()
  yahoo.gemini = {}
})

await test('provkommandot skriver ut allt som text och sparar inget', async () => {
  const fore = fs.readFileSync(path.join(mapp, 'aktier.json'), 'utf8')
  const p = spawn(process.execPath, ['src/aktier/prov.js', 'SOLX', 'uppat', 'FINNSEJ'], { cwd: new URL('../../backend', import.meta.url), env: { ...process.env, GEMINI_API_KEY: 'hemlig-nyckel' } })
  let ut = ''
  p.stdout.on('data', (d) => { ut += d })
  assert.equal(await new Promise((k) => p.on('close', k)), 0)
  for (const t of ['===== SOLX', 'Svar: inget.', 'gemini-3.5-flash-lite', 'SEC: 10-Q 2026-11-06, "This raises', 'räcker ungefär 22 månader', '===== UPPAT', 'Svar: veckor.', 'FINNSEJ', 'Gick inte: Aktien finns inte']) assert.ok(ut.includes(t), `${t}\n${ut}`)
  assert.ok(!ut.includes('hemlig-nyckel'))
  assert.equal(fs.readFileSync(path.join(mapp, 'aktier.json'), 'utf8'), fore)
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
  assert.ok(rad[0].includes('panelen tvekar') && rad[1].includes('50- och 200-dagarssnittet') && rad[2].includes('Rapporten kommer inom en vecka'), rad.slice(0, 3).join('|'))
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

const vantaVeckan = async () => {
  for (let i = 0; i < 200; i++) {
    const [, v] = await api('GET', 'veckan')
    if (!v.pagar) return v
    await new Promise((k) => setTimeout(k, 50))
  }
  throw new Error('veckans val blev aldrig klart')
}

await test('veckans val: skannern letar, panelen granskar och Veckochefen väljer', async () => {
  yahoo.anrop = []
  yahoo.nasdaq = []
  const [kod, start] = await api('POST', 'veckan/kor', { igen: true })
  assert.deepEqual([kod, typeof start.pagar.steg], [202, 'string'])
  const v = await vantaVeckan()
  assert.equal(v.fel, null)
  const a = v.aktuell
  assert.equal(a.id, V.nyVecka(Date.now()).id)
  assert.equal(a.kalender, 'Nasdaq')
  assert.ok(yahoo.nasdaq.length === 5 && yahoo.nasdaq.every(([, ua]) => /Chrome/.test(ua)))
  // FINNSEJ och dubbletten sållas bort, LUGN får skälet från Veckochefen
  assert.deepEqual(a.ai.val.map((x) => x.symbol), ['UPPAT'])
  assert.deepEqual(a.ai.inte, [{ symbol: 'LUGN', varfor: 'Rapporten är en för stor risk.' }])
  assert.ok(a.regler.length >= 2 && a.regler.length <= 5)
  const lugn = a.kandidater.find((k) => k.symbol === 'LUGN')
  assert.equal(lugn.signaler[0].id, 'rapport')
  assert.match(lugn.signaler[0].namn, /^Rapport \w+dag efter stängning$/)
  assert.equal(lugn.panel.veckor, 'tveksamt') // Vakten sänker alltid när rapporten är nära
  assert.ok(!a.kandidater.some((k) => ['OKAND', 'LITEN', 'SMA', 'RAKET'].includes(k.symbol)))
  assert.equal(a.kandidater.find((k) => k.symbol === 'UPPAT').avanza, 'https://www.avanza.se/sok.html')
  const chef = yahoo.anrop.filter((x) => x.roll === 'Veckochefen')
  assert.equal(chef.length, 1)
  assert.ok(chef[0].underlag.includes('UPPAT (Stadig Uppåt Inc)') && chef[0].underlag.includes('Panelen sänkte för att: Rapporten kommer inom en vecka'))
  assert.equal(paDisk().veckor.length, 1)
  // Börsläget, branschen och förhandeln
  assert.deepEqual([a.borslage.lage, a.borslage.max], ['gron', 5])
  assert.ok(a.borslage.vix > 5 && a.borslage.vix < 25, a.borslage.vix)
  const uppat = a.kandidater.find((k) => k.symbol === 'UPPAT')
  assert.equal(uppat.bransch.fond, 'XLK')
  assert.ok(uppat.signaler.some((s) => s.id === 'bransch' && s.namn === 'Stark bransch: teknik'), JSON.stringify(uppat.signaler))
  assert.equal(lugn.bransch, undefined) // ingen fond för hälsa i låtsas-Yahoo
  assert.ok(Math.abs(uppat.forhandel.procent - 6.2) < 0.01)
  assert.ok(chef[0].underlag.includes('Börsläget är grönt') && chef[0].underlag.includes('Välj högst 5 aktier') && chef[0].underlag.includes('Har redan gått +6,2 % i förhandeln'), chef[0].underlag)
  assert.ok(!a.kandidater.some((k) => ['XLK', 'XLE', '^VIX', 'SPY'].includes(k.symbol)))
  // Lotteriet: HOPPA hoppar på rapporterna och KORT är hårt blankad. DODA är ännu mer
  // blankad men varnar själv för konkurs hos SEC, så den sållas bort.
  // KORT hade redan gått 9,1 % i förhandeln.
  assert.deepEqual(a.lotteri.val.map((x) => [x.symbol, x.signaler]), [['HOPPA', ['hopp']]])
  assert.deepEqual(a.lotteri.bortvalda, [
    { symbol: 'DODA', varfor: 'Bolaget skriver själv att det är osäkert om det kan leva vidare' },
    { symbol: 'KORT', varfor: 'Har redan gått +9,1 % i förhandeln' },
  ])
  const hoppa = a.kandidater.find((k) => k.symbol === 'HOPPA')
  assert.ok(Math.abs(hoppa.hopp.typisk - 12.1) < 0.6 && hoppa.hopp.senaste.length === 4 && !hoppa.hopp.uppskattad, JSON.stringify(hoppa.hopp))
  assert.ok(!hoppa.signaler.some((s) => s.id === 'rapport')) // för litet bolag för rapportsignalen
  assert.equal(hoppaRapporter().length, 4)
  assert.ok(hoppa.lotteri && !a.kandidater.find((k) => k.symbol === 'KORT')?.lotteri)
  // Nasdaq säger att UPPAT har rapport, men Yahoo säger om 47 dagar: räknas inte
  assert.equal(a.rapportTvivel.length, 1)
  assert.equal(a.rapportTvivel[0].symbol, 'UPPAT')
  assert.ok(!uppat.signaler.some((s) => s.id === 'rapport') && uppat.rapport === null)
  // Reglerna hoppar också över DODA
  assert.ok(!a.regler.includes('DODA') && a.reglerBortvalda.some((x) => x.symbol === 'DODA'), JSON.stringify([a.regler, a.reglerBortvalda]))
  // Utan igen görs inget nytt val
  const [k2, j2] = await api('POST', 'veckan/kor', {})
  assert.deepEqual([k2, j2.id], [200, a.id])
  assert.equal(v.byten.kop[0], 'UPPAT')
  assert.equal(v.nasta.nummer, V.veckonummer(v.nasta.id))
})

await test('veckans val: går Nasdaq inte att nå frågas Yahoo, och utan AI väljer reglerna', async () => {
  yahoo.nasdaqNere = true
  await api('POST', 'veckan/kor', { igen: true })
  let v = await vantaVeckan()
  assert.equal(v.aktuell.kalender, 'Yahoo')
  yahoo.nasdaqNere = false
  delete process.env.GROQ_API_KEY
  await api('POST', 'veckan/kor', { igen: true })
  v = await vantaVeckan()
  assert.equal(v.ai, false)
  assert.equal(v.aktuell.ai.reserv, true)
  assert.deepEqual(v.aktuell.ai.val.map((x) => x.symbol), v.aktuell.regler)
  process.env.GROQ_API_KEY = 'test'
  await api('POST', 'veckan/kor', { igen: true })
  await vantaVeckan()
})

await test('veckans val: när låtsasköpet är gjort går valet inte att göra om', async () => {
  const v = lager.veckor.at(-1)
  v.index.kop = { d: v.kopDag, kurs: 100 }
  const [kod, j] = await api('POST', 'veckan/kor', { igen: true })
  assert.deepEqual([kod, /redan gjorda/.test(j.error)], [409, true])
  delete v.index.kop
})

await test('timern gör veckans val måndag till onsdag från klockan 7 i New York, en gång', async () => {
  const sparat = lager.veckor.splice(0)
  await W.veckoTick(tid('2027-01-04T11:50:00Z')) // måndag 6:50
  await W.veckoTick(tid('2027-01-07T15:00:00Z')) // torsdag
  await W.veckoTick(tid('2027-01-09T15:00:00Z')) // lördag
  assert.equal(lager.veckor.length, 0)
  await W.veckoTick(tid('2027-01-04T12:05:00Z')) // måndag 7:05
  assert.deepEqual(lager.veckor.map((v) => [v.id, v.kopDag]), [['2027-01-04', '2027-01-04']])
  const forsta = lager.veckor[0].skapad
  await W.veckoTick(tid('2027-01-05T13:05:00Z'))
  assert.equal(lager.veckor.length, 1)
  assert.equal(lager.veckor[0].skapad, forsta)
  lager.veckor.splice(0, lager.veckor.length, ...sparat)
})

await test('veckans facit: veckor stängs, Efteranalysen skriver lärdomar och n8n får texten', async () => {
  const idag = V.newYork(Date.now()).datum
  const m = V.plusDagar(V.mandagen(idag), -21)
  const [v1, v2] = tvaVeckor()
  Object.assign(v1, { id: m, kopDag: m, nummer: V.veckonummer(m) })
  Object.assign(v2, { id: V.plusDagar(m, 7), kopDag: V.plusDagar(m, 7), nummer: V.veckonummer(V.plusDagar(m, 7)) })
  lager.veckor.unshift(v1, v2)
  yahoo.anrop = []
  await W.uppdateraVeckor(Date.now())
  assert.ok(v1.stangd && v2.stangd)
  assert.deepEqual(v1.resultat.ai.rader.map((x) => x.avgift), [0.5, 1]) // UPPAT behölls till veckan efter
  assert.deepEqual(v2.resultat.ai.rader.map((x) => x.avgift), [0.5])
  assert.equal(v1.efteranalys, undefined) // bara den senaste veckan analyseras
  assert.equal(v2.efteranalys.text, 'AI:n slog index den här veckan, mest tack vare en aktie.')
  const analys = yahoo.anrop.find((x) => x.roll === 'Efteranalysen')
  assert.ok(analys.underlag.includes('AI:n valde:\n- UPPAT (stark trend)') && analys.underlag.includes('Gamla lärdomar:\n- inga än'), analys.underlag)
  assert.equal(lager.lardomar[0].text, 'Aktier med stark trend höll bättre än de som fallit.')
  // En gång räcker
  yahoo.anrop = []
  await W.uppdateraVeckor(Date.now())
  assert.equal(yahoo.anrop.length, 0)

  const [, v] = await api('GET', 'veckan')
  assert.deepEqual(v.facit.map((x) => x.id), [v2.id, v1.id])
  assert.equal(v.totalt.veckor, 2)
  assert.equal(v.signaler.find((s) => s.id === 'trend').antal, 4)
  assert.equal(v.analys.text, v2.efteranalys.text)
  assert.equal(v.lardomar.length, 1)
  assert.deepEqual((await api('DELETE', `veckan/lardom/${v.lardomar[0].id}`))[0], 200)
  assert.deepEqual((await api('DELETE', `veckan/lardom/${v.lardomar[0].id}`))[0], 404)
  assert.equal(paDisk().lardomar.length, 0)

  // n8n: bara den dag köpet görs
  const aktuell = lager.veckor.at(-1)
  const kopDag = aktuell.kopDag
  aktuell.kopDag = V.plusDagar(idag, 1)
  let [, d] = await api('GET', 'veckan/discord')
  assert.deepEqual(d, { skicka: false, meddelanden: [] })
  aktuell.kopDag = idag
  ;[, d] = await api('GET', 'veckan/discord')
  const t = d.meddelanden.join('\n')
  assert.equal(d.skicka, true)
  assert.ok(t.includes('**🎰 Lotteri**') && t.includes('**[HOPPA](<https://www.avanza.se/sok.html>)** Hoppa Therapeutics'), t)
  assert.ok(t.includes(`vecka ${aktuell.nummer}`) && t.includes('köper vid öppning idag') && t.includes('**[UPPAT](<https://www.avanza.se/sok.html>)**') && t.includes('(2 veckor)'), t)
  aktuell.kopDag = kopDag
  lager.veckor.splice(0, 2)

  // Kvällens Discord: en pågående vecka där UPPAT köptes dyrt och gått under stop-nivån
  const dagar = A.lasChart(chart('UPPAT')).dagar
  const pagaende = { id: V.mandagen(idag), nummer: 99, kopDag: dagar.at(-2).d, index: { symbol: 'SPY', kop: { d: dagar.at(-2).d, kurs: 500 } }, kandidater: [{ symbol: 'UPPAT', namn: 'Stadig Uppåt Inc', kurs: 1, signaler: ['trend'], kop: { d: dagar.at(-2).d, kurs: dagar.at(-2).o * 1.2 } }], regler: [], ai: { val: [{ symbol: 'UPPAT' }] } }
  lager.veckor.push(pagaende)
  const [, kvall] = await api('GET', 'discord')
  const kt = kvall.meddelanden.join('\n')
  assert.ok(kt.includes('**📅 Veckans aktier, vecka 99**') && kt.includes('⛔ **UPPAT** gick under stop-nivån'), kt)
  const [, sidan] = await api('GET', 'veckan')
  assert.equal(sidan.aktuell.kandidater[0].underStopp.d, dagar.at(-2).d)
  assert.ok(Math.abs(sidan.aktuell.kandidater[0].sedanKop - (kursen('UPPAT') / (dagar.at(-2).o * 1.2) - 1) * 100) < 1e-6)
  lager.veckor.pop()
})

await test('Yahoo-kön pausar efter några hämtningar, och väntar och provar igen vid 429', async () => {
  const ko = Y.nyKo(2, { omgang: 3, paus: 150, vila: 120 })
  const start = Date.now()
  const tider = await Promise.all(Array.from({ length: 7 }, () => ko(async () => { const t = Date.now() - start; await new Promise((k) => setTimeout(k, 5)); return t })))
  assert.ok(tider.slice(0, 3).every((t) => t < 100), JSON.stringify(tider))
  assert.ok(tider.slice(3).every((t) => t >= 140), JSON.stringify(tider)) // efter tredje: paus för alla
  // 429: hela kön väntar och anropet görs en gång till. Andra fel går rakt igenom.
  let forsok = 0
  const t0 = Date.now()
  assert.equal(await ko(async () => { forsok += 1; if (forsok === 1) { const e = new Error('Yahoo svarade 429'); e.status = 429; throw e } return 'ok' }), 'ok')
  assert.ok(forsok === 2 && Date.now() - t0 >= 110)
  await assert.rejects(ko(async () => { throw new Error('Too Many Requests') }), /Too Many/) // bara en omgång till
  await assert.rejects(ko(async () => { throw new Error('trasigt') }), /trasigt/)
  const utan = Y.nyKo(1)
  await assert.rejects(utan(async () => { const e = new Error('x'); e.status = 429; throw e }), /x/) // snabbkön väntar aldrig
})

await test('veckans hämtning klarar att Yahoo säger stopp en stund', async () => {
  yahoo.anrop = []
  yahoo.trotsig = 3
  // Nya aktier som inte finns i minnet än
  const charts = await Y.hamtaFlera(['HOPPA', 'KORT', 'DODA', 'XLE'], { ttl: 1, lugnt: true })
  assert.deepEqual([...charts.keys()].sort(), ['DODA', 'HOPPA', 'KORT', 'XLE'])
  assert.equal(yahoo.trotsig, 0)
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
