// Kön till AI-panelen. Delas av USA-fliken, kvällens Discord-text och veckans aktier,
// så att panelen bara granskar en aktie i taget, hur många som än vill ha svar.
import { lager, spara } from './lager.js';
import { granskaAktie } from './granska.js';
import { slutsats } from './panel.js';

export const jobb = new Map(); // symbol -> { start, steg, lofte } medan panelen jobbar
export const fel_ = new Map(); // symbol -> senaste felet, tills någon försöker igen
let panelKo = Promise.resolve(); // en aktie i taget, annars räcker inte Groqs gratiskvot
const FARSK_MS = 30 * 60_000;

async function granska(symbol, steg) {
  const { resultat: resultat_ } = await granskaAktie(symbol, (id, rapport) => { steg[id] = rapport; });
  lager.panel[symbol] = resultat_;
  // Spara de 60 senaste
  const gamla = Object.values(lager.panel).sort((a, b) => b.tid - a.tid).slice(60);
  for (const g of gamla) delete lager.panel[g.symbol];
  spara();
  return resultat_;
}

// Ger löftet om ett resultat. Återanvänder ett pågående jobb och ett färskt svar.
export function panel(symbol, { igen = false, nyareAn = Date.now() - FARSK_MS } = {}) {
  if (jobb.has(symbol)) return jobb.get(symbol).lofte;
  if (!igen && lager.panel[symbol]?.tid >= nyareAn) return Promise.resolve(lager.panel[symbol]);
  const steg = {};
  fel_.delete(symbol);
  const lofte = panelKo.then(() => granska(symbol, steg))
    .catch((err) => {
      console.warn(`[aktier] panelen för ${symbol}:`, err.message);
      fel_.set(symbol, err.message);
      throw err;
    })
    .finally(() => jobb.delete(symbol));
  panelKo = lofte.catch(() => {});
  jobb.set(symbol, { start: Date.now(), steg, lofte });
  lofte.catch(() => {}); // felet visas via GET, det ska inte krascha servern
  return lofte;
}

// Det som får plats på ett kort och i Discord.
export function panelKort(symbol) {
  const p = lager.panel[symbol];
  if (!p || Date.now() - p.tid > 3 * 86_400_000) return null; // äldre än tre dagar säger inget
  // Var varningen kom ifrån: "varning i rapporten" eller "varning i nyheterna"
  return { bast: slutsats(p), tid: p.tid, varning: p.rapport?.citat ? 'rapporten' : p.varning ? 'nyheterna' : null };
}

