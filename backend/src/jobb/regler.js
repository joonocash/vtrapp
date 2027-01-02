// Reglerna bakom Jobb-fliken: läsa in tips från n8n, kolla fälten, räkna månaden
// och skriva Discord-texten. Bara räkning här, inget sparas.

export const MAL = 6; // så många jobb ska sökas per månad
export const RAPPORT_SISTA_DAG = 14; // aktivitetsrapporten lämnas 1–14 månaden efter

// tips      tipset ligger och väntar
// sokt      ansökan är skickad
// intervju  kallad till intervju
// svar      besked har kommit (se fältet svar: 'ja' eller 'nej')
// nej       valde bort tipset själv
// bort      AI:n gav för låg poäng. Sparas så att samma annons inte betygsätts igen.
export const STATUS = ['tips', 'sokt', 'intervju', 'svar', 'nej', 'bort'];
const SOKTA = ['sokt', 'intervju', 'svar'];
export const OMFATTNING = ['Heltid', 'Deltid', 'Timmar vid behov'];
export const PLATS = ['Sverige', 'Obestämd ort', 'Utomlands'];

// Statusnamnen i den gamla n8n-tabellen, så att jobben därifrån går att flytta hit
const GAMLA = { tipsad: 'tips', sökt: 'sokt', låg: 'bort', bortvald: 'bort', nej: 'nej' };

const DATUM = /^\d{4}-\d{2}-\d{2}$/;
export const MANAD = /^\d{4}-(0[1-9]|1[0-2])$/;

export const arSokt = (j) => SOKTA.includes(j.status);

// Dagens datum i Sverige. Servern kan gå på UTC.
export function idag(nu = Date.now()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(nu);
}

