// Samlar in allt om en aktie och låter panelen granska den. Används av sajten
// (routes/aktier.js) och av provkommandot (prov.js). Sparar ingenting.
import { bedom, nyckeltal, omBolaget } from './analys.js';
import { hamtaBolag, hamtaChart, hamtaNyheter } from './yahoo.js';
import { kollaRapport } from './sec.js';
import { korPanel } from './panel.js';

// Bolagets senaste rapport hos SEC. Ett bolag som tjänar pengar behöver inte kollas.
// { fel } = därför gick den inte att läsa, null = finns inget att läsa.
async function rapporten(symbol, bolag) {
  if (bolag?.netto > 0 && bolag.kassaflode > 0) return null;
  try {
    return await kollaRapport(symbol);
  } catch (err) {
    console.warn(`[aktier] SEC-rapporten för ${symbol}:`, err.message);
    return { fel: err.message };
  }
}

// vidSteg(id, rapport) anropas när varje agent är klar.
// Ger { resultat, data }. data är det som panelen byggde sitt underlag av.
export async function granskaAktie(symbol, vidSteg) {
  const bolaget = hamtaBolag(symbol).catch((err) => { console.warn(`[aktier] inga bolagssiffror för ${symbol}:`, err.message); return null; });
  const [c, bolag, rapport, rubriker] = await Promise.all([
    hamtaChart(symbol),
    bolaget,
    bolaget.then((b) => rapporten(symbol, b)),
    hamtaNyheter(symbol, 20).catch(() => []),
  ]);
  const tal = nyckeltal(c);
  const nyheter = omBolaget(rubriker, symbol, c.namn).slice(0, 8);
  const data = { symbol, namn: c.namn, valuta: c.valuta, tal, bedomning: bedom(tal), bolag, rapport, nyheter };
  return { resultat: await korPanel(data, vidSteg), data };
}
