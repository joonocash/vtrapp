// Räkning och texter för Jobb-fliken. Ingen React här, så att det går att testa.

export const KOLUMNER = [
  { id: 'tips', namn: 'Tips', tom: 'Inga tips just nu. Nya kommer på morgonen.' },
  { id: 'sokt', namn: 'Sökt', tom: 'Här hamnar jobben när du tryckt Jag har sökt.' },
  { id: 'intervju', namn: 'Intervju', tom: 'Flytta hit ett jobb när du blivit kallad.' },
  { id: 'svar', namn: 'Svar', tom: 'Här samlas beskeden.' },
];

export const STATUSTEXT = {
  tips: 'Tillbaka bland tipsen', sokt: 'Sökt', intervju: 'Kallad till intervju', svar: 'Fick svar', nej: 'Bortvalt',
};

const utc = (d) => Date.parse(`${d}T12:00:00Z`);
export const dagarMellan = (fran, till) => Math.round((utc(till) - utc(fran)) / 86_400_000);

export const arSokt = (j) => ['sokt', 'intervju', 'svar'].includes(j.status);
export const harGattUt = (j, idag) => j.status === 'tips' && Boolean(j.sistaDag) && j.sistaDag < idag;

// Hur bråttom det är: niva 2 = idag eller imorgon, 1 = inom en vecka, 0 = lugnt
export function sista(j, idag) {
  if (!j.sistaDag) return { text: 'Inget slutdatum', niva: 0 };
  const n = dagarMellan(idag, j.sistaDag);
  if (n < 0) return { text: 'Ansökan stängd', niva: 0 };
  if (n === 0) return { text: 'Sista dagen idag', niva: 2 };
  if (n === 1) return { text: 'Sista dagen imorgon', niva: 2 };
  return { text: n <= 14 ? `${n} dagar kvar` : `Senast ${kortDag(j.sistaDag)}`, niva: n <= 7 ? 1 : 0 };
}

export const kortDag = (d) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'UTC', day: 'numeric', month: 'short' }).format(utc(d)).replace('.', '');
export const manadsnamn = (m) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'UTC', month: 'long' }).format(utc(`${m}-15`));
export const manadAr = (m) => `${manadsnamn(m)} ${m.slice(0, 4)}`;

export function flyttaManad(m, n) {
  const [ar, man] = m.split('-').map(Number);
  return new Date(Date.UTC(ar, man - 1 + n, 15)).toISOString().slice(0, 7);
}

export function forHurLangeSen(datum, idag) {
  const n = dagarMellan(datum, idag);
  return n <= 0 ? 'idag' : n === 1 ? 'igår' : `för ${n} dagar sedan`;
}

export const sokta = (jobb, manad) => jobb
  .filter((j) => arSokt(j) && j.soktDatum?.startsWith(manad))
  .sort((a, b) => a.soktDatum.localeCompare(b.soktDatum) || a.skapad - b.skapad);

// Vad som ligger i varje kolumn, i den ordning det ska visas
export function kolumner(jobb, idag) {
  const nyast = (a, b) => (b.soktDatum || '').localeCompare(a.soktDatum || '') || b.skapad - a.skapad;
  return {
    tips: jobb.filter((j) => j.status === 'tips' && !harGattUt(j, idag))
      .sort((a, b) => (b.poang ?? 0) - (a.poang ?? 0) || (a.sistaDag || '9').localeCompare(b.sistaDag || '9')),
    sokt: jobb.filter((j) => j.status === 'sokt').sort(nyast),
    intervju: jobb.filter((j) => j.status === 'intervju').sort(nyast),
    svar: jobb.filter((j) => j.status === 'svar').sort(nyast),
  };
}

// Fälten på Arbetsförmedlingens sida, i samma ordning. kopiera = det är ett textfält
export const rapportfalt = (j) => [
  { namn: 'Yrkesroll', varde: j.yrkesroll, kopiera: true },
  { namn: 'Arbetsgivaren', varde: j.arbetsgivare, kopiera: true },
  { namn: 'Välj omfattning', varde: j.omfattning },
  { namn: 'Var finns jobbet?', varde: j.plats },
  { namn: 'Sök och välj ort', varde: j.ort, kopiera: true },
  { namn: 'Svarade du på en annons?', varde: j.annons },
  { namn: 'Vilket datum sökte du?', varde: j.soktDatum, kopiera: true },
].filter((f) => f.varde);
