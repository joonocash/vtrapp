// Räknereglerna för Aktier-fliken. Bara rena funktioner, testas i
// frontend/tests/aktier.test.mjs.
//
// Poängen är en sammanvägning av trend, styrka, närhet till årshögsta och volym.
// Den säger hur stark aktien har varit, inte vad den kommer att göra.

const medel = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const klamp = (x, min, max) => Math.max(min, Math.min(max, x));
const procent = (nu, da) => (nu != null && da ? (nu / da - 1) * 100 : null);

export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// Epoksekunder -> "2026-12-18" i börsens tidszon
export function borsdag(sek, zon = 'America/New_York') {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: zon }).format(new Date(sek * 1000));
}

export const SYMBOL = /^[A-Z0-9^][A-Z0-9.\-=^]{0,11}$/;

// "qs, asts $nvax" -> ['QS', 'ASTS', 'NVAX']
export function lasSymboler(text) {
  const ut = [];
  for (const del of String(text || '').toUpperCase().split(/[\s,;]+/)) {
    const s = del.replace(/^\$/, '');
    if (SYMBOL.test(s) && !ut.includes(s)) ut.push(s);
  }
  return ut;
}

// Yahoos chart-svar -> det vi behöver. Kastar om aktien inte finns.
export function lasChart(json) {
  const r = json?.chart?.result?.[0];
  if (!r?.meta || r.meta.regularMarketPrice == null) {
    throw new Error(json?.chart?.error?.description || 'Inga kurser för aktien');
  }
  const { meta } = r;
  const zon = meta.exchangeTimezoneName || 'America/New_York';
  const q = r.indicators?.quote?.[0] || {};
  const dagar = [];
  (r.timestamp || []).forEach((t, i) => {
    if (q.close?.[i] == null) return; // luckor i Yahoos data
    // o = öppningskursen, som veckans låtsasköp görs på
    const rad = { d: borsdag(t, zon), o: q.open?.[i] ?? null, h: q.high?.[i] ?? q.close[i], l: q.low?.[i] ?? q.close[i], c: q.close[i], v: q.volume?.[i] ?? 0 };
    // Under dagen kan Yahoo skicka dagens stapel två gånger: behåll den sista
    if (dagar.length && dagar[dagar.length - 1].d === rad.d) dagar[dagar.length - 1] = rad;
    else dagar.push(rad);
  });
  return {
    symbol: meta.symbol,
    namn: meta.shortName || meta.longName || meta.symbol,
    valuta: meta.currency || 'USD',
    typ: meta.instrumentType || 'EQUITY',
    kurs: meta.regularMarketPrice,
    kursTid: meta.regularMarketTime,
    kursDag: borsdag(meta.regularMarketTime, zon),
    dagHog: meta.regularMarketDayHigh ?? null,
    dagLag: meta.regularMarketDayLow ?? null,
    volym: meta.regularMarketVolume ?? null,
    session: meta.currentTradingPeriod?.regular
      ? { start: meta.currentTradingPeriod.regular.start, slut: meta.currentTradingPeriod.regular.end }
      : null,
    dagar,
  };
}

// Yahoos kvartalssiffror -> resultatet från driften och vinsten senaste kvartalet, och
// driften samma kvartal året innan. null om det inte finns några.
export function lasKvartal(json) {
  const serie = (namn) => new Map((json?.timeseries?.result || [])
    .flatMap((r) => r[namn] || [])
    .filter((x) => Number.isFinite(x?.reportedValue?.raw))
    .map((x) => [x.asOfDate, x.reportedValue.raw]));
  const drift = serie('quarterlyOperatingIncome');
  const datum = [...drift.keys()].sort().pop();
  if (!datum) return null;
  const ettAr = [...drift.keys()].find((d) => Math.abs((Date.parse(datum) - Date.parse(d)) / 86_400_000 - 365) <= 20);
  return { datum, drift: drift.get(datum), driftForra: drift.get(ettAr) ?? null, netto: serie('quarterlyNetIncome').get(datum) ?? null };
}

// Är USA-börsen öppen, och har den varit öppen idag? Räknas på SPY, så att
// helgdagar och halvdagar (t.ex. julafton) blir rätt utan egen kalender.
export function marknadslage(spy, nuMs = Date.now()) {
  const nu = nuMs / 1000;
  const handelsdag = spy.kursDag === borsdag(nu);
  const s = spy.session;
  return { handelsdag, oppen: Boolean(handelsdag && s && nu >= s.start && nu < s.slut) };
}

