// Veckans aktier. En gång i veckan, före öppning första handelsdagen:
//
//   1. Skannern letar efter aktier som brukar röra sig under en vecka: rapport i veckan,
//      kraftigt ökad volym, ett fall som kan studsa, och stark trend.
//   2. Börsläget avgör hur många som köps: fem, tre eller en. AI-panelen granskar de åtta
//      bästa, och Veckochefen väljer. Branschen och förhandeln följer med som upplysning.
//   3. AI:n låtsasköper sina val vid öppning och säljer vid öppning en vecka senare.
//      Reglernas bästa, utan AI, köps på samma sätt. Båda jämförs med S&P 500, och AI:ns val
//      räknas också med stop-loss på −8 %.
//   4. När veckan är slut skriver Efteranalysen vad den lärde sig. En lärdom måste stämma
//      flera veckor innan Veckochefen får se den, för en enda vecka är mest slump.
//
// Inget köps på riktigt. Du köper själv via Avanza om du vill.

import { avanzaFalt } from './analys.js';
import { lager, spara } from './lager.js';
import { EGEN_LISTA, hamtaBolag, hamtaFlera, hamtaForhandel, hamtaKvartalsslut, hamtaLista } from './yahoo.js';
import { aiPa, fraga } from './ai.js';
import { panel } from './ko.js';
import { kassaManader, slutsats } from './panel.js';
import { kollaRapport } from './sec.js';
import {
  aiLista, ANTAL_LOTTERI, rapportStammer, STOPP_LOTTERI, ANTAL_PANEL, ANTAL_SPARA, lasRapportdagar, lotteriPoang, lotteriSignaler, lotteriVarfor, rapportHopp, rapportRorelser, STOR, uppskattaRapportdagar, analysUnderlag, borslage, branschFor, chefUnderlag, SEKTORFONDER, stoppUtfall, VIX, EFTERANALYSEN, forsokStanga, forstaKopdag, fyllPriser, INDEX,
  LAGE, mandagen, newYork, nyVecka, OPPNAR, plusDagar, procent, rapportIVeckan, lasRapporter, SIGNALER, signalStatistik, signalText, text, uppdateraLardomar,
  valjAi, veckoSignaler, veckonummer, VECKOCHEFEN,
} from './veckoregler.js';

// ---------- veckans val ----------

const NASDAQ = () => process.env.AKTIER_NASDAQ_URL || 'https://api.nasdaq.com';
const LISTOR = [
  'most_actives', 'day_gainers', 'day_losers', 'growth_technology_stocks', 'undervalued_growth_stocks', 'small_cap_gainers',
  'most_shorted_stocks', 'aggressive_small_caps', 'undervalued_large_caps',
];

