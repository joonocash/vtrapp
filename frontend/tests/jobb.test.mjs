// Tester för Jobb-fliken: reglerna, Discord-texten och hela API:t.
// Kör: node frontend/tests/jobb.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import * as R from '../../backend/src/jobb/regler.js'
import * as F from '../src/jobb/format.js'

let passed = 0
const test = async (name, fn) => {
  await fn()
  passed++
  console.log('ok  ' + name)
}
const tid = (iso) => Date.parse(iso)
const tips = (x = {}) => ({ jobbId: '123', titel: 'IT-projektledare', arbetsgivare: 'Bolaget AB', yrkesroll: 'Projektledare, IT', omfattning: 'Heltid', plats: 'Sverige', ort: 'Göteborg', annons: 'Ja', lank: 'https://arbetsformedlingen.se/platsbanken/annonser/123', publicerad: '2026-12-22', sistaDag: '2027-01-18', poang: 9, status: 'tipsad', ...x })

await test('dagens datum är svenskt, inte UTC', () => {
  assert.equal(R.idag(tid('2027-01-31T23:30:00Z')), '2027-02-01')
  assert.equal(R.idag(tid('2027-07-31T22:30:00Z')), '2027-08-01')
})

await test('läser raden ur den gamla n8n-tabellen', () => {
  const j = R.lasTips(tips({ varfor: 'Roll 9/10 · Chans 6/10\nBra roll för dig.\nSaknas: fem års erfarenhet', status: 'sökt', soktDatum: '2027-01-02' }))
  assert.deepEqual([j.roll, j.chans, j.varfor, j.saknas], [9, 6, 'Bra roll för dig.', 'fem års erfarenhet'])
  assert.deepEqual([j.status, j.soktDatum], ['sokt', '2027-01-02'])
  assert.equal(R.lasTips(tips({ status: 'låg' })).status, 'bort')
  assert.equal(R.lasTips(tips({ status: 'sökt', soktDatum: '' })).status, 'tips', 'sökt utan datum går inte att rapportera')
})

await test('skräp i tips stoppas', () => {
  assert.throws(() => R.lasTips(tips({ jobbId: '../x' })), /jobbId/)
  assert.throws(() => R.lasTips(tips({ titel: ' ' })), /titel/)
  assert.equal(R.lasTips(tips({ lank: 'javascript:alert(1)' })).lank, '')
  assert.equal(R.lasTips(tips({ sistaDag: '2027-02-31' })).sistaDag, '')
})

await test('månader över årsskiftet', () => {
  assert.equal(R.flyttaManad('2027-01', -1), '2026-12')
  assert.equal(F.flyttaManad('2026-12', 1), '2027-01')
  assert.equal(R.manadsnamn('2026-12'), 'december 2026')
})

await test('hur bråttom det är', () => {
  const s = (d) => F.sista({ sistaDag: d }, '2027-01-02')
  assert.deepEqual(s('2027-01-02'), { text: 'Sista dagen idag', niva: 2 })
  assert.deepEqual(s('2027-01-03'), { text: 'Sista dagen imorgon', niva: 2 })
  assert.deepEqual(s('2027-01-08'), { text: '6 dagar kvar', niva: 1 })
  assert.equal(s('2027-01-01').text, 'Ansökan stängd')
  assert.equal(s('').text, 'Inget slutdatum')
  assert.equal(F.sista({ sistaDag: '2027-03-29' }, '2027-03-27').text, '2 dagar kvar', 'sommartid ska inte ändra dagarna')
})