// Hur stor del av handelsdagen som gått, för att kunna jämföra volym mitt på dagen.
export function andelAvDagen(chart, nuMs = Date.now()) {
  const s = chart.session;
  const nu = nuMs / 1000;
  if (!s || chart.kursDag !== borsdag(nu) || nu >= s.slut || nu < s.start) return 1;
  return klamp((nu - s.start) / (s.slut - s.start), 0.1, 1);
}

// Volymen de senaste tio handelsdagarna mot de tre månaderna innan, och hur stor del av
// den som kom på dagar då kursen steg. Tar bara med hela dagar.
export function volymlage(dagar) {
  const d = dagar.map((x, i) => ({ v: x.v, upp: i > 0 && x.c > dagar[i - 1].c })).filter((x) => x.v > 0);
  const nu = d.slice(-10);
  const fore = d.slice(-73, -10);
  if (nu.length < 10 || fore.length < 40) return { volymNu: null, volymUpp: null };
  const summa = (a) => a.reduce((s, x) => s + x.v, 0);
  return {
    volymNu: summa(nu) / nu.length / (summa(fore) / fore.length),
    volymUpp: (summa(nu.filter((x) => x.upp)) / summa(nu)) * 100,
  };
}

export function nyckeltal(chart, nuMs = Date.now()) {
  // Historik = alla dagar före den dag kursen gäller
  const hist = chart.dagar.filter((x) => x.d < chart.kursDag);
  const idag = chart.dagar.find((x) => x.d === chart.kursDag);
  const n = hist.length;
  const { kurs } = chart;
  const bak = (dagar) => (n >= dagar ? hist[n - dagar].c : null);
  const stang = [...hist.map((x) => x.c), kurs];
  const snitt = (k) => (stang.length >= k ? medel(stang.slice(-k)) : null);
  const volym = chart.volym ?? idag?.v ?? null;
  const volymMedian = median(hist.slice(-63).map((x) => x.v).filter((v) => v > 0));
  const hog52 = Math.max(chart.dagHog ?? kurs, kurs, ...hist.slice(-252).map((x) => x.h));
  const rorelser = stang.slice(-21).map((c, i, a) => (i ? c / a[i - 1] - 1 : null)).slice(1);
  const m = medel(rorelser);
  const svang = rorelser.length >= 10
    ? Math.sqrt(medel(rorelser.map((x) => (x - m) ** 2))) * 100
    : null;
  return {
    kurs,
    idag: procent(kurs, bak(1)),
    hog: chart.dagHog ?? idag?.h ?? null,
    lag: chart.dagLag ?? idag?.l ?? null,
    volym,
    volymMedian,
    relVolym: volym && volymMedian ? volym / (volymMedian * andelAvDagen(chart, nuMs)) : null,
    ...volymlage(andelAvDagen(chart, nuMs) === 1 ? [...hist, { c: kurs, v: volym }] : hist),
    vecka: procent(kurs, bak(5)),
    manad: procent(kurs, bak(21)),
    m3: procent(kurs, bak(63)),
    m6: procent(kurs, bak(126)),
    snitt50: snitt(50),
    snitt200: snitt(200),
    fran52: procent(kurs, hog52),
    svang, // normal daglig rörelse i procent
    omsattning: volymMedian ? volymMedian * kurs : null,
    dagar: n,
    kurva: stang.slice(-63).filter((_, i) => i % 3 === 0).concat(kurs),
  };
}

const ett = (x) => Math.abs(x).toFixed(Math.abs(x) < 10 ? 1 : 0).replace('.', ',');

