// Hämtar kurser, nyheter och USA-listor från Yahoo Finance.
//
// Yahoos API är inofficiellt och kan ändras. Därför:
//   kurser     samma adress som n8n-flödet redan använder, inget extra krävs
//   listor     biblioteket yahoo-finance2 (klarar Yahoos cookie- och samtyckessida).
//              Laddas först när det behövs, så att resten av sajten aldrig går ner av det.
//              Går det inte används vår egen lista med stora USA-bolag.

import { lasChart, lasKvartal } from './analys.js';

const BASER = process.env.AKTIER_YAHOO_URL
  ? [process.env.AKTIER_YAHOO_URL]
  : ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const TIMEOUT_MS = 12000;

// Stora, välhandlade USA-bolag. Används alltid som komplement till Yahoos listor,
// så att även aktier som stiger lugnt och stadigt kommer med.
export const EGEN_LISTA = (
  'AAPL MSFT NVDA AMZN GOOGL META AVGO TSLA AMD NFLX CRM ORCL ADBE NOW PANW CRWD SNOW PLTR SHOP UBER ABNB COIN ' +
  'HOOD SOFI MU ARM MRVL ANET QCOM LRCX AMAT KLAC INTC DDOG NET ZS RKLB IONQ CAT DE GE GEV VST CEG FSLR LLY ISRG ' +
  'VRTX REGN MRNA JPM GS V MA AXP WMT COST HD MCD KO'
).split(' ');

const sov = (ms) => new Promise((klar) => setTimeout(klar, ms));
const ms = (namn, standard) => Number(process.env[namn]) || standard;

// Säger Yahoo "för många frågor" (429)?
const forMycket = (err) => err?.status === 429 || /\b429\b|too many requests/i.test(err?.message || '');

// Högst `max` anrop åt gången. Skannern har en egen kö, så att dina egna aktier
// inte behöver vänta på att hundra andra ska hämtas.
// omgang + paus: efter så många anrop pausar kön en stund, så att Yahoo inte tröttnar.
// Säger Yahoo ändå stopp väntar hela kön längre (vila) och anropet görs en gång till.
export function nyKo(max, { omgang = 0, paus = 0, vila = 0 } = {}) {
  let aktiva = 0;
  let startade = 0;
  let grind = Promise.resolve(); // alla nya anrop väntar på den här
  const vantar = [];
  const vanta = (tid) => {
    const nu = sov(tid);
    grind = Promise.all([grind, nu]);
    return grind;
  };
  return async (fn) => {
    if (aktiva >= max) await new Promise((klar) => vantar.push(klar));
    else aktiva += 1;
    try {
      await grind;
      startade += 1;
      if (omgang && startade % omgang === 0) vanta(paus);
      try {
        return await fn();
      } catch (err) {
        if (!vila || !forMycket(err)) throw err;
        console.warn(`[aktier] Yahoo säger att det blir för mycket, alla pausar ${Math.round(vila / 1000)} s`);
        await vanta(vila);
        return await fn();
      }
    } finally {
      // Lämna över platsen till nästa i kön, eller släpp den
      if (vantar.length) vantar.shift()();
      else aktiva -= 1;
    }
  };
}
const snabbKo = nyKo(5);
// Skannern och veckans val hämtar hundratals: paus 2 s efter var 25:e, och 30 s om Yahoo säger stopp
const lugnKo = nyKo(4, { omgang: 25, paus: ms('AKTIER_YAHOO_PAUS_MS', 2000), vila: ms('AKTIER_YAHOO_VILA_MS', 30_000) });

