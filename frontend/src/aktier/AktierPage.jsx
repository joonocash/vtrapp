// Aktier-fliken:
//   #/aktier          det du äger och följer
//   #/aktier/usa      vad som rör sig i USA och vilka som ser starka ut
//   #/aktier/koll/…   AI-panelen granskar en aktie innan man köper
//   #/aktier/veckan   veckans aktier: AI:n låtsasköper på måndagen och säljer veckan efter
//   #/aktier/facit    sålda aktier och hur förslagen gått mot S&P 500
import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { anropa, useAktier } from './api.js';
import { kurs } from './format.js';
import { Fel, Knapp } from './ui.jsx';
import { Laddar } from '../wow/ui.jsx';
import Mina from './Mina.jsx';
import Usa from './Usa.jsx';
import Facit from './Facit.jsx';
import Koll from './Koll.jsx';
import Veckan from './Veckan.jsx';

// kort = namnet på smala skärmar, där fyra flikar annars inte får plats
const DELAR = [
  { id: '', namn: 'Mina aktier', kort: 'Mina' },
  { id: 'usa', namn: 'USA just nu', kort: 'USA' },
  { id: 'veckan', namn: 'Veckan', kort: 'Veckan' },
  { id: 'facit', namn: 'Facit', kort: 'Facit' },
];

function Borslage({ marknad }) {
  if (marknad === undefined) return <p className="mt-1 h-5" aria-hidden="true" />;
  const text = !marknad ? 'Får inga kurser från Yahoo just nu' : marknad.oppen ? 'USA-börsen är öppen' : 'USA-börsen är stängd, senaste kurserna visas';
  return (
    <p className="mt-1 flex items-center gap-2 text-sm text-gray-400">
      <span className="h-2 w-2 rounded-full" style={{ background: !marknad ? '#fb923c' : marknad.oppen ? '#4ade80' : '#6b768e' }} aria-hidden="true" />
      {text}
    </p>
  );
}

// Meddelande längst ner efter ett köp eller en försäljning, med ångra-knapp.
function Besked({ besked, stang }) {
  useEffect(() => {
    if (!besked) return undefined;
    const id = setTimeout(stang, besked.angra ? 12_000 : 7_000);
    return () => clearTimeout(id);
  }, [besked, stang]);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--bottomnav-h)+var(--safe-bottom)+12px)] z-50 flex justify-center px-3">
      {besked && (
        <div className="pointer-events-auto flex max-w-lg animate-fade-up items-center gap-2 rounded-xl bg-ink-high py-1.5 pl-4 pr-1.5 text-sm text-white shadow-panel ring-1 ring-ink-line-strong">
          <span className="min-w-0 py-1.5" style={besked.fel ? { color: '#fca5a5' } : undefined}>{besked.text}</span>
          {besked.angra && <Knapp stil="tyst" className="!text-[#9dbbff]" onClick={besked.angra}>Ångra</Knapp>}
          <Knapp stil="tyst" className="!px-2.5" aria-label="Stäng meddelandet" onClick={stang}><X className="h-4 w-4" aria-hidden="true" /></Knapp>
        </div>
      )}
    </div>
  );
}