await test('Discord: rapport 1–14, annars läget mot målet', () => {
  const jobb = [
    { ...R.lasTips(tips({ jobbId: '1', status: 'sökt', soktDatum: '2027-01-05' })), status: 'intervju' },
    R.lasTips(tips({ jobbId: '2', titel: 'Bra [tips]', poang: 8, sistaDag: '2027-03-01' })),
    R.lasTips(tips({ jobbId: '3', titel: 'Stängt', sistaDag: '2027-01-10' })),
  ]
  const kor = (dag, rapporter) => R.byggDiscord({ jobb, rapporter, sajt: 'http://s', nu: tid(`${dag}T07:00:00Z`) })
  const feb = kor('2027-02-01')
  assert.match(feb[0].title, /januari 2027/)
  assert.match(feb[0].description, /1 av 6/)
  assert.match(feb[1].description, /2027-01-05/, 'jobb som gått vidare till intervju räknas fortfarande')
  assert.deepEqual(kor('2027-02-10', { '2027-01': 1 }), [], 'tyst när rapporten är inskickad')
  const jan = kor('2027-01-24')[0]
  assert.match(jan.title, /1 av 6 sökta jobb i januari/)
  assert.match(jan.description, /\[Bra tips\]\(http:\/\/s\/#\/jobb\/2\)/)
  assert.doesNotMatch(jan.description, /Stängt/)
})

// ---------- API:t ----------

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jobb-'))
const PORT = 39417
const server = spawn(process.execPath, ['src/index.js'], {
  cwd: new URL('../../backend/', import.meta.url), stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, PORT, JOBB_DATA_DIR: dir, AKTIER_DATA_DIR: dir, TRAFIKLAB_API_KEY: 'x', ORS_API_KEY: 'x', GROQ_API_KEY: '', GEMINI_API_KEY: '' },
})
let logg = ''
server.stdout.on('data', (d) => { logg += d })
server.stderr.on('data', (d) => { logg += d })
const api = async (sokvag, metod = 'GET', body) => {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/jobb${sokvag}`, { method: metod, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  return { status: r.status, ...(await r.json()) }
}

try {
  for (let i = 0; ; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/health`).then((r) => r.ok, () => false)) break
    if (i > 100) throw new Error('Servern startade inte:\n' + logg)
    await new Promise((k) => setTimeout(k, 100))
  }
  const idag = R.idag()
  const igar = new Date(Date.parse(`${idag}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
  const ut = { publicerad: igar, sistaDag: '2099-01-01' }

  await test('n8n skickar ett tips, och skickar det igen', async () => {
    const a = await api('/tips', 'POST', tips({ ...ut, n8nUrl: 'http://192.168.0.200:30109/', annonstext: 'Hela annonsen' }))
    assert.deepEqual([a.status, a.ny, a.jobb.status], [201, true, 'tips'])
    await api('/123', 'PATCH', { status: 'sokt' })
    const b = await api('/tips', 'POST', tips({ ...ut, poang: 2, status: 'bortvald' }))
    assert.deepEqual([b.ny, b.jobb.status, b.jobb.poang], [false, 'sokt', 9], 'det man gjort själv skrivs aldrig över')
    const alla = await api('')
    assert.equal(alla.n8n, 'http://192.168.0.200:30109')
    assert.equal('annonstext' in alla.jobb[0], false)
    const k = await api('/kanda')
    assert.deepEqual(k.idn, ['123'])
    assert.deepEqual(k.nycklar, ['bolagetab|itprojektledare'])
  })

  await test('sökt idag, rätta datumet, ångra', async () => {
    assert.equal((await api('/123')).jobb.soktDatum, idag)
    assert.equal((await api('/123', 'PATCH', { soktDatum: igar })).jobb.soktDatum, igar)
    assert.match((await api('/123', 'PATCH', { soktDatum: '2099-01-01' })).error, /framtiden/)
    assert.match((await api('/123', 'PATCH', { soktDatum: '2020-01-01' })).error, /kom ut först/)
    const iv = await api('/123', 'PATCH', { status: 'intervju' })
    assert.equal(iv.jobb.soktDatum, igar, 'datumet följer med till intervju')
    const sv = await api('/123', 'PATCH', { status: 'svar', svar: 'ja' })
    assert.deepEqual(sv.fore, { status: 'intervju', soktDatum: igar, svar: null })
    const ang = await api('/123', 'PATCH', sv.fore)
    assert.deepEqual([ang.jobb.status, ang.jobb.soktDatum, ang.jobb.svar], ['intervju', igar, null])
    assert.equal((await api('/123', 'PATCH', { status: 'tips' })).jobb.soktDatum, '')
    assert.equal((await api('/123', 'PATCH', { status: 'hej' })).status, 400)
  })

  await test('brevet från n8n och egna ändringar', async () => {
    assert.equal((await api('/123/brev', 'PUT', { brev: 'Hej!', annonstext: 'Längre annons' })).ok, true)
    assert.equal((await api('/123/brev', 'PUT', { brev: ' ' })).status, 400)
    assert.equal((await api('/999/brev', 'PUT', { brev: 'x' })).status, 404)
    await api('/123', 'PATCH', { brev: 'Hej igen!', anteckning: 'Ring på måndag' })
    const { jobb } = await api('/123')
    assert.deepEqual([jobb.brev, jobb.anteckning, jobb.annonstext], ['Hej igen!', 'Ring på måndag', 'Längre annons'])
  })

  await test('eget jobb: lägg till, rätta och ta bort', async () => {
    const a = await api('', 'POST', { yrkesroll: 'Scrum master', arbetsgivare: 'Eget AB', omfattning: 'Deltid', plats: 'Sverige', ort: 'Borås', annons: 'Nej', lank: '', soktDatum: igar })
    assert.deepEqual([a.status, a.jobb.titel, a.jobb.status, a.jobb.egen, a.jobb.poang], [201, 'Scrum master', 'sokt', true, null])
    assert.match((await api('', 'POST', { yrkesroll: 'x' })).error, /Arbetsgivaren saknas/)
    assert.match((await api(`/${a.jobb.id}`, 'PATCH', { lank: 'hej' })).error, /https/)
    assert.equal((await api('/123', 'DELETE')).status, 400)
    assert.equal((await api(`/${a.jobb.id}`, 'DELETE')).ok, true)
  })

  await test('bocka av rapporten', async () => {
    assert.ok((await api('/rapport/2026-12', 'PUT', { skickad: true })).rapporter['2026-12'])
    assert.deepEqual((await api('/rapport/2026-12', 'PUT', { skickad: false })).rapporter, {})
    assert.equal((await api('/rapport/2026-13', 'PUT', { skickad: true })).status, 400)
    assert.ok(Array.isArray((await api('/discord?sajt=http://s')).rutor))
  })

  await test('allt ligger kvar på disk', () => {
    const fil = JSON.parse(fs.readFileSync(path.join(dir, 'jobb.json'), 'utf8'))
    assert.equal(fil.jobb.length, 1)
    assert.equal(fil.jobb[0].brev, 'Hej igen!')
  })
} finally {
  server.kill()
  fs.rmSync(dir, { recursive: true, force: true })
}

console.log(`\n${passed} tester gick igenom`)
