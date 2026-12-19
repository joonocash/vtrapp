import express from 'express';
import { randomUUID } from 'crypto';
import {
  avanzaLank, bedom, borsdag, facit, kursEfter, lasSymboler, marknadslage, nyckeltal, rensaAvanzaLank, resultat, SYMBOL, valjKandidater,
} from '../aktier/analys.js';
import { lager, spara } from '../aktier/lager.js';
import { EGEN_LISTA, hamtaChart, hamtaFlera, hamtaLista, hamtaNyheter } from '../aktier/yahoo.js';
import { aiPa, skrivSkal } from '../aktier/ai.js';
import { byggDiscord } from '../aktier/discord.js';

// Aktier-fliken. Läser kurser från Yahoo och sparar vad du säger att du köpt.
// Den pratar aldrig med Avanza: köpen gör du själv via länken.
//
//   GET    /oversikt         dina aktier, följda aktier och om börsen är öppen
//   POST   /kop              { symbol, antal? }  sparar kursen just nu
//   PATCH  /innehav/:id      { kurs?, antal? }   rätta om du fick ett annat pris
//   DELETE /innehav/:id      ångra ett köp
//   POST   /salj/:id         flyttar aktien till sålda med kursen just nu
//   POST   /salda/:id/angra  ångra en försäljning
//   POST   /folj             { symboler: "QS, ASTS" }
//   DELETE /folj/:symbol
//   PUT    /avanza/:symbol   { lank }  direktlänk till aktien hos Avanza
//   GET    /forslag          vad som rör sig i USA och vilka som ser starka ut
//   GET    /facit            sålda aktier och hur förslagen gått mot S&P 500
//   GET    /discord          färdig text till n8n

const router = express.Router();
const INDEX = 'SPY'; // fond som följer S&P 500
const DOLLAR = 'SEK=X'; // kronor per dollar
const LANG_TTL = 900_000;

const asynk = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const fel = (res, status, text) => res.status(status).json({ error: text });