// Poäng 0–100 med skäl för och emot. uteslut är satt om aktien inte ska föreslås alls.
export function bedom(n) {
  const skal = [];
  const emot = [];
  let uteslut = null;

  if (n.kurs < 2) uteslut = 'kostar under 2 dollar';
  else if (n.omsattning != null && n.omsattning < 5e6) uteslut = 'handlas för lite';
  else if (n.dagar < 126) uteslut = 'för kort historik';

  let p = 0;
  // Trend, 35 p
  const over50 = n.snitt50 != null && n.kurs > n.snitt50;
  const over200 = n.snitt200 != null && n.kurs > n.snitt200;
  if (over50) p += 12;
  if (over200) p += 12;
  if (n.snitt50 != null && n.snitt200 != null && n.snitt50 > n.snitt200) p += 11;
  if (over50 && over200) skal.push('ligger över både 50- och 200-dagarssnittet');
  // Styrka, 30 p
  p += klamp((n.m3 ?? 0) / 30, 0, 1) * 15 + klamp((n.m6 ?? 0) / 60, 0, 1) * 15;
  if (n.m3 > 10) skal.push(`upp ${ett(n.m3)} % på tre månader`);
  // Nära årshögsta, 20 p
  p += klamp(1 - (Math.abs(n.fran52 ?? -100) - 3) / 22, 0, 1) * 20;
  if (n.fran52 != null && n.fran52 > -5) skal.push(n.fran52 > -0.5 ? 'på nytt årshögsta' : `bara ${ett(n.fran52)} % från årshögsta`);
  // Volym som bekräftar en uppgång, 10 p idag och 5 p de senaste två veckorna
  if (n.idag > 0 && n.relVolym != null) {
    p += klamp((n.relVolym - 1) / 1.5, 0, 1) * 10;
    if (n.relVolym >= 1.5) skal.push(`${ett(n.relVolym)} gånger normal volym`);
  }
  // Har volymen ökat på sistone? Det väger lite, och bara åt det håll kursen gått.
  const okat = n.volymNu >= 1.25;
  if (okat && n.volymUpp >= 60) { p += 5; skal.push('volymen har ökat på sistone, mest på dagar då kursen steg'); }

  // Överhettad = har redan rusat. Då är det ofta för sent.
  let het = false;
  if (n.idag > 15) { p -= 25; het = true; emot.push(`har redan stigit ${ett(n.idag)} % idag`); }
  if (n.vecka > 35) { p -= 20; het = true; emot.push(`har redan stigit ${ett(n.vecka)} % på en vecka`); }
  const over = procent(n.kurs, n.snitt50);
  if (over > 40) { p -= 10; het = true; emot.push(`ligger ${ett(over)} % över sitt 50-dagarssnitt`); }
  if (n.svang > 5) { p -= 8; emot.push(`svänger mycket, normalt ${ett(n.svang)} % om dagen`); }
  if (n.idag < -5) { p -= 8; emot.push(`föll ${ett(n.idag)} % idag`); }
  if (okat && n.volymUpp <= 40) { p -= 5; emot.push('volymen har ökat på sistone, mest på dagar då kursen föll'); }
  if (!emot.length) {
    emot.push(n.fran52 > -5 ? 'ligger nära toppen, så fallet kan bli stort om börsen vänder' : `är ${ett(n.fran52 ?? 0)} % under årshögsta`);
  }
  return { poang: Math.round(klamp(p, 0, 100)), skal, emot, het, uteslut };
}

export const MIN_POANG = 60;

export function valjKandidater(rader, antal = 10) {
  return rader
    .filter((r) => !r.bedomning.uteslut && !r.bedomning.het && r.bedomning.poang >= MIN_POANG)
    .sort((a, b) => b.bedomning.poang - a.bedomning.poang || (b.tal.m3 ?? 0) - (a.tal.m3 ?? 0))
    .slice(0, antal);
}

// Resultat sedan köp, i aktiens valuta och i kronor (kronan påverkar mycket på USA-aktier).
export function resultat({ kurs, usdsek }, nuKurs, nuUsdsek) {
  const pct = procent(nuKurs, kurs);
  const sek = usdsek && nuUsdsek ? procent(nuKurs * nuUsdsek, kurs * usdsek) : null;
  return { procent: pct, procentSek: sek };
}

// Kursen `steg` handelsdagar efter `datum`, eller null om de dagarna inte gått än.
// Dagen kursen gäller räknas bara om den är stängd (stangd = true).
export function kursEfter(chart, datum, steg, stangd = true) {
  const efter = chart.dagar.filter((x) => x.d > datum && (stangd || x.d < chart.kursDag));
  return efter.length >= steg ? efter[steg - 1].c : null;
}

// Medelvärden för facit: hur gick förslagen jämfört med S&P 500? `med` väljer ut vilka.
export function facit(logg, falt, med = () => true) {
  const rader = logg.flatMap((l) => (l.spy && l[falt]?.spy ? l.forslag
    .filter((f) => med(f) && l[falt].kurser?.[f.symbol] != null)
    .map((f) => ({ aktie: procent(l[falt].kurser[f.symbol], f.kurs), index: procent(l[falt].spy, l.spy) })) : []));
  if (!rader.length) return { antal: 0 };
  return {
    antal: rader.length,
    aktie: medel(rader.map((r) => r.aktie)),
    index: medel(rader.map((r) => r.index)),
    slogIndex: (rader.filter((r) => r.aktie > r.index).length / rader.length) * 100,
  };
}

