// Provar panelen på flera aktier och skriver ut allt som text: vad agenterna fick veta, vad
// de svarade, vilken modell det var och hur lång tid den tog. Sparar ingenting på sajten.
//
//   cd ~/vtrapp/backend && node src/aktier/prov.js ASTI PANW ASTS
import 'dotenv/config';
import { lasSymboler } from './analys.js';
import { aiPa } from './ai.js';
import { granskaAktie } from './granska.js';
import { byggUnderlag, NAMN, slutsats } from './panel.js';

const symboler = lasSymboler(process.argv.slice(2).join(' ') || 'ASTI PANW ASTS');
const skriv = (...rader) => console.log(rader.join('\n'));
const sek = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
const vem = (av) => (av ? `${av.modell}, ${sek(av.ms)}${av.byte ? ` (${av.byte})` : ''}` : 'ingen AI');
const okanda = (x) => (x?.length ? `\n    OBS, finns inte i underlaget: ${x.join(', ')}` : '');

if (!aiPa()) {
  skriv('GROQ_API_KEY saknas. Stå i ~/vtrapp/backend när du kör kommandot.');
  process.exit(1);
}

for (const symbol of symboler) {
  const start = Date.now();
  try {
    const { resultat: r, data } = await granskaAktie(symbol);
    const u = byggUnderlag(data);
    skriv(
      `\n===== ${symbol} ${data.namn} =====`,
      `Svar: ${slutsats(r)}. Tog ${sek(Date.now() - start)}.`,
      ...['veckor', 'lang'].map((k) => `  ${k}: ${r[k].omdome}${r[k].sankt.length ? ` (sänkt: ${r[k].sankt.join('; ')})` : ''}\n    ${r[k].text}`),
      `  ändrar sig: ${r.andrar}`,
      `  Chefen: ${vem(r.av)}${okanda(r.okanda)}`,
      ...r.rapporter.map((x) => (x.fel ? `  ${NAMN[x.id]}: FEL ${x.fel}` : `  ${NAMN[x.id]} [${x.allvar ? `allvar ${x.allvar}` : x.betyg}${x.varning ? `, varnar: ${x.varning}` : ''}] ${vem(x.av)}\n    ${x.text}${okanda(x.okanda)}`)),
      `  SEC: ${!r.rapport ? 'behövdes inte eller finns inte' : r.rapport.fel || `${r.rapport.typ} ${r.rapport.datum}, ${r.rapport.citat ? `"${r.rapport.citat}"` : 'ingen varning'}`}`,
      '--- underlaget ---', u.bolag || '(inga bolagssiffror)', '-', u.kurs, '-', u.nyheter || '(inga nyheter)',
    );
  } catch (err) {
    skriv(`\n===== ${symbol} =====`, `Gick inte: ${err.message}`);
  }
}
process.exit(0);