function positivt(x) {
  if (x === '' || x == null) return null;
  const n = Number(String(x).replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(n) && n > 0 && n < 1e9 ? n : NaN;
}

const dollar = () => hamtaChart(DOLLAR, LANG_TTL).then((c) => c.kurs).catch(() => null);
const index = () => hamtaChart(INDEX).catch(() => null);

async function oversikt() {
  const symboler = [...new Set([...lager.innehav.map((x) => x.symbol), ...lager.foljer])];
  const [charts, spy, usdsek] = await Promise.all([hamtaFlera(symboler), index(), dollar()]);
  const rad = (symbol, extra = {}) => {
    const c = charts.get(symbol);
    return {
      symbol,
      namn: c?.namn || extra.namn || symbol,
      valuta: c?.valuta || extra.valuta || 'USD',
      tal: c ? nyckeltal(c) : null,
      avanza: avanzaLank(symbol, lager.avanza),
      harLank: Boolean(lager.avanza[symbol]),
    };
  };
  const agda = new Set(lager.innehav.map((x) => x.symbol));
  return {
    marknad: spy ? { ...marknadslage(spy), dag: spy.kursDag, tid: spy.kursTid } : null,
    innehav: lager.innehav
      .map((x) => {
        const r = rad(x.symbol, x);
        const res = r.tal ? resultat(x, r.tal.kurs, x.valuta === 'USD' ? usdsek : null) : { procent: null, procentSek: null };
        return { ...r, id: x.id, kopkurs: x.kurs, antal: x.antal, tid: x.tid, ...res, vinst: r.tal && x.antal ? (r.tal.kurs - x.kurs) * x.antal : null };
      })
      .sort((a, b) => b.tid - a.tid),
    // En aktie du äger visas bland dina, inte en gång till här
    foljer: lager.foljer.filter((s) => !agda.has(s)).map((s) => rad(s)),
  };
}

router.get('/oversikt', asynk(async (req, res) => res.json(await oversikt())));

router.post('/kop', asynk(async (req, res) => {
  const symbol = lasSymboler(req.body?.symbol)[0];
  const antal = positivt(req.body?.antal);
  if (!symbol) return fel(res, 400, 'Skriv en ticker, till exempel ASTS');
  if (Number.isNaN(antal)) return fel(res, 400, 'Antalet går inte att läsa');
  let c;
  try {
    c = await hamtaChart(symbol, 10_000); // färsk kurs, det är den som sparas
  } catch (err) {
    return fel(res, err.status === 404 ? 404 : 502, err.status === 404 ? `Hittar ingen aktie som heter ${symbol}` : 'Yahoo svarar inte just nu. Prova igen om en stund.');
  }
  const [spy, usdsek] = await Promise.all([index(), dollar()]);
  const kop = {
    id: randomUUID(), symbol, namn: c.namn, valuta: c.valuta, kurs: c.kurs, antal, tid: Date.now(),
    spy: spy?.kurs ?? null, usdsek: c.valuta === 'USD' ? usdsek : null,
  };
  lager.innehav.push(kop);
  spara();
  res.status(201).json({ kop, oppen: spy ? marknadslage(spy).oppen : null });
}));

router.patch('/innehav/:id', (req, res) => {
  const kop = lager.innehav.find((x) => x.id === req.params.id);
  if (!kop) return fel(res, 404, 'Köpet finns inte');
  const { body = {} } = req;
  const kurs = 'kurs' in body ? positivt(body.kurs) : kop.kurs;
  const antal = 'antal' in body ? positivt(body.antal) : kop.antal;
  if (kurs == null || Number.isNaN(kurs)) return fel(res, 400, 'Priset går inte att läsa');
  if (Number.isNaN(antal)) return fel(res, 400, 'Antalet går inte att läsa');
  Object.assign(kop, { kurs, antal });
  spara();
  return res.json({ kop });
});

router.delete('/innehav/:id', (req, res) => {
  const i = lager.innehav.findIndex((x) => x.id === req.params.id);
  if (i < 0) return fel(res, 404, 'Köpet finns inte');
  lager.innehav.splice(i, 1);
  spara();
  return res.json({ ok: true });
});

router.post('/salj/:id', asynk(async (req, res) => {
  const finns = () => lager.innehav.findIndex((x) => x.id === req.params.id);
  if (finns() < 0) return fel(res, 404, 'Köpet finns inte');
  const kop = lager.innehav[finns()];
  let c;
  try {
    c = await hamtaChart(kop.symbol, 10_000);
  } catch {
    return fel(res, 502, 'Yahoo svarar inte just nu, så kursen går inte att spara. Prova igen om en stund.');
  }
  const [spy, usdsek] = await Promise.all([index(), dollar()]);
  const i = finns(); // dubbelklick: någon annan begäran kan ha hunnit före
  if (i < 0) return fel(res, 404, 'Aktien är redan såld');
  lager.innehav.splice(i, 1);
  const sald = { ...kop, saljkurs: c.kurs, saljtid: Date.now(), saljspy: spy?.kurs ?? null, saljusdsek: kop.valuta === 'USD' ? usdsek : null };
  lager.salda.push(sald);
  spara();
  return res.json({ sald: { ...sald, ...resultat(kop, c.kurs, sald.saljusdsek) } });
}));

router.post('/salda/:id/angra', (req, res) => {
  const i = lager.salda.findIndex((x) => x.id === req.params.id);
  if (i < 0) return fel(res, 404, 'Försäljningen finns inte');
  const [{ saljkurs, saljtid, saljspy, saljusdsek, ...kop }] = lager.salda.splice(i, 1);
  lager.innehav.push(kop);
  spara();
  return res.json({ kop });
});

router.post('/folj', asynk(async (req, res) => {
  const nya = lasSymboler(req.body?.symboler).filter((s) => !lager.foljer.includes(s)).slice(0, 20);
  if (!nya.length) return fel(res, 400, 'Skriv en eller flera tickers, till exempel QS, ASTS');
  const finns = await hamtaFlera(nya);
  const ok = nya.filter((s) => finns.has(s) && !lager.foljer.includes(s));
  if (ok.length) {
    lager.foljer.push(...ok);
    spara();
  }
  return res.json({ tillagda: ok, saknas: nya.filter((s) => !finns.has(s)) });
}));

router.delete('/folj/:symbol', (req, res) => {
  lager.foljer = lager.foljer.filter((s) => s !== req.params.symbol.toUpperCase());
  spara();
  res.json({ ok: true });
});

router.put('/avanza/:symbol', (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  const lank = rensaAvanzaLank(req.body?.lank);
  if (!SYMBOL.test(symbol)) return fel(res, 400, 'Okänd ticker');
  if (!lank) return fel(res, 400, 'Det måste vara en länk till avanza.se');
  lager.avanza[symbol] = lank;
  spara();
  return res.json({ lank });
});

// ---------- USA-skannern ----------

const LISTOR = ['day_gainers', 'most_actives', 'day_losers', 'small_cap_gainers', 'growth_technology_stocks', 'undervalued_growth_stocks', 'aggressive_small_caps'];
const MAX_AKTIER = 110;
let skanning = { tid: 0, data: null, pagar: null };

async function skanna() {
  const start = Date.now();
  const spy = await index();
  const svar = await Promise.allSettled(LISTOR.map((id) => hamtaLista(id)));
  const lista = Object.fromEntries(LISTOR.map((id, i) => [id, svar[i].status === 'fulfilled' ? svar[i].value : []]));
  const listorFunkar = svar.some((r) => r.status === 'fulfilled' && r.value.length);

  // Fallande aktier tas med i "rör sig nu" men är ingen idé att poängsätta.
  const yahoo = [...new Set([...lager.foljer, ...LISTOR.filter((l) => l !== 'day_losers').flatMap((l) => lista[l].map((q) => q.symbol))])]
    .filter((s) => !EGEN_LISTA.includes(s))
    .slice(0, MAX_AKTIER - EGEN_LISTA.length);
  const charts = await hamtaFlera([...yahoo, ...EGEN_LISTA], { ttl: LANG_TTL, lugnt: true });
  if (!charts.size) throw new Error('Yahoo svarar inte');

  const rader = [...charts].map(([symbol, c]) => {
    const tal = nyckeltal(c);
    return { symbol, namn: c.namn, valuta: c.valuta, typ: c.typ, tal, bedomning: bedom(tal) };
  }).filter((r) => r.typ === 'EQUITY');

  const kandidater = valjKandidater(rader);
  await Promise.all(kandidater.map(async (k) => { k.nyheter = await hamtaNyheter(k.symbol).catch(() => []); }));
  const ai = await skrivSkal(kandidater);

  const franRad = (r) => ({ symbol: r.symbol, namn: r.namn, kurs: r.tal.kurs, idag: r.tal.idag, relVolym: r.tal.relVolym });
  const franLista = (q) => ({ symbol: q.symbol, namn: q.namn, kurs: q.kurs, idag: q.idag, relVolym: charts.has(q.symbol) ? nyckeltal(charts.get(q.symbol)).relVolym : null });
  const eget = rader.filter((r) => r.tal.idag != null).sort((a, b) => b.tal.idag - a.tal.idag);
  const rorelser = {
    upp: listorFunkar && lista.day_gainers.length
      ? [...lista.day_gainers].sort((a, b) => b.idag - a.idag).slice(0, 12).map(franLista)
      : eget.filter((r) => r.tal.idag > 0).slice(0, 12).map(franRad),
    mest: lista.most_actives.length
      ? lista.most_actives.slice(0, 12).map(franLista)
      : [...rader].sort((a, b) => (b.tal.relVolym ?? 0) - (a.tal.relVolym ?? 0)).slice(0, 12).map(franRad),
    ner: lista.day_losers.length
      ? [...lista.day_losers].sort((a, b) => a.idag - b.idag).slice(0, 12).map(franLista)
      : [...eget].reverse().filter((r) => r.tal.idag < 0).slice(0, 12).map(franRad),
  };

  console.log(`[aktier] skannade ${charts.size} aktier på ${Math.round((Date.now() - start) / 1000)} s, ${kandidater.length} förslag`);
  return {
    uppdaterad: Date.now(),
    antal: charts.size,
    helaUsa: listorFunkar, // false = bara vår egen lista, Yahoos listor gick inte att nå
    ai: aiPa() && Object.keys(ai).length > 0,
    marknad: spy ? { ...marknadslage(spy), dag: spy.kursDag } : null,
    kandidater: kandidater.map((k) => ({
      symbol: k.symbol, namn: k.namn, valuta: k.valuta, tal: k.tal, poang: k.bedomning.poang, nyheter: k.nyheter,
      varfor: ai[k.symbol]?.varfor || stor(k.bedomning.skal.join(', ')),
      emot: ai[k.symbol]?.emot || stor(k.bedomning.emot.join(', ')),
      varning: ai[k.symbol]?.varning || false,
    })),
    rorelser,
  };
}

const stor = (s) => (s ? `${s[0].toUpperCase()}${s.slice(1)}.` : 'Stark trend.');

// Ger senaste skanningen. Är den gammal svarar vi med den ändå och hämtar en ny i
// bakgrunden, så att sidan aldrig står och väntar i onödan.
async function forslag({ farsk = false } = {}) {
  const max = skanning.data?.marknad?.oppen ? 20 * 60_000 : 3 * 3600_000;
  const gammal = Date.now() - skanning.tid > max;
  if ((gammal || farsk) && !skanning.pagar) {
    skanning.pagar = skanna()
      .then((data) => { skanning = { tid: Date.now(), data, pagar: null }; return data; })
      .catch((err) => { skanning.pagar = null; throw err; });
    skanning.pagar.catch((err) => console.warn('[aktier] skanningen misslyckades:', err.message));
  }
  return skanning.data && !farsk ? skanning.data : (skanning.pagar ?? skanning.data);
}

// Är senaste skanningen gjord efter att börsen stängde?
const skannatEfter = (spy) => Boolean(skanning.data && spy?.session && skanning.tid / 1000 >= spy.session.slut);

// Länk, om du äger den och om du följer den ändras oftare än skanningen: lägg på sist.
function medLage(r) {
  return {
    ...r,
    avanza: avanzaLank(r.symbol, lager.avanza),
    harLank: Boolean(lager.avanza[r.symbol]),
    ager: lager.innehav.some((x) => x.symbol === r.symbol),
    foljer: lager.foljer.includes(r.symbol),
  };
}

router.get('/forslag', asynk(async (req, res) => {
  let d;
  try {
    d = await forslag();
  } catch {
    return fel(res, 502, 'Yahoo svarar inte just nu. Prova igen om en stund.');
  }
  return res.json({
    ...d,
    pagar: Boolean(skanning.pagar), // en nyare är på väg, sidan hämtar igen om en stund
    kandidater: d.kandidater.map(medLage),
    rorelser: Object.fromEntries(Object.entries(d.rorelser).map(([k, v]) => [k, v.map(medLage)])),
  });
}));

// ---------- facit ----------

// Sparar dagens fem bästa förslag efter stängning, och fyller i hur de gick
// efter 5 och 20 handelsdagar.
export async function dagligtFacit(nu = Date.now()) {
  const spy = await hamtaChart(INDEX);
  const lage = marknadslage(spy, nu);
  if (!lage.handelsdag || lage.oppen || !spy.session || nu / 1000 < spy.session.slut) return false;
  if (lager.logg.some((l) => l.datum === spy.kursDag)) return false;

  const d = await forslag({ farsk: !skannatEfter(spy) });
  for (const [falt, steg] of [['efter5', 5], ['efter20', 20]]) {
    for (const l of lager.logg.filter((x) => !x[falt] && x.forslag.length)) {
      const index_ = kursEfter(spy, l.datum, steg);
      if (index_ == null) continue;
      const charts = await hamtaFlera(l.forslag.map((f) => f.symbol), { ttl: LANG_TTL, lugnt: true });
      const kurser = {};
      for (const [symbol, c] of charts) {
        const k = kursEfter(c, l.datum, steg);
        if (k != null) kurser[symbol] = k;
      }
      l[falt] = { spy: index_, kurser };
    }
  }
  lager.logg.push({ datum: spy.kursDag, spy: spy.kurs, forslag: d.kandidater.slice(0, 5).map((k) => ({ symbol: k.symbol, kurs: k.tal.kurs, poang: k.poang })) });
  lager.logg = lager.logg.slice(-260); // ungefär ett år
  spara();
  return true;
}

// Startas från index.js. Kollar var tionde minut om börsen stängt.
export function startaFacit() {
  const kor = () => dagligtFacit().catch((err) => console.warn('[aktier] facit:', err.message));
  setTimeout(kor, 30_000).unref();
  setInterval(kor, 600_000).unref();
}

router.get('/facit', (req, res) => {
  const salda = lager.salda.map((x) => ({
    id: x.id, symbol: x.symbol, namn: x.namn, valuta: x.valuta, kopkurs: x.kurs, saljkurs: x.saljkurs, tid: x.tid, saljtid: x.saljtid, antal: x.antal,
    ...resultat(x, x.saljkurs, x.saljusdsek),
    index: x.spy && x.saljspy ? (x.saljspy / x.spy - 1) * 100 : null,
  })).sort((a, b) => b.saljtid - a.saljtid);
  res.json({
    salda,
    dagar: lager.logg.length,
    vecka: facit(lager.logg, 'efter5'),
    manad: facit(lager.logg, 'efter20'),
    senaste: lager.logg.slice(-10).reverse(),
  });
});

// ---------- n8n ----------

router.get('/discord', asynk(async (req, res) => {
  const o = await oversikt();
  // Förslagen är en bonus: går skanningen sönder ska dina egna aktier komma ändå.
  const d = await forslag({ farsk: !skannatEfter(await index()) }).catch(() => null);
  const dag = o.marknad?.dag || borsdag(Date.now() / 1000);
  const agda = new Set(o.innehav.map((x) => x.symbol));
  const meddelanden = byggDiscord({
    dag,
    innehav: o.innehav,
    foljer: o.foljer,
    kandidater: d ? d.kandidater.filter((k) => !agda.has(k.symbol)).slice(0, 3).map(medLage) : [],
  });
  // Stängt idag (helgdag i USA): n8n ska vara tyst. Vet vi inte, skicka hellre än att tiga.
  res.json({ skicka: o.marknad ? o.marknad.handelsdag : true, dag, meddelanden });
}));

export default router;