async function hamtaJson(sokvag) {
  let senaste;
  for (const bas of BASER) {
    try {
      const r = await fetch(`${bas}${sokvag}`, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (r.status === 404 || r.status === 429) {
        const fel = new Error(r.status === 404 ? 'Aktien finns inte hos Yahoo' : 'Yahoo svarade 429, för många frågor');
        fel.status = r.status;
        if (r.status === 404) throw fel;
        senaste = fel;
        continue; // prova nästa adress
      }
      if (!r.ok) throw new Error(`Yahoo svarade ${r.status}`);
      return await r.json();
    } catch (err) {
      if (err.status === 404) throw err;
      senaste = err;
    }
  }
  throw senaste;
}

const cache = new Map(); // nyckel -> { tid, lofte }
function cachad(nyckel, ttl, fn, ko = snabbKo) {
  const c = cache.get(nyckel);
  if (c && Date.now() - c.tid < ttl) return c.lofte;
  const lofte = ko(fn);
  cache.set(nyckel, { tid: Date.now(), lofte });
  lofte.catch(() => cache.delete(nyckel)); // spara aldrig ett fel
  return lofte;
}

// Släng gammalt en gång i timmen så att minnet inte växer.
setInterval(() => {
  for (const [k, v] of cache) if (Date.now() - v.tid > 3600_000) cache.delete(k);
}, 3600_000).unref();

// Ett års dagskurser plus kursen just nu.
export const hamtaChart = (symbol, ttl = 60_000, ko = snabbKo) =>
  cachad(`chart:${symbol}`, ttl, async () =>
    lasChart(await hamtaJson(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d`)), ko);

// Flera på en gång. Aktier som inte går att hämta hoppas över.
export async function hamtaFlera(symboler, { ttl, lugnt = false } = {}) {
  const svar = await Promise.allSettled(symboler.map((s) => hamtaChart(s, ttl, lugnt ? lugnKo : snabbKo)));
  return new Map(svar.flatMap((r, i) => (r.status === 'fulfilled' ? [[symboler[i], r.value]] : [])));
}

export const hamtaNyheter = (symbol, antal = 3) =>
  cachad(`nyheter:${symbol}:${antal}`, 1800_000, async () => {
    const j = await hamtaJson(`/v1/finance/search?q=${encodeURIComponent(symbol)}&quotesCount=0&newsCount=${antal * 2}`);
    return (j.news || [])
      .filter((x) => x.title && /^https:\/\//.test(x.link || ''))
      .filter((x) => !x.relatedTickers?.length || x.relatedTickers.includes(symbol))
      .slice(0, antal)
      .map((x) => ({ rubrik: x.title, kalla: x.publisher || '', lank: x.link, tid: x.providerPublishTime || null }));
  });

let bibliotek = null;
async function yf() {
  if (!bibliotek) {
    const { default: YahooFinance } = await import('yahoo-finance2');
    bibliotek = new YahooFinance({ suppressNotices: ['yahooSurvey'] });
  }
  return bibliotek;
}

async function listaMedBibliotek(id, antal) {
  const r = await (await yf()).screener({ scrIds: id, count: antal }, undefined, { validateResult: false });
  return r.quotes;
}

async function listaUtanBibliotek(id, antal) {
  const j = await hamtaJson(`/v1/finance/screener/predefined/saved?scrIds=${id}&count=${antal}&formatted=false&region=US&lang=en-US`);
  return j.finance.result[0].quotes;
}

const tal = (x) => (x && typeof x === 'object' ? x.raw : x);

// En av Yahoos färdiga listor (day_gainers, most_actives …), rensad från småskräp.
export function hamtaLista(id, antal = 40) {
  return cachad(`lista:${id}`, 600_000, async () => {
    let rader;
    try {
      // Biblioteket pratar alltid med riktiga Yahoo, så testerna går förbi det.
      rader = await (process.env.AKTIER_YAHOO_URL ? listaUtanBibliotek : listaMedBibliotek)(id, antal);
    } catch (err) {
      console.warn(`[aktier] listan ${id} gav fel, provar en annan väg:`, err.message);
      rader = await listaUtanBibliotek(id, antal);
    }
    return rader
      .map((q) => ({
        symbol: q.symbol,
        namn: q.shortName || q.longName || q.symbol,
        typ: q.quoteType,
        kurs: tal(q.regularMarketPrice),
        idag: tal(q.regularMarketChangePercent),
        volym: tal(q.regularMarketVolume),
        snittvolym: tal(q.averageDailyVolume3Month),
        borsvarde: tal(q.marketCap),
      }))
      .filter((q) => q.typ === 'EQUITY' && q.kurs >= 2 && q.borsvarde >= 300e6);
  });
}

async function hamtaKvartal(symbol) {
  const nu = Math.floor(Date.now() / 1000);
  const typer = 'quarterlyOperatingIncome,quarterlyNetIncome';
  return lasKvartal(await hamtaJson(`/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(symbol)}?type=${typer}&period1=${nu - 2 * 365 * 86_400}&period2=${nu}`));
}

// Bolagets siffror: tillväxt, vinst, skulder, värdering och nästa rapport.
const MODULER = ['assetProfile', 'financialData', 'defaultKeyStatistics', 'summaryDetail', 'calendarEvents'];
// lugnt: i kön med pauser, för veckans val som hämtar många på en gång
export const hamtaBolag = (symbol, { lugnt = false } = {}) =>
  cachad(`bolag:${symbol}`, 6 * 3600_000, async () => {
    const q = process.env.AKTIER_YAHOO_URL
      ? (await hamtaJson(`/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${MODULER.join(',')}`)).quoteSummary.result[0]
      : await (await yf()).quoteSummary(symbol, { modules: MODULER }, { validateResult: false });
    // Ett extra: saknas kvartalet går det bra ändå
    const kvartal = await hamtaKvartal(symbol).catch((err) => { console.warn(`[aktier] inga kvartalssiffror för ${symbol}:`, err.message); return null; });
    const f = q.financialData || {};
    const n = q.defaultKeyStatistics || {};
    const d = q.summaryDetail || {};
    const datum = (q.calendarEvents?.earnings?.earningsDate || [])
      .map((x) => (x instanceof Date ? x.getTime() : typeof tal(x) === 'number' ? tal(x) * 1000 : Date.parse(x)))
      .filter((x) => Number.isFinite(x));
    const omsattning = tal(f.totalRevenue);
    const netto = tal(n.netIncomeToCommon);
    return {
      valuta: f.financialCurrency || 'USD', // utländska bolag redovisar ofta i sin egen valuta
      bransch: [q.assetProfile?.sector, q.assetProfile?.industry].filter(Boolean).join(', ') || null,
      sektor: q.assetProfile?.sector || null,
      beskrivning: q.assetProfile?.longBusinessSummary?.slice(0, 400) || null,
      kurs: tal(f.currentPrice),
      borsvarde: tal(d.marketCap),
      tillvaxt: tal(f.revenueGrowth),
      vinsttillvaxt: tal(f.earningsGrowth),
      kvartal,
      omsattning,
      netto,
      // Yahoo skickar marginalen 0 när den inte kan räknas ut, så räkna hellre själv
      marginal: omsattning > 0 && Number.isFinite(netto) ? netto / omsattning : tal(f.profitMargins) || null,
      rorelsekassa: tal(f.operatingCashflow),
      kassaflode: tal(f.freeCashflow),
      kassa: tal(f.totalCash),
      skuld: tal(f.totalDebt),
      pe: tal(n.forwardPE) ?? tal(d.forwardPE),
      ps: tal(d.priceToSalesTrailing12Months),
      riktkurs: tal(f.targetMeanPrice),
      analytiker: tal(f.numberOfAnalystOpinions),
      blankat: tal(n.shortPercentOfFloat),
      rapport: datum.filter((x) => x > Date.now() - 86_400_000).sort((a, b) => a - b)[0] ?? null,
    };
  }, lugnt ? lugnKo : snabbKo);

// Kursen i förhandeln (04:00–09:30 i New York) jämfört med senaste stängningen, eller null
// om det inte finns någon färsk. Under förhandeln är regularMarketPrice gårdagens stängning.
export const hamtaForhandel = (symbol) =>
  cachad(`forhandel:${symbol}`, 5 * 60_000, async () => {
    const p = process.env.AKTIER_YAHOO_URL
      ? (await hamtaJson(`/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=price`)).quoteSummary.result[0].price
      : (await (await yf()).quoteSummary(symbol, { modules: ['price'] }, { validateResult: false })).price;
    const kurs = tal(p?.preMarketPrice);
    const stangt = tal(p?.regularMarketPrice);
    const t = p?.preMarketTime;
    const ms = t instanceof Date ? t.getTime() : typeof tal(t) === 'number' ? tal(t) * 1000 : Date.parse(t);
    if (!(kurs > 0) || !(stangt > 0) || !Number.isFinite(ms) || Date.now() - ms > 12 * 3600_000) return null;
    return { kurs, procent: (kurs / stangt - 1) * 100, tid: ms };
  });

// När de senaste kvartalen slutade, enligt Yahoo ("2026-09-30"). Används för att uppskatta
// rapportdagar när Nasdaq inte svarar.
export const hamtaKvartalsslut = (symbol) =>
  cachad(`kvartalsslut:${symbol}`, 24 * 3600_000, async () => {
    const q = process.env.AKTIER_YAHOO_URL
      ? (await hamtaJson(`/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=earningsHistory`)).quoteSummary.result[0]
      : await (await yf()).quoteSummary(symbol, { modules: ['earningsHistory'] }, { validateResult: false });
    return (q.earningsHistory?.history || []).map((h) => {
      const t = h?.quarter;
      const ms = t instanceof Date ? t.getTime() : typeof tal(t) === 'number' ? tal(t) * 1000 : Date.parse(t);
      return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null;
    }).filter(Boolean);
  }, lugnKo);

