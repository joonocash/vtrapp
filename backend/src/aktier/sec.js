// Läser bolagets senaste kvartals- eller årsrapport hos SEC, USA:s finansinspektion, och
// letar efter meningen där bolaget själv skriver att det är osäkert om det kan leva vidare
// ("substantial doubt about our ability to continue as a going concern").
//
// SEC:s data är gratis och kräver ingen nyckel, men de vill ha en mejladress till den som
// frågar, annars nekar de. Den läggs i SEC_KONTAKT i backend/.env, aldrig i koden.

const WWW = () => process.env.SEC_URL || 'https://www.sec.gov';
const DATA = () => process.env.SEC_URL || 'https://data.sec.gov';
const RAPPORTER = ['10-Q', '10-K', '20-F', '10-QT', '10-KT'];
const MAX_BYTE = 60e6;

async function hamta(url, somText = false) {
  const kontakt = process.env.SEC_KONTAKT;
  if (!kontakt) throw new Error('SEC vill ha en mejladress till den som frågar, och SEC_KONTAKT saknas i backend/.env');
  try {
    const r = await fetch(url, { headers: { 'User-Agent': `vtrapp ${kontakt}` }, signal: AbortSignal.timeout(20_000) });
    if (r.status === 403) throw new Error('SEC nekade hämtningen. Kolla att SEC_KONTAKT i backend/.env är en riktig mejladress');
    if (!r.ok) throw new Error(`SEC svarade med fel ${r.status}`);
    if (Number(r.headers.get('content-length')) > MAX_BYTE) throw new Error('Rapporten är för stor för att läsas');
    return await (somText ? r.text() : r.json());
  } catch (err) {
    // Nätfel och avbrutna hämtningar har engelska texter som inte säger så mycket
    if (err.name === 'SyntaxError') throw new Error('SEC svarade med något annat än väntat');
    throw ['TimeoutError', 'TypeError', 'AbortError'].includes(err.name) ? new Error('SEC svarade inte') : err;
  }
}

// ---------- rena funktioner ----------

const TECKEN = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–' };
export const rensaHtml = (html) => String(html)
  .replace(/<(script|style|ix:header)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|div|td|tr|li|h\d)>/gi, ' \n')
  .replace(/<[^>]+>/g, '')
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&([a-z]+);/gi, (m, n) => TECKEN[n.toLowerCase()] ?? m)
  .replace(/[ \t\u00a0\u2002\u2003\u2009]+/g, ' ')
  .replace(/\s*\n\s*/g, '\n');

// Många friska bolag har samma ord i en standardtext: "vi bedömer om det finns …", "om vi
// inte får in pengar kan det …". De räknas inte, bara när bolaget säger att tvivlet finns.
const VILLKOR = /\b(whether|if|unless|when|should)\b|\b(could|may|might|would)\s+(also\s+)?(raise|cast|create|lead|result|give)/i;
const NEKAR = /\bno\s+(longer\s+)?$|\bno\s+(conditions|events)\b|\bnot\s+(aware|identif|rais|believ|exist|giv|caus|creat|indicat)/i;
const LARARTEXT = /\b(an|the) entit(y['’]s|ies)|exists? when|deemed to exist/i;
// "… has been alleviated", "our plans alleviate the substantial doubt"
const LATTAD = /\b(has|have|is|was|were)\s+(been\s+)?(alleviated|mitigated|resolved)|\b(alleviat|mitigat)(e|es|ed)\s+(the|this|such|any|that)\s+(\w+\s+)?(substantial\s+)?(doubt|concern)|no longer (exists|raises?)/i;
const EJ_LATTAD = /\b(not|no assurance|cannot|unable|whether|if|insufficient|intended|designed|may|might|could|until|unless)\b/i;

export function hittaOverlevnad(text) {
  // En mening per rad. Tabeller och rubriker har redan egna rader.
  const meningar = text.split(/\n|(?<=[.!?]["”’)]?)\s+(?=[A-Z“"(])/).map((m) => m.trim());
  const traff = [];
  for (const m of meningar) {
    if (/substantial doubt|this concern/i.test(m) && LATTAD.test(m)) {
      if (!EJ_LATTAD.test(m) && !LARARTEXT.test(m)) return null; // bolaget skriver att tvivlet är löst
      continue;
    }
    const plats = m.search(/substantial doubt/i);
    if (plats < 0) continue;
    const fore = m.slice(0, plats);
    if (/going concern|continue (its|our|the) operations|continue in (business|operation)/i.test(m)
      && !VILLKOR.test(fore) && !NEKAR.test(fore) && !LARARTEXT.test(m)) traff.push(m);
  }
  if (!traff.length) return null;
  // Helst en hel mening. Första träffen är ofta en punkt i en lista över risker.
  const bast = traff.find((m) => /^[A-Z“"].*[.!]["”]?$/.test(m) && m.length >= 60 && m.length <= 320)
    || traff[0].replace(/^[^\p{L}“"]+/u, '').replace(/[;,]$/, '');
  return bast.length > 320 ? `${bast.slice(0, 319).trim()}…` : bast;
}

// SEC:s lista över allt bolaget lämnat in -> den senaste rapporten
export function senasteRapport(json) {
  const r = json?.filings?.recent;
  const i = (r?.form || []).findIndex((f, j) => RAPPORTER.includes(f) && r.primaryDocument[j]);
  if (i < 0) return null;
  return {
    typ: r.form[i],
    datum: r.filingDate[i],
    sokvag: `/Archives/edgar/data/${Number(json.cik)}/${r.accessionNumber[i].replace(/-/g, '')}/${r.primaryDocument[i]}`,
  };
}

// ---------- hämtning ----------

let nummer = { tid: 0, lofte: null }; // ticker -> SEC:s nummer på bolaget
function secNummer(symbol) {
  if (!nummer.lofte || Date.now() - nummer.tid > 86_400_000) {
    const lofte = hamta(`${WWW()}/files/company_tickers.json`)
      .then((j) => new Map(Object.values(j).map((x) => [x.ticker, String(x.cik_str).padStart(10, '0')])));
    nummer = { tid: Date.now(), lofte };
    lofte.catch(() => { nummer = { tid: 0, lofte: null }; });
  }
  return nummer.lofte.then((m) => m.get(symbol) || null);
}

const lasta = new Map(); // rapportens adress -> meningen eller null. En inlämnad rapport ändras aldrig.

// { typ, datum, lank, citat } eller null om bolaget inte lämnar rapporter till SEC.
export async function kollaRapport(symbol) {
  const cik = await secNummer(symbol);
  if (!cik) return null;
  const rapport = senasteRapport(await hamta(`${DATA()}/submissions/CIK${cik}.json`));
  if (!rapport) return null;
  if (!lasta.has(rapport.sokvag)) {
    const citat = hittaOverlevnad(rensaHtml(await hamta(`${WWW()}${rapport.sokvag}`, true)));
    if (lasta.size > 200) lasta.clear();
    lasta.set(rapport.sokvag, citat);
  }
  return { typ: rapport.typ, datum: rapport.datum, lank: `https://www.sec.gov${rapport.sokvag}`, citat: lasta.get(rapport.sokvag) };
}