// Nasdaqs sida vill att det ser ut som en webbläsare
async function nasdaqJson(sokvag) {
  const r = await fetch(`${NASDAQ()}${sokvag}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9',
      Origin: 'https://www.nasdaq.com',
      Referer: 'https://www.nasdaq.com/',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`Nasdaq svarade ${r.status}`);
  return r.json();
}

const nasdaqDag = async (datum) => lasRapporter(await nasdaqJson(`/api/calendar/earnings?date=${datum}`), datum);

// Högst `antal` åt gången, med en liten paus emellan, så att Nasdaq inte får hundra frågor samtidigt
const NASDAQ_PAUS = () => Number(process.env.AKTIER_NASDAQ_PAUS_MS) || 1000;
async function iOmgangar(lista, antal, fn) {
  const ut = [];
  for (let i = 0; i < lista.length; i += antal) {
    if (i) await new Promise((klar) => setTimeout(klar, NASDAQ_PAUS()));
    ut.push(...await Promise.allSettled(lista.slice(i, i + antal).map(fn)));
  }
  return ut;
}

// Hur mycket aktien brukar röra sig på rapporterna. Rapportdagarna kommer från Nasdaq, och
// annars uppskattas de från när Yahoo säger att kvartalen slutade. Sparas några dagar.
const hoppMinne = new Map(); // symbol -> { tid, ttl, varde }
async function hamtaHopp(symbol, c) {
  const m = hoppMinne.get(symbol);
  if (m && Date.now() - m.tid < m.ttl) return m.varde;
  let varde = null;
  try {
    varde = rapportHopp(rapportRorelser(c, lasRapportdagar(await nasdaqJson(`/api/company/${encodeURIComponent(symbol)}/earnings-surprise`))));
  } catch (err) {
    console.warn(`[aktier] Nasdaqs rapporthistorik för ${symbol}:`, err.message);
  }
  if (!varde) {
    try {
      varde = rapportHopp(rapportRorelser(c, uppskattaRapportdagar(c, await hamtaKvartalsslut(symbol)), { exakt: true }), true);
    } catch {
      varde = null;
    }
  }
  if (hoppMinne.size > 500) hoppMinne.clear();
  hoppMinne.set(symbol, { tid: Date.now(), ttl: varde ? 3 * 86_400_000 : 3600_000, varde });
  return varde;
}

// Veckans rapporter. Går Nasdaq inte att nå frågas Yahoo om de stora bolagen i stället.
async function veckansRapporter(id, kopDag) {
  try {
    const dagar = await Promise.all([0, 1, 2, 3, 4].map((i) => nasdaqDag(plusDagar(id, i))));
    const alla = dagar.flat().filter((r) => rapportIVeckan(r, id, kopDag) && r.borsvarde >= 300e6).sort((a, b) => b.borsvarde - a.borsvarde);
    // De stora får rapportsignalen. De mindre, värda 300 miljoner till 2 miljarder, går bara till Lotteri.
    const valda = [...alla.filter((r) => r.borsvarde >= STOR).slice(0, 80), ...alla.filter((r) => r.borsvarde < STOR).slice(0, 60)];
    return { kalla: 'Nasdaq', rapporter: new Map(valda.map((r) => [r.symbol, r])) };
  } catch (err) {
    console.warn('[aktier] Nasdaqs rapportkalender gick inte att nå, frågar Yahoo:', err.message);
    const symboler = [...new Set([...EGEN_LISTA, ...lager.foljer])];
    const svar = await Promise.allSettled(symboler.map((s) => hamtaBolag(s, { lugnt: true })));
    const ut = new Map();
    svar.forEach((x, i) => {
      if (x.status !== 'fulfilled' || !x.value.rapport) return;
      const r = { symbol: symboler[i], datum: newYork(x.value.rapport).datum, tid: null, borsvarde: x.value.borsvarde ?? null };
      if (rapportIVeckan(r, id, kopDag)) ut.set(r.symbol, r);
    });
    return { kalla: ut.size || svar.some((x) => x.status === 'fulfilled') ? 'Yahoo' : null, rapporter: ut };
  }
}

function panelKortet(symbol) {
  const p = lager.panel[symbol];
  if (!p) return null;
  return {
    tid: p.tid,
    veckor: p.veckor.omdome,
    lang: p.lang.omdome,
    bast: slutsats(p),
    text: p.veckor.text,
    emot: p.rapporter.find((r) => r.id === 'skeptiker')?.text || '',
    sparrar: (p.sparrar || []).slice(0, 3),
  };
}

let korning = null; // { id, steg, start, lofte } medan veckans val görs
let senasteFel = null;
export const veckanPagar = () => (korning ? { id: korning.id, steg: korning.steg, start: korning.start } : null);
export const veckanFel = () => senasteFel;
export const vantaPaVeckan = () => korning?.lofte.catch(() => {});

export class VeckanFel extends Error {
  constructor(text, status) {
    super(text);
    this.status = status;
  }
}

// Startar veckans val och ger löftet om veckan. Görs om bara om igen = true och inget
// låtsasköp är gjort än.
export function korVeckan({ nuMs = Date.now(), igen = false } = {}) {
  const { id } = nyVecka(nuMs);
  const finns = lager.veckor.find((v) => v.id === id);
  if (finns?.index.kop) return Promise.reject(new VeckanFel('Veckans låtsasköp är redan gjorda, så valet går inte att göra om. Nästa val görs på måndag.', 409));
  if (korning) return korning.lofte;
  if (finns && !igen) return Promise.resolve(finns);
  const start = Date.now();
  korning = { id, steg: 'Letar efter aktier', start };
  senasteFel = null;
  const lofte = gorVeckan(id, nuMs, (steg) => { korning.steg = steg; })
    .catch((err) => {
      console.warn('[aktier] veckans val:', err.message);
      senasteFel = { id, text: err.message, tid: Date.now() };
      throw err;
    })
    .finally(() => { korning = null; });
  korning.lofte = lofte;
  lofte.catch(() => {});
  return lofte;
}

async function gorVeckan(id, nuMs, steg) {
  const startReal = Date.now();
  const borjan = nyVecka(nuMs).kopDag;
  const { kalla, rapporter } = await veckansRapporter(id, borjan);

  const listor = await Promise.allSettled(LISTOR.map((l) => hamtaLista(l)));
  const franListor = [...new Set(listor.flatMap((r) => (r.status === 'fulfilled' ? r.value.map((q) => q.symbol) : [])))].slice(0, 160);
  const symboler = [...new Set([...rapporter.keys(), ...lager.foljer, ...lager.innehav.map((x) => x.symbol), ...EGEN_LISTA, ...franListor])].filter((s) => s !== INDEX);
  steg(`Hämtar kurser för ${symboler.length} aktier`);
  const charts = await hamtaFlera([INDEX, VIX, ...SEKTORFONDER, ...symboler], { ttl: 15 * 60_000, lugnt: true });
  if (charts.size < 2) throw new Error('Yahoo svarar inte just nu. Prova igen om en stund.');
  const spy = charts.get(INDEX);
  const lage = borslage(spy, charts.get(VIX), nuMs);
  const max = lage?.max ?? LAGE.gron.max;

  // Rapportsignalen bara för stora bolag, eller när storleken inte är känd (Yahoos reserv)
  const storRapport = (r) => (r && (r.borsvarde == null || r.borsvarde >= STOR) ? r : null);
  const rader = [...charts].filter(([s, c]) => s !== INDEX && c.typ === 'EQUITY')
    .map(([symbol, c]) => ({ symbol, c, r: veckoSignaler(c, nuMs, storRapport(rapporter.get(symbol))) }));

  // Nasdaqs kalender kan ha fel datum. Rapporten räknas bara om Yahoo är överens, eller inte
  // vet något. Kollas för de aktier som kan bli kandidater eller hamna i Lotteriet.
  steg('Kollar rapportdatumen mot Yahoo');
  const kanBli = rader.filter((x) => rapporter.has(x.symbol) && !x.r.bedomning.uteslut).sort((a, b) => b.r.poang - a.r.poang).slice(0, 80);
  const yahooDatum = await Promise.allSettled(kanBli.map((x) => hamtaBolag(x.symbol, { lugnt: true })));
  const rapportTvivel = [];
  kanBli.forEach((x, i) => {
    const y = yahooDatum[i].status === 'fulfilled' ? yahooDatum[i].value.rapport : null;
    const r = rapporter.get(x.symbol);
    if (rapportStammer(r.datum, y)) return;
    rapportTvivel.push({ symbol: x.symbol, nasdaq: r.datum, yahoo: newYork(y).datum });
    rapporter.delete(x.symbol);
    x.r = veckoSignaler(x.c, nuMs, null);
  });
  const rapportFor = (symbol) => (rapporter.get(symbol) ? { datum: rapporter.get(symbol).datum, tid: rapporter.get(symbol).tid } : null);
  const kandidat = ({ symbol, c, r }) => ({
    symbol, namn: c.namn, valuta: c.valuta, kurs: r.tal.kurs, signaler: r.signaler, poang: r.poang, bedomPoang: r.bedomning.poang,
    rorelse5: r.rorelse5, chock: r.chock, rapport: rapportFor(symbol),
  });
  const alla = rader.filter((x) => x.r.signaler.length).map(kandidat).sort((a, b) => b.poang - a.poang).slice(0, ANTAL_SPARA + 10);

  // Branschen: sektorns fond mot S&P 500 senaste månaden. Ett plus för starka, en upplysning för svaga.
  steg('Kollar branscherna');
  const bolag = await Promise.allSettled(alla.map((k) => hamtaBolag(k.symbol, { lugnt: true })));
  alla.forEach((k, i) => {
    const b = bolag[i].status === 'fulfilled' ? branschFor(bolag[i].value.sektor, charts, spy, nuMs) : null;
    if (!b) return;
    k.bransch = b;
    if (b.lage === 'stark') {
      k.signaler.push('bransch');
      k.poang = Math.round((k.poang + SIGNALER.bransch.vikt) * 10) / 10;
    }
  });
  const kandidater = alla.sort((a, b) => b.poang - a.poang).slice(0, ANTAL_SPARA);
  const bolagFor = new Map(alla.map((k, i) => [k.symbol, bolag[i].status === 'fulfilled' ? bolag[i].value : null]));

  // Lotteriets pott: allt som inte sållas bort, har rapport i veckan eller ökande volym
  const pott = rader
    .filter((x) => !x.r.bedomning.uteslut && !x.r.bedomning.het && (rapporter.has(x.symbol) || x.r.chock >= 1.5))
    .sort((a, b) => (rapporter.has(b.symbol) - rapporter.has(a.symbol)) || (b.r.chock ?? 0) - (a.r.chock ?? 0))
    .slice(0, 40);

  // Hur mycket de brukar röra sig på rapporterna: till Veckochefen och Lotteriet
  steg('Kollar hur aktierna brukar röra sig på rapporter');
  const medRapport = [...new Set([...kandidater.filter((k) => k.signaler.includes('rapport')), ...pott.filter((x) => rapporter.has(x.symbol))].map((x) => x.symbol))];
  const hopp = new Map();
  (await iOmgangar(medRapport, 4, (sym) => hamtaHopp(sym, charts.get(sym)))).forEach((x, i) => { if (x.status === 'fulfilled' && x.value) hopp.set(medRapport[i], x.value); });
  for (const k of kandidater) if (hopp.has(k.symbol)) k.hopp = hopp.get(k.symbol);

  const forra = lager.veckor.find((v) => v.id === plusDagar(id, -7));
  const agda = aiLista(forra);
  const granskade = kandidater.slice(0, ANTAL_PANEL);
  // Börsläget sätter taket, för reglerna också. Reglerna hoppar över bolag med hårda spärrar.
  const regler = [];
  const reglerBortvalda = [];
  for (const k of kandidater) {
    if (regler.length >= max) break;
    const skal = await hardStopp(k.symbol, bolagFor.get(k.symbol));
    if (skal) reglerBortvalda.push({ symbol: k.symbol, varfor: skal });
    else regler.push(k.symbol);
  }
  let ai = null;

  if (aiPa() && granskade.length) {
    for (const [i, k] of granskade.entries()) {
      steg(`AI-panelen granskar ${k.symbol} (${i + 1} av ${granskade.length})`);
      try {
        await panel(k.symbol, { nyareAn: nuMs - 12 * 3600_000 });
        k.panel = panelKortet(k.symbol);
      } catch (err) {
        k.panelFel = err.message;
      }
    }
    const behoriga = granskade.filter((k) => k.panel && k.panel.veckor !== 'avsta');
    // Har den redan rört sig i förhandeln? Finns bara vardagar före öppning.
    const forhandel = await Promise.allSettled(behoriga.map((k) => hamtaForhandel(k.symbol)));
    behoriga.forEach((k, i) => { if (forhandel[i].status === 'fulfilled' && forhandel[i].value) k.forhandel = forhandel[i].value; });
    steg('Veckochefen väljer');
    try {
      if (!behoriga.length) throw new Error(granskade.some((k) => k.panel) ? 'Panelen sa nej till alla' : 'Panelen kunde inte granska någon aktie');
      const { svar, av } = await fraga({
        niva: 'stor', system: VECKOCHEFEN, underlag: chefUnderlag({
          id, kopDag: borjan, granskade: behoriga, agda, lardomar: lager.lardomar, statistik: signalStatistik(lager.veckor), lage, max,
        }),
        max: 2200,
        tank: 'medium',
      });
      ai = { ...valjAi(svar, behoriga, max), av };
    } catch (err) {
      // Reglerna väljer bland dem panelen inte sagt nej till
      ai = { val: behoriga.slice(0, max).map((k) => ({ symbol: k.symbol, varfor: '', risk: '' })), inte: [], text: '', reserv: true, fel: err.message };
    }
  } else {
    ai = { val: regler.map((symbol) => ({ symbol, varfor: '', risk: '' })), inte: [], text: '', reserv: true, fel: aiPa() ? 'Inga aktier hade någon signal' : 'AI:n är inte påslagen (GROQ_API_KEY saknas)' };
  }

  steg('Lotteriet väljer chansbollar');
  const lotteri = await valjLotteri({ pott, rapporter, hopp, kandidater, kandidat, rapportFor, ai, antal: Math.min(ANTAL_LOTTERI, max) });

  // Tog det så lång tid att börsen hann öppna köps det nästa dag
  let kopDag = forstaKopdag(nuMs + (Date.now() - startReal));
  if (kopDag < id) kopDag = id;
  const vecka = {
    id, nummer: veckonummer(id), skapad: Date.now(), kopDag, kalender: kalla, borslage: lage,
    index: { symbol: INDEX }, kandidater, regler, reglerBortvalda, ai, lotteri, rapportTvivel,
  };
  // Någon kan ha hunnit köpa (dubbelklick, timern): skriv aldrig över en vecka som köpts
  const i = lager.veckor.findIndex((v) => v.id === id);
  if (i >= 0 && lager.veckor[i].index.kop) throw new VeckanFel('Veckans låtsasköp är redan gjorda.', 409);
  if (i >= 0) lager.veckor[i] = vecka;
  else lager.veckor.push(vecka);
  lager.veckor.sort((a, b) => a.id.localeCompare(b.id));
  if (lager.veckor.length > 104) lager.veckor.splice(0, lager.veckor.length - 104); // två år
  spara();
  console.log(`[aktier] veckans val för vecka ${vecka.nummer}: ${ai.val.map((x) => x.symbol).join(', ') || 'inga'}${ai.reserv ? ' (reglerna valde)' : ''}`);
  return vecka;
}

// Samma hårda spärrar som panelen, men utan AI: kassan räcker under ett år, eller bolaget
// varnar själv för konkurs hos SEC. Ger skälet, eller null. Går SEC inte att nå får den vara med.
async function hardStopp(symbol, b) {
  const manader = kassaManader(b);
  if (manader != null && manader < 12) return `Kassan räcker bara ungefär ${Math.round(manader)} månader`;
  if (!(b?.netto > 0 && b?.kassaflode > 0)) {
    const sec = await kollaRapport(symbol).catch(() => null);
    if (sec?.citat) return 'Bolaget skriver själv att det är osäkert om det kan leva vidare';
  }
  return null;
}

// Lotteriet: reglerna väljer chansbollar, utan AI, och med samma hårda spärrar.
async function valjLotteri({ pott, rapporter, hopp, kandidater, kandidat, rapportFor, ai, antal }) {
  const aiVal = new Set(aiLista({ ai }));
  const bolag = await Promise.allSettled(pott.map((x) => hamtaBolag(x.symbol, { lugnt: true })));
  const forslag = pott.flatMap((x, i) => {
    const b = bolag[i].status === 'fulfilled' ? bolag[i].value : null;
    const data = {
      rapport: rapportFor(x.symbol), hopp: hopp.get(x.symbol), blankat: b?.blankat ?? null, chock: x.r.chock, rorelse5: x.r.rorelse5,
      borsvarde: b?.borsvarde ?? rapporter.get(x.symbol)?.borsvarde ?? null, uteslut: x.r.bedomning.uteslut, het: x.r.bedomning.het,
    };
    const signaler = lotteriSignaler(data);
    return signaler.length && !aiVal.has(x.symbol) ? [{ x, b, data, signaler, poang: lotteriPoang(data, signaler) }] : [];
  }).sort((a, b) => b.poang - a.poang);

  const val = [];
  const bortvalda = [];
  for (const f of forslag) {
    if (val.length >= antal) break;
    // Redan rusat i förhandeln? Då är chansen till stor del redan tagen.
    const fh = await hamtaForhandel(f.x.symbol).catch(() => null);
    if (fh?.procent >= 8) {
      bortvalda.push({ symbol: f.x.symbol, varfor: `Har redan gått +${fh.procent.toFixed(1).replace('.', ',')} % i förhandeln` });
      continue;
    }
    const skal = await hardStopp(f.x.symbol, f.b);
    if (skal) bortvalda.push({ symbol: f.x.symbol, varfor: skal });
    else val.push(f);
  }

  const fh = await Promise.allSettled(val.map((f) => hamtaForhandel(f.x.symbol)));
  return {
    antal,
    val: val.map((f, i) => {
      let k = kandidater.find((y) => y.symbol === f.x.symbol);
      if (!k) {
        k = { ...kandidat(f.x), ...(f.data.hopp && { hopp: f.data.hopp }) };
        kandidater.push(k);
      }
      if (fh[i].status === 'fulfilled' && fh[i].value) k.forhandel = fh[i].value;
      k.lotteri = { signaler: f.signaler, poang: f.poang };
      return { symbol: f.x.symbol, signaler: f.signaler, poang: f.poang, varfor: lotteriVarfor(f.data, f.signaler) };
    }),
    bortvalda,
  };
}

// ---------- timern ----------

async function efteranalys(vecka) {
  const statistik = signalStatistik(lager.veckor);
  try {
    const { svar, av } = await fraga({ niva: 'stor', system: EFTERANALYSEN, underlag: analysUnderlag(vecka, statistik, lager.lardomar), max: 1800, tank: 'medium' });
    const { lardomar, nya } = uppdateraLardomar(lager.lardomar, svar, vecka.id);
    lager.lardomar = lardomar;
    vecka.efteranalys = { text: text(svar?.text), av, tid: Date.now(), nya };
  } catch (err) {
    vecka.efteranalys = { fel: err.message, forsok: (vecka.efteranalys?.forsok || 0) + 1 };
  }
  spara();
}

// Fyller i köp och sälj, stänger veckor och låter Efteranalysen skriva lärdomar.
export async function uppdateraVeckor(nuMs = Date.now()) {
  const n = newYork(nuMs);
  // Har börsen öppnat den dagen? Annars finns ingen öppningskurs att hämta än.
  const oppnat = (d) => d < n.datum || (d === n.datum && n.minut >= OPPNAR + 5);
  const behover = lager.veckor.filter((v) => !v.stangd && ((!v.index.kop && oppnat(v.kopDag)) || (v.index.kop && oppnat(plusDagar(v.id, 7)))));
  if (behover.length) {
    const symboler = [...new Set(behover.flatMap((v) => [INDEX, ...v.kandidater.map((k) => k.symbol)]))];
    const charts = await hamtaFlera(symboler, { ttl: 10 * 60_000, lugnt: true });
    let andrat = false;
    for (const v of behover) andrat = fyllPriser(v, charts, nuMs) || andrat;
    for (const v of behover) andrat = forsokStanga(v, lager.veckor, nuMs) || andrat;
    if (andrat) spara();
  }
  // Bara den senaste stängda veckan, och högst tre försök
  const sista = lager.veckor.filter((v) => v.stangd).at(-1);
  if (sista && aiPa() && (!sista.efteranalys || (sista.efteranalys.fel && sista.efteranalys.forsok < 3))) await efteranalys(sista);
}

// Var femte minut. Veckans val görs måndag till onsdag från klockan 7 i New York (13 i Sverige),
// om det saknas. Då hinner panelen bli klar långt innan n8n frågar och börsen öppnar.
export async function veckoTick(nuMs = Date.now()) {
  const n = newYork(nuMs);
  const { id } = nyVecka(nuMs);
  if (n.veckodag <= 3 && n.minut >= 7 * 60 && id === mandagen(n.datum) && !korning && !lager.veckor.some((v) => v.id === id)) {
    await korVeckan({ nuMs }).catch(() => {});
  }
  await uppdateraVeckor(nuMs);
}

export function startaVeckan() {
  let tickar = false;
  const tick = async () => {
    if (tickar) return;
    tickar = true;
    try {
      await veckoTick();
    } catch (err) {
      console.warn('[aktier] veckans timer:', err.message);
    } finally {
      tickar = false;
    }
  };
  setTimeout(tick, 30_000).unref();
  setInterval(tick, 5 * 60_000).unref();
}

// ---------- till sidan ----------

// Det sidan behöver om en aktie i veckan
// charts: för veckor som pågår, så att sidan kan visa om aktien gått under stop-nivån
export function visaKandidat(k, agda, charts = null) {
  const namn = (s) => {
    if (s === 'rapport' && k.rapport) return signalText({ ...k, signaler: ['rapport'] }).replace(/^r/, 'R');
    if (s === 'bransch' && k.bransch) return `Stark bransch: ${k.bransch.namn.toLowerCase()}`;
    return SIGNALER[s].namn;
  };
  return {
    ...k,
    ...avanzaFalt(k.symbol, lager.avanza, k.namn),
    signaler: k.signaler.map((s) => ({ id: s, namn: namn(s) })),
    underStopp: charts && k.kop && !k.salj ? stoppUtfall(charts.get(k.symbol), k.kop) : k.stopp || null,
    // Hur den gått sedan låtsasköpet, medan veckan pågår
    sedanKop: charts && k.kop && !k.salj && charts.get(k.symbol) ? (charts.get(k.symbol).kurs / k.kop.kurs - 1) * 100 : null,
    ...(k.lotteri && { underStoppLotteri: charts && k.kop && !k.salj ? stoppUtfall(charts.get(k.symbol), k.kop, null, STOPP_LOTTERI) : k.stoppLotteri || null }),
    procent: procent(k),
    ager: agda.has(k.symbol),
  };
}
