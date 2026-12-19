// Bygger texten som n8n skickar till Discord varje kväll. Ren funktion.

const MAX = 1900; // Discord tar högst 2000 tecken per meddelande

const sv = (x, dec) => x.toFixed(dec).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const kurs = (x, valuta) => (valuta === 'USD' ? `$${sv(x, 2)}` : `${sv(x, 2)} ${valuta}`);
export const pct = (x) => (x == null ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${sv(Math.abs(x), 1)} %`);
const prick = (x) => (x == null ? '⚪' : x > 0 ? '🟢' : x < 0 ? '🔴' : '⚪');
// <…> runt länken gör att Discord inte visar en stor förhandsvisning
const lank = (r) => `[${r.symbol}](<${r.avanza}>)`;

function siffror(t) {
  const delar = [];
  if (t.hog != null && t.lag != null) delar.push(`hög ${sv(t.hog, 2)} / låg ${sv(t.lag, 2)}`);
  if (t.relVolym != null) delar.push(`volym ${sv(t.relVolym, 1)}× normalt${t.relVolym >= 2 ? ' 🔥' : ''}`);
  return delar.length ? `\n-# ${delar.join(' · ')}` : '';
}

const MANADER = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const datum = (d) => `${Number(d.slice(8))} ${MANADER[Number(d.slice(5, 7)) - 1]}`;

export function byggDiscord({ dag, innehav, foljer, kandidater }) {
  const block = [`## 📊 USA-börsen ${datum(dag)}`];
  block.push('**💼 Mina aktier**');
  if (!innehav.length) block.push('Inga köp registrerade.');
  for (const r of innehav) {
    if (!r.tal) { block.push(`⚪ **${lank(r)}** fick ingen kurs från Yahoo`); continue; }
    const sek = r.procentSek != null ? ` (${pct(r.procentSek)} i kronor)` : '';
    block.push(`${prick(r.procent)} **${lank(r)}** ${kurs(r.tal.kurs, r.valuta)} · idag ${pct(r.tal.idag)} · **sen köp ${pct(r.procent)}**${sek}${siffror(r.tal)}`);
  }
  if (foljer.length) {
    block.push('**👀 Följer**');
    for (const r of foljer) {
      block.push(r.tal
        ? `${prick(r.tal.idag)} **${lank(r)}** ${kurs(r.tal.kurs, r.valuta)} · idag ${pct(r.tal.idag)}${siffror(r.tal)}`
        : `⚪ **${lank(r)}** fick ingen kurs från Yahoo`);
    }
  }
  if (kandidater.length) {
    block.push('**🧗 Starka just nu**');
    for (const r of kandidater) {
      block.push(`**${lank(r)}** ${kurs(r.tal.kurs, r.valuta)} · ${r.poang} poäng${r.varning ? ' ⚠️' : ''}\n-# För: ${r.varfor}\n-# Emot: ${r.emot}`);
    }
    block.push('-# Regler och historik, ingen garanti att de stiger.');
  }

  // Dela upp så att varje meddelande får plats, aldrig mitt i en aktie.
  const delar = [''];
  for (const b of block) {
    const sist = delar[delar.length - 1];
    if (sist && sist.length + b.length + 1 > MAX) delar.push(b.slice(0, MAX));
    else delar[delar.length - 1] = sist ? `${sist}\n${b}` : b.slice(0, MAX);
  }
  return delar;
}