export function riktigtDatum(s) {
  if (!DATUM.test(s || '')) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function flyttaManad(manad, n) {
  const [ar, man] = manad.split('-').map(Number);
  return new Date(Date.UTC(ar, man - 1 + n, 15)).toISOString().slice(0, 7);
}

export function manadsnamn(manad) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${manad}-15T12:00:00Z`));
}

const text = (x, max) => (x == null ? '' : String(x).trim().slice(0, max));
const betyg = (x) => {
  const n = Number(x);
  return Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n) : null;
};
export const webblank = (x) => {
  const s = text(x, 500);
  return /^https?:\/\/\S+$/i.test(s) ? s : '';
};

// Det som går att ändra för hand. Fel kastas som text som kan visas rakt av.
export function lasFalt(body, fore = {}) {
  const ut = {};
  const krav = (namn, max, visas) => {
    if (!(namn in body)) return;
    ut[namn] = text(body[namn], max);
    if (!ut[namn]) throw new Error(`${visas} saknas`);
  };
  krav('titel', 200, 'Titeln');
  krav('arbetsgivare', 200, 'Arbetsgivaren');
  krav('yrkesroll', 200, 'Yrkesrollen');
  if ('ort' in body) ut.ort = text(body.ort, 100);
  if ('anteckning' in body) ut.anteckning = text(body.anteckning, 5000);
  if ('brev' in body) ut.brev = text(body.brev, 10_000);
  for (const [namn, lista] of [['omfattning', OMFATTNING], ['plats', PLATS], ['annons', ['Ja', 'Nej']]]) {
    if (!(namn in body)) continue;
    if (!lista.includes(body[namn])) throw new Error(`Välj ${lista.join(', ')}`);
    ut[namn] = body[namn];
  }
  if ('lank' in body) {
    ut.lank = webblank(body.lank);
    if (text(body.lank, 500) && !ut.lank) throw new Error('Länken ska börja med https://');
  }
  if ('soktDatum' in body && body.soktDatum) kollaDatum(body.soktDatum, fore.publicerad);
  return ut;
}

export function kollaDatum(datum, publicerad, nu = Date.now()) {
  if (!riktigtDatum(datum)) throw new Error('Datumet går inte att läsa');
  if (datum > idag(nu)) throw new Error('Datumet är i framtiden');
  if (publicerad && datum < publicerad) throw new Error(`Annonsen kom ut först ${publicerad}`);
  return datum;
}

// Ett jobb från n8n. Tar både de nya fälten (roll, chans) och raderna ur den gamla
// tabellen, där betygen ligger som text först i varfor.
export function lasTips(b, nu = Date.now()) {
  const id = text(b?.jobbId ?? b?.id, 60);
  if (!/^[\w-]+$/.test(id)) throw new Error('jobbId saknas');
  const titel = text(b.titel, 200);
  const arbetsgivare = text(b.arbetsgivare, 200);
  if (!titel || !arbetsgivare) throw new Error('titel eller arbetsgivare saknas');
  let varfor = text(b.varfor, 1000);
  const m = varfor.match(/^Roll (\d+)\/10 · Chans (\d+)\/10\n?/);
  if (m) varfor = varfor.slice(m[0].length);
  let saknas = text(b.saknas, 500);
  const s = !saknas && varfor.match(/\n?Saknas: ([\s\S]*)$/);
  if (s) {
    saknas = s[1].trim();
    varfor = varfor.slice(0, s.index).trim();
  }
  const status = GAMLA[b.status] || (STATUS.includes(b.status) ? b.status : 'tips');
  const datum = (x) => (riktigtDatum(text(x, 10)) ? text(x, 10) : '');
  const soktDatum = SOKTA.includes(status) ? datum(b.soktDatum) : '';
  return {
    id, titel, arbetsgivare,
    yrkesroll: text(b.yrkesroll, 200) || titel,
    omfattning: OMFATTNING.includes(b.omfattning) ? b.omfattning : 'Heltid',
    plats: PLATS.includes(b.plats) ? b.plats : 'Sverige',
    ort: text(b.ort, 100),
    annons: b.annons === 'Nej' ? 'Nej' : 'Ja',
    lank: webblank(b.lank),
    publicerad: datum(b.publicerad), sistaDag: datum(b.sistaDag),
    poang: betyg(b.poang), roll: betyg(b.roll ?? m?.[1]), chans: betyg(b.chans ?? m?.[2]),
    varfor, saknas,
    annonstext: text(b.annonstext, 15_000),
    // Sökt utan datum går inte att rapportera, då är det säkrare som tips
    status: SOKTA.includes(status) && !soktDatum ? 'tips' : status,
    soktDatum, svar: null, anteckning: '', brev: '', egen: id.startsWith('egen-'),
    skapad: nu, historik: [],
  };
}

// Samma annons kommer ibland ut igen med nytt nummer
export const nyckel = (j) => `${j.arbetsgivare}|${j.titel}`.toLowerCase().replace(/[^a-zåäö0-9|]/g, '');

export function byttStatus(jobb, body, nu = Date.now()) {
  const { status } = body;
  if (!STATUS.includes(status)) throw new Error('Okänd status');
  const ut = { status };
  if (SOKTA.includes(status)) {
    ut.soktDatum = kollaDatum(body.soktDatum || jobb.soktDatum || idag(nu), jobb.publicerad, nu);
  } else {
    ut.soktDatum = '';
  }
  ut.svar = status === 'svar' ? (body.svar === 'ja' ? 'ja' : 'nej') : null;
  return ut;
}

export const sokta = (lista, manad) => lista
  .filter((j) => arSokt(j) && (j.soktDatum || '').startsWith(manad))
  .sort((a, b) => a.soktDatum.localeCompare(b.soktDatum) || a.skapad - b.skapad);

export const tips = (lista, dag) => lista
  .filter((j) => j.status === 'tips' && (!j.sistaDag || j.sistaDag >= dag))
  .sort((a, b) => (b.poang ?? 0) - (a.poang ?? 0) || (a.sistaDag || '9').localeCompare(b.sistaDag || '9'));

// Fälten i aktivitetsrapporten, i samma ordning som på Arbetsförmedlingens sida
export const rapportfalt = (j) => [
  ['Yrkesroll', j.yrkesroll], ['Arbetsgivaren', j.arbetsgivare], ['Välj omfattning', j.omfattning],
  ['Var finns jobbet?', j.plats], ['Ort', j.ort], ['Svarade du på en annons?', j.annons], ['Datum', j.soktDatum],
].filter(([, v]) => v);

// ---------- Discord ----------

const BLA = 3447003;
const GRON = 3066993;
const GUL = 15844367;
const kort = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const utanKlammer = (s) => s.replace(/[[\]]/g, '');

// 1–14: förra månadens sökta jobb. Resten av månaden: hur det går mot målet.
export function byggDiscord({ jobb, rapporter = {}, sajt, nu = Date.now() }) {
  const dag = idag(nu);
  const nuManad = dag.slice(0, 7);
  const sida = (x) => `${sajt}/#/jobb/${x}`;
  if (Number(dag.slice(8)) <= RAPPORT_SISTA_DAG) {
    const manad = flyttaManad(nuManad, -1);
    if (rapporter[manad]) return []; // redan inskickad
    const lista = sokta(jobb, manad);
    return [
      {
        title: `📋 Aktivitetsrapport för ${manadsnamn(manad)}`, url: sida(`rapport/${manad}`), color: lista.length >= MAL ? GRON : GUL,
        description: `Du sökte **${lista.length} av ${MAL}** jobb. Skicka in senast den ${RAPPORT_SISTA_DAG}:e.\n\n[Öppna listan med kopiera-knappar](${sida(`rapport/${manad}`)})`,
      },
      ...(lista.length ? [{
        color: BLA,
        description: kort(lista.map((j, i) => `**${i + 1}. ${j.yrkesroll}**\n${j.arbetsgivare} · ${j.omfattning} · ${j.ort || j.plats} · ${j.soktDatum}`).join('\n\n'), 4000),
      }] : []),
    ];
  }
  const klara = sokta(jobb, nuManad).length;
  const kvar = Math.max(0, MAL - klara);
  const basta = tips(jobb, dag).slice(0, Math.max(kvar, 0));
  const rader = basta.map((j) => `**${j.poang ?? '–'}/10** [${utanKlammer(j.titel)}](${sida(j.id)}), ${j.arbetsgivare}\nSök senast ${j.sistaDag || 'okänt'}`);
  return [{
    title: `${kvar ? '🎯' : '🎉'} ${klara} av ${MAL} sökta jobb i ${manadsnamn(nuManad)}`, url: `${sajt}/#/jobb`, color: kvar ? GUL : GRON,
    description: kort(!kvar ? 'Målet är nått. Rapporten kommer den 1:a.' : rader.length ? `De bästa tipsen du inte sökt än:\n\n${rader.join('\n\n')}` : 'Inga osökta tips just nu.', 4000),
  }];
}
