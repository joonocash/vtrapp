// Bygger texten som n8n skickar till Discord varje kväll. Ren funktion.
// Symbolerna är samma som i det gamla n8n-flödet "Daily Börsöversikten".

const MAX = 1900; // Discord tar högst 2000 tecken per meddelande

const sv = (x, dec) => x.toFixed(dec).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const kurs = (x, valuta) => (valuta === 'USD' ? `$${sv(x, 2)}` : `${sv(x, 2)} ${valuta}`);
export const pct = (x) => (x == null ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}${sv(Math.abs(x), 1)} %`);

// Dagens rörelse: 🚀 från +3 %, 💥 från −3 %
export const rorelse = (x) => (x == null ? '⚪' : x >= 3 ? '🚀' : x >= 0 ? '🟢' : x > -3 ? '🔴' : '💥');
// Volym mot normalt: 🔥 från tre gånger, 😴 vid en tredjedel eller mindre
const volym = (x) => `volym ${x >= 3 ? '🔥' : x <= 0.3 ? '😴' : ''}${sv(x, 1)}×`;

// "AST SpaceMobile, Inc." -> "AST SpaceMobile"
export function kortNamn(namn, symbol) {
  const n = String(namn || '')
    .replace(/[[\]()*_`~|<>]/g, '') // tecken som Discord tolkar som formatering
    .replace(/,?\s+(Inc|Incorporated|Corp|Corporation|Co|Company|Ltd|Limited|Holdings|PLC|N\.V|S\.A)\.?$/i, '')
    .trim();
  return !n || n.toUpperCase() === symbol ? '' : ` ${n.length > 28 ? `${n.slice(0, 27).trim()}…` : n}`;
}

// AI-text bygger på nyheter från nätet. Den får aldrig kunna pinga hela servern.
export const utanPing = (t) => String(t ?? '').replace(/@(everyone|here)/gi, '@\u200b$1').replace(/<@/g, '<\u200b@');

// <…> runt länkarna gör att Discord inte visar stora förhandsvisningar
const aktie = (r) => `**[${r.symbol}](<${r.avanza}>)**${kortNamn(r.namn, r.symbol)}`;
const pris = (r) => `${kurs(r.tal.kurs, r.valuta)} (${pct(r.tal.idag)})`;

function siffror(r) {
  const t = r.tal;
  const delar = [];
  if (t.hog != null && t.lag != null) delar.push(`H ${sv(t.hog, 2)} / L ${sv(t.lag, 2)}`);
  if (t.relVolym != null) delar.push(volym(t.relVolym));
  delar.push(`[graf](<https://finance.yahoo.com/quote/${encodeURIComponent(r.symbol)}>)`);
  return `\n-# ${delar.join(' · ')}`;
}

// Vad panelen tyckte att aktien passar för
export const PASSAR = {
  veckor: '⏱️ passar några veckor',
  lang: '🌳 passar ett år eller mer',
  bada: '⏱️🌳 passar både kort och långt',
  tveksam: '🤔 panelen tvekar',
  inget: '✋ panelen avstår',
};
function plan(r) {
  if (!r.plan) return '';
  const dag_ = `dag ${r.dagar + 1}`;
  if (r.plan === 'lang') return `\n-# 🌳 Plan: ett år eller mer, ${dag_}`;
  return r.dagar > 56 ? `\n-# ⏰ Planen var några veckor, nu är det ${dag_}. Dags att bestämma sig?` : `\n-# ⏱️ Plan: några veckor, ${dag_}`;
}

const MANADER = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const datum = (d) => `${Number(d.slice(8))} ${MANADER[Number(d.slice(5, 7)) - 1]}`;

export function byggDiscord({ dag, innehav, foljer, kandidater, slut = [] }) {
  const utan = (r) => `⚠️ ${aktie(r)} – ingen data från Yahoo`;
  const block = [`## 📊 Börsöversikt ${datum(dag)}`, '**💼 Mina aktier**'];
  if (!innehav.length) block.push('Inga köp registrerade.');
  for (const r of innehav) {
    if (!r.tal) { block.push(utan(r)); continue; }
    const sek = r.procentSek != null ? `, ${pct(r.procentSek)} i kronor` : '';
    block.push(`${rorelse(r.tal.idag)} ${aktie(r)} · ${pris(r)} · **sen köp ${pct(r.procent)}**${sek}${plan(r)}${siffror(r)}`);
  }
  if (foljer.length) {
    block.push('**👀 Följer**');
    for (const r of foljer) block.push(r.tal ? `${rorelse(r.tal.idag)} ${aktie(r)} · ${pris(r)}${siffror(r)}` : utan(r));
  }
  if (kandidater.length) {
    block.push('**🧗 Starka just nu**');
    for (const r of kandidater) {
      block.push(`${rorelse(r.tal.idag)} ${aktie(r)} · ${pris(r)} · ${r.poang} poäng${r.bast ? ` · ${PASSAR[r.bast]}` : ''}${r.varning ? ' ⚠️' : ''}\n-# För: ${utanPing(r.varfor)}\n-# Emot: ${utanPing(r.emot)}`);
    }
    block.push(`-# ${kandidater.some((r) => r.bast) ? 'Regler, historik och AI' : 'Regler och historik'}, ingen garanti att de stiger.`);
  }

  return delaUpp([...block, ...slut]);
}

// Dela upp så att varje meddelande får plats, aldrig mitt i en aktie.
export function delaUpp(block) {
  const delar = [''];
  for (const b of block) {
    const sist = delar[delar.length - 1];
    if (sist && sist.length + b.length + 1 > MAX) delar.push(b.slice(0, MAX));
    else delar[delar.length - 1] = sist ? `${sist}\n${b}` : b.slice(0, MAX);
  }
  return delar;
}