export default function AktierPage({ sub = '' }) {
  const [del, symbol = ''] = sub.split('/');
  const koll = del === 'koll' && symbol ? symbol.toUpperCase() : '';
  const aktiv = koll ? 'usa' : DELAR.some((d) => d.id === del) ? del : '';
  const oversikt = useAktier('oversikt', 60_000);
  const { ladda } = oversikt;
  const [besked, setBesked] = useState(null);
  const [version, setVersion] = useState(0); // räknas upp så att Usa och Facit hämtar om
  const stang = useCallback(() => setBesked(null), []);

  // Kör ett anrop, hämtar om och visar besked. Ger true om det gick.
  const gor = useCallback(async (fn, klart) => {
    try {
      const svar = await fn();
      setBesked(klart ? klart(svar) : null);
      await ladda();
      setVersion((v) => v + 1);
      return true;
    } catch (e) {
      setBesked({ text: e.name === 'AbortError' ? 'Servern svarade inte i tid' : e.message, fel: true });
      return false;
    }
  }, [ladda]);

  const kop = useCallback((ticker, plan) => gor(
    () => anropa('kop', 'POST', { symbol: ticker, plan }),
    ({ kop: k, oppen }) => ({
      text: `${k.symbol} sparad på ${kurs(k.kurs, k.valuta)}${oppen === false ? ' (senaste kursen, börsen är stängd)' : ''}`,
      angra: () => gor(() => anropa(`innehav/${k.id}`, 'DELETE'), () => ({ text: `Köpet av ${k.symbol} är borttaget` })),
    }),
  ), [gor]);

  const salj = useCallback((rad) => gor(
    () => anropa(`salj/${rad.id}`, 'POST'),
    ({ sald }) => ({
      text: `${sald.symbol} såld på ${kurs(sald.saljkurs, sald.valuta)}`,
      angra: () => gor(() => anropa(`salda/${sald.id}/angra`, 'POST'), () => ({ text: `${sald.symbol} är tillbaka bland dina aktier` })),
    }),
  ), [gor]);

  const atgarder = {
    kop,
    salj,
    ratta: (id, falt) => gor(() => anropa(`innehav/${id}`, 'PATCH', falt)),
    folj: (symboler) => gor(() => anropa('folj', 'POST', { symboler }), (s) => ({
      text: [s.tillagda.length && `Följer ${s.tillagda.join(', ')}`, s.saknas.length && `Hittar inte ${s.saknas.join(', ')}`].filter(Boolean).join('. '),
      fel: !s.tillagda.length,
    })),
    slutaFolja: (ticker) => gor(() => anropa(`folj/${encodeURIComponent(ticker)}`, 'DELETE')),
    sparaLank: (ticker, lank) => gor(() => anropa(`avanza/${encodeURIComponent(ticker)}`, 'PUT', { lank }), () => ({ text: `Avanza-länken till ${ticker} är sparad` })),
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-tight text-white sm:text-[30px]">Aktier</h1>
          <Borslage marknad={oversikt.data ? oversikt.data.marknad : undefined} />
        </div>
        <nav aria-label="Delar av Aktier-fliken" className="w-full sm:w-auto">
          <ul className="flex gap-1 rounded-xl bg-white/[0.03] p-1 ring-1 ring-ink-line">
            {DELAR.map((d) => (
              <li key={d.id} className="flex flex-1 sm:flex-none">
                <a
                  href={`#/aktier${d.id ? `/${d.id}` : ''}`}
                  aria-current={d.id === aktiv ? 'page' : undefined}
                  className={`flex min-h-[44px] flex-1 items-center justify-center whitespace-nowrap rounded-lg px-2 text-sm font-medium transition-colors sm:px-3.5 ${
                    d.id === aktiv ? 'bg-accent-soft text-white' : 'text-gray-300 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <span className="sm:hidden">{d.kort}</span>
                  <span className="hidden sm:inline">{d.namn}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      {aktiv === '' && (oversikt.data ? (
        <Mina data={oversikt.data} {...atgarder} />
      ) : oversikt.fel ? (
        <Fel fel={oversikt.fel} igen={ladda} />
      ) : (
        <Laddar rader={5} />
      ))}
      {koll && <Koll key={koll} symbol={koll} version={version} {...atgarder} />}
      {aktiv === 'usa' && !koll && <Usa version={version} {...atgarder} />}
      {aktiv === 'veckan' && <Veckan version={version} kop={kop} sparaLank={atgarder.sparaLank} />}
      {aktiv === 'facit' && <Facit version={version} />}
      <Besked besked={besked} stang={stang} />
    </div>
  );
}
