// Facit: hur dina sålda aktier och sajtens förslag har gått, jämfört med S&P 500.
import { useEffect } from 'react';
import { useAktier } from './api.js';
import { dag, kurs, procent } from './format.js';
import { Fel, Procent } from './ui.jsx';
import { Laddar, Panel, Ruta, Tom } from '../wow/ui.jsx';

function Prov({ titel, f, vantar }) {
  if (!f.antal) return <Ruta etikett={titel} varde="–" under={vantar} farg="#b4bdd0" />;
  const skillnad = f.aktie - f.index;
  return (
    <Ruta
      etikett={titel}
      varde={procent(f.aktie)}
      farg={skillnad >= 0 ? '#4ade80' : '#f87171'}
      under={`S&P 500 ${procent(f.index)}. ${Math.round(f.slogIndex)} % av ${f.antal} förslag slog index`}
    />
  );
}

export default function Facit({ version }) {
  const { data, fel, ladda } = useAktier('facit');
  useEffect(() => { if (version) ladda(); }, [version, ladda]);
  if (!data) return fel ? <Fel fel={fel} igen={ladda} /> : <Laddar rader={4} />;
  return (
    <div className="flex flex-col gap-5">
      <Panel titel="Hur har förslagen gått?" under="Varje kväll sparas dagens fem bästa förslag. Sedan jämförs de med att bara köpa hela S&P 500.">
        <div className="grid gap-3 sm:grid-cols-2">
          <Prov titel="Efter en vecka, i snitt" f={data.vecka} vantar="Kommer efter 5 handelsdagar" />
          <Prov titel="Efter en månad, i snitt" f={data.manad} vantar="Kommer efter 20 handelsdagar" />
        </div>
        {(data.panelJa.antal > 0 || data.panelNej.antal > 0) && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Prov titel="När panelen sa ja på några veckor, efter en månad" f={data.panelJa} vantar="Inga än" />
            <Prov titel="När panelen tvekade eller sa nej, efter en månad" f={data.panelNej} vantar="Inga än" />
          </div>
        )}
        <p className="text-xs text-gray-400">
          {data.dagar ? `${data.dagar} ${data.dagar === 1 ? 'dag sparad' : 'dagar sparade'}. ` : ''}
          Före avgifter, i dollar. Det behövs några månader innan siffrorna säger något.
        </p>
      </Panel>

      <Panel titel="Sålda aktier" under="Resultat från att du tryckte Jag köpte tills du tryckte Jag sålde.">
        {data.salda.length ? (
          <ul className="flex flex-col">
            {data.salda.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-ink-line py-3 first:border-0 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white">{r.symbol}</p>
                  <p className="tabular text-[13px] text-gray-400">{kurs(r.kopkurs, r.valuta)} {dag(r.tid)} till {kurs(r.saljkurs, r.valuta)} {dag(r.saljtid)}</p>
                </div>
                <div className="text-right">
                  <Procent x={r.procent} className="font-display text-lg font-semibold" />
                  <p className="text-xs text-gray-400">S&P 500 samma tid {procent(r.index)}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Tom>Inga sålda aktier än.</Tom>
        )}
      </Panel>
    </div>
  );
}