// Bara riktiga Avanza-adresser sparas, utan spårningsparametrar.
export function rensaAvanzaLank(text) {
  let u;
  try {
    u = new URL(String(text || '').trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !/^(www\.)?avanza\.se$/.test(u.hostname) || u.pathname.length < 2) return null;
  return `https://www.avanza.se${u.pathname}`;
}

// Avanzas nummer på några aktier, så att länken går rakt till aktien från början.
export const AVANZA_NUMMER = { ASTS: 1211629, PANW: 365155 };

export const direktLank = (symbol, sparade = {}) =>
  sparade[symbol] || (AVANZA_NUMMER[symbol] ? `https://www.avanza.se/aktier/om-aktien.html/${AVANZA_NUMMER[symbol]}` : null);

// "Tenable Holdings, Inc." -> "Tenable". Samma korta namn som Avanza brukar använda.
export const rentNamn = (namn) => String(namn || '')
  .replace(/\(the\)/i, '')
  .replace(/[^\p{L}\p{N}&.\- ]/gu, ' ')
  .replace(/\s+(Inc|Incorporated|Corp|Corporation|Co|Company|Ltd|Limited|Holdings|PLC|N\.V|S\.A)\b\.?/gi, '')
  .replace(/\s+/g, ' ')
  .trim();

// Yahoo skickar med mycket som bara nämner aktien i förbifarten. Behåll rubriker som har
// bolagets namn eller ticker, och släng köptips, automatiska värderingar och marknadsrapporter.
const VANLIGA_ORD = /^(advanced|american|applied|bank|best|blue|capital|delta|digital|energy|first|general|global|gold|home|international|national|new|northern|rocket|southern|star|texas|united|western)$/i;
const ANDRA_NAMN = { GOOGL: ['Google'], GOOG: ['Google'], META: ['Facebook'] };
const SKRAP = [
  /\b(under|over)valued\b|\bfair value\b|price prediction/i,
  /\bbetter buy\b|\bbest (\w+ )?stocks?\b|\bstocks? to (buy|own|hold|watch)\b|\b\d+ (\w+ ){0,2}stocks\b/i,
  /\b(buy|sell|own|hold) (now|today|forever|in 20\d\d)\b|should (you|i|investors) (buy|sell)/i,
  /\bmarket (size|forecast|report|to (reach|hit|grow))\b|stock market today/i,
  /millionaire|retire(e|es|ment)\b|dividend (portfolio|check)|warren buffett/i,
];
const exakt = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function omBolaget(nyheter, symbol, namn) {
  const ord = rentNamn(namn).split(' ').filter(Boolean);
  const namnen = [
    ord.slice(0, 2).join(' '),
    ...(ord[0]?.length >= 4 && !VANLIGA_ORD.test(ord[0]) ? [ord[0]] : []),
    ...(ANDRA_NAMN[symbol] || []),
  ].filter((x) => x.length >= 3);
  // Korta tickers som T och KO är också vanliga bokstäver, så de måste stå som (KO) eller NYSE: KO
  const ticker = symbol.length <= 2 ? `[(:]\\s*${exakt(symbol)}\\b` : `(^|[^A-Za-z0-9])${exakt(symbol)}(?![A-Za-z0-9])`;
  const namns = namnen.length ? new RegExp(`(^|[^\\p{L}])(${namnen.map(exakt).join('|')})(?!\\p{L})`, 'iu') : null;
  const tick = new RegExp(ticker);
  return nyheter.filter((n) => (tick.test(n.rubrik) || namns?.test(n.rubrik)) && !SKRAP.some((s) => s.test(n.rubrik)));
}

// Utan sparad länk: Avanzas söksida. Den struntar i sökord i adressen, så sidan
// kopierar bolagsnamnet åt en i stället (sokord), klart att klistra in.
export const avanzaFalt = (symbol, sparade = {}, namn = '') => {
  const direkt = direktLank(symbol, sparade);
  return { avanza: direkt || 'https://www.avanza.se/sok.html', harLank: Boolean(direkt), sokord: rentNamn(namn) || symbol };
};
