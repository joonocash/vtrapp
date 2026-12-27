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
import { EGEN_LISTA, hamtaBolag, hamtaFlera, hamtaForhandel, hamtaLista } from './yahoo.js';
import { aiPa, fraga } from './ai.js';
import { panel } from './ko.js';
import { slutsats } from './panel.js';
import {
  aiLista, ANTAL_PANEL, ANTAL_SPARA, analysUnderlag, borslage, branschFor, chefUnderlag, SEKTORFONDER, stoppUtfall, VIX, EFTERANALYSEN, forsokStanga, forstaKopdag, fyllPriser, INDEX,
  LAGE, mandagen, newYork, nyVecka, OPPNAR, plusDagar, procent, rapportIVeckan, lasRapporter, SIGNALER, signalStatistik, signalText, text, uppdateraLardomar,
  valjAi, veckoSignaler, veckonummer, VECKOCHEFEN,
} from './veckoregler.js';

// ---------- veckans val ----------

const NASDAQ = () => process.env.AKTIER_NASDAQ_URL || 'https://api.nasdaq.com';
const LISTOR = ['most_actives', 'day_gainers', 'day_losers', 'growth_technology_stocks', 'undervalued_growth_stocks', 'small_cap_gainers'];

// Nasdaqs sida vill att det ser ut som en webbläsare
async function nasdaqDag(datum) {
  const r = await fetch(`${NASDAQ()}/api/calendar/earnings?date=${datum}`, {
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
  return lasRapporter(await r.json(), datum);
}

// Veckans rapporter. Går Nasdaq inte att nå frågas Yahoo om de stora bolagen i stället.
async function veckansRapporter(id, kopDag) {
  try {
    const dagar = await Promise.all([0, 1, 2, 3, 4].map((i) => nasdaqDag(plusDagar(id, i))));
    const alla = dagar.flat().filter((r) => rapportIVeckan(r, id, kopDag) && r.borsvarde >= 2e9);
    return { kalla: 'Nasdaq', rapporter: new Map(alla.sort((a, b) => b.borsvarde - a.borsvarde).slice(0, 80).map((r) => [r.symbol, r])) };
  } catch (err) {
    console.warn('[aktier] Nasdaqs rapportkalender gick inte att nå, frågar Yahoo:', err.message);
    const symboler = [...new Set([...EGEN_LISTA, ...lager.foljer])];
    const svar = await Promise.allSettled(symboler.map((s) => hamtaBolag(s)));
    const ut = new Map();
    svar.forEach((x, i) => {
      if (x.status !== 'fulfilled' || !x.value.rapport) return;
      const r = { symbol: symboler[i], datum: newYork(x.value.rapport).datum, tid: null };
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
  const franListor = [...new Set(listor.flatMap((r) => (r.status === 'fulfilled' ? r.value.map((q) => q.symbol) : [])))].slice(0, 120);
  const symboler = [...new Set([...rapporter.keys(), ...lager.foljer, ...lager.innehav.map((x) => x.symbol), ...EGEN_LISTA, ...franListor])].filter((s) => s !== INDEX);
  steg(`Hämtar kurser för ${symboler.length} aktier`);
  const charts = await hamtaFlera([INDEX, VIX, ...SEKTORFONDER, ...symboler], { ttl: 15 * 60_000, lugnt: true });
  if (charts.size < 2) throw new Error('Yahoo svarar inte just nu. Prova igen om en stund.');
  const spy = charts.get(INDEX);
  const lage = borslage(spy, charts.get(VIX), nuMs);
  const max = lage?.max ?? LAGE.gron.max;

  const alla = [...charts].filter(([s, c]) => s !== INDEX && c.typ === 'EQUITY').flatMap(([symbol, c]) => {
    const r = veckoSignaler(c, nuMs, rapporter.get(symbol));
    if (!r.signaler.length) return [];
    return [{
      symbol, namn: c.namn, valuta: c.valuta, kurs: r.tal.kurs, signaler: r.signaler, poang: r.poang, bedomPoang: r.bedomning.poang,
      rorelse5: r.rorelse5, chock: r.chock, rapport: rapporter.get(symbol) ? { datum: rapporter.get(symbol).datum, tid: rapporter.get(symbol).tid } : null,
    }];
  }).sort((a, b) => b.poang - a.poang).slice(0, ANTAL_SPARA + 10);

  // Branschen: sektorns fond mot S&P 500 senaste månaden. Ett plus för starka, en upplysning för svaga.
  steg('Kollar branscherna');
  const bolag = await Promise.allSettled(alla.map((k) => hamtaBolag(k.symbol)));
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

  const forra = lager.veckor.find((v) => v.id === plusDagar(id, -7));
  const agda = aiLista(forra);
  const granskade = kandidater.slice(0, ANTAL_PANEL);
  // Börsläget sätter taket, för reglerna också
  const regler = kandidater.slice(0, max).map((k) => k.symbol);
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
      ai = { ...valjAi(svar, behoriga.map((k) => k.symbol), max), av };
    } catch (err) {
      // Reglerna väljer bland dem panelen inte sagt nej till
      ai = { val: behoriga.slice(0, max).map((k) => ({ symbol: k.symbol, varfor: '', risk: '' })), inte: [], text: '', reserv: true, fel: err.message };
    }
  } else {
    ai = { val: regler.map((symbol) => ({ symbol, varfor: '', risk: '' })), inte: [], text: '', reserv: true, fel: aiPa() ? 'Inga aktier hade någon signal' : 'AI:n är inte påslagen (GROQ_API_KEY saknas)' };
  }

  // Tog det så lång tid att börsen hann öppna köps det nästa dag
  let kopDag = forstaKopdag(nuMs + (Date.now() - startReal));
  if (kopDag < id) kopDag = id;
  const vecka = {
    id, nummer: veckonummer(id), skapad: Date.now(), kopDag, kalender: kalla, borslage: lage,
    index: { symbol: INDEX }, kandidater, regler, ai,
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
    procent: procent(k),
    ager: agda.has(k.symbol),
  };
}
