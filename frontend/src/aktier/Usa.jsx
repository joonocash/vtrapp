// USA just nu: aktier som ser starka ut enligt reglerna, och vad som rör sig mest idag.
import { useEffect, useState } from 'react';
import { Check, Eye, TriangleAlert } from 'lucide-react';
import { useAktier } from './api.js';
import { klocka, kurs, tal } from './format.js';
import { AvanzaKnapp, Fel, Knapp, KollKnapp, Procent, SparaLank } from './ui.jsx';
import { Laddar, Panel, Sparkline, Stapel, Tom, Val } from '../wow/ui.jsx';

function Kandidat({ rad, dagText, kop, folj, sparaLank }) {
  const [upptagen, setUpptagen] = useState(false);
  const [letar, setLetar] = useState(false);
  return (
    <li className="panel flex flex-col gap-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-semibold text-white">{rad.symbol}</h3>
          <p className="truncate text-[13px] text-gray-400">{rad.namn}</p>
        </div>
        <div className="tabular shrink-0 text-right">
          <p className="font-medium text-white">{kurs(rad.tal.kurs, rad.valuta)}</p>
          <p className="text-[13px]"><Procent x={rad.tal.idag} /> <span className="text-gray-400">{dagText}</span></p>
        </div>
      </div>
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="mb-1.5 text-xs text-gray-400"><span className="tabular text-sm font-semibold text-white">{rad.poang}</span> av 100 poäng</p>
          <Stapel procent={rad.poang} etikett={`${rad.poang} av 100 poäng`} />
        </div>
        <Sparkline varden={rad.tal.kurva} bredd={90} etikett={`${rad.symbol} senaste tre månaderna`} />
      </div>
      <dl className="flex flex-col gap-2 text-sm">
        <div><dt className="text-xs font-medium text-[#86efac]">För</dt><dd className="text-gray-200">{rad.varfor}</dd></div>
        <div>
          <dt className="flex items-center gap-1 text-xs font-medium text-[#fca5a5]">Emot{rad.panel?.varning && <><TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" /> varning i {rad.panel.varning}</>}</dt>
          <dd className="text-gray-200">{rad.emot}</dd>
        </div>
      </dl>
      {rad.nyheter?.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-[13px]">
          {rad.nyheter.map((n) => (
            <li key={n.lank}><a href={n.lank} target="_blank" rel="noreferrer" className="text-gray-300 underline decoration-gray-600 underline-offset-2 hover:text-white" lang="en">{n.rubrik}</a>{n.kalla && <span className="text-gray-400"> · {n.kalla}</span>}</li>
          ))}
        </ul>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        <KollKnapp rad={rad} stil="stark" className="w-full" />
        <AvanzaKnapp rad={rad} onSok={() => setLetar(true)} className="flex-1" />
        <Knapp className="flex-1" disabled={upptagen} onClick={async () => { setUpptagen(true); await kop(rad.symbol); setUpptagen(false); }}>
          {rad.ager && <Check className="h-4 w-4 text-[#4ade80]" aria-hidden="true" />}{rad.ager ? 'Köpt, köp mer' : 'Jag köpte'}
        </Knapp>
        {!rad.foljer && !rad.ager && <Knapp stil="tyst" className="!px-3" aria-label={`Följ ${rad.symbol}`} onClick={() => folj(rad.symbol)}><Eye className="h-4 w-4" aria-hidden="true" /></Knapp>}
      </div>
      {letar && !rad.harLank && <SparaLank rad={rad} sparaLank={sparaLank} stang={() => setLetar(false)} />}
    </li>
  );
}

const VAL = [
  { id: 'upp', namn: 'Stiger' },
  { id: 'mest', namn: 'Handlas mest' },
  { id: 'ner', namn: 'Faller' },
];

export default function Usa({ version, kop, folj, sparaLank }) {
  const { data, fel, ladda } = useAktier('forslag', (d) => (d?.pagar ? 8_000 : 300_000));
  const [val, setVal] = useState('upp');
  useEffect(() => { if (version) ladda(); }, [version, ladda]);

  if (!data) {
    return fel ? <Fel fel={fel} igen={ladda} /> : (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-gray-400" role="status">Går igenom USA-börsen. Första gången kan det ta upp till en minut.</p>
        <Laddar rader={6} />
      </div>
    );
  }
  const rorelser = data.rorelser[val];
  return (
    <div className="flex flex-col gap-7">
      <section aria-label="Starka just nu" className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-[19px] font-semibold text-white">Starka just nu</h2>
          <p className="mt-1 max-w-2xl text-sm text-gray-400">
            {data.antal} aktier poängsatta klockan {klocka(data.uppdaterad)} på trend, styrka, närhet till årshögsta och volym. Sådant som redan rusat sållas bort. Reglerna ser bara kursen, så de säger mest något om de närmaste veckorna. Tryck på Koll innan köp för att se om aktien också håller på längre sikt.
          </p>
          {!data.helaUsa && <p className="mt-2 text-sm text-[#fdba74]">Yahoos listor gick inte att nå, så just nu kollas bara cirka 60 stora bolag.</p>}
        </div>
        {data.kandidater.length ? (
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{data.kandidater.map((r) => <Kandidat key={r.symbol} rad={r} dagText={data.marknad?.handelsdag ? 'idag' : 'senast'} kop={kop} folj={folj} sparaLank={sparaLank} />)}</ul>
        ) : (
          <Tom>Inget når 60 poäng just nu. Det händer när börsen är svag, och då är det ofta bäst att vänta.</Tom>
        )}
      </section>

      <Panel titel="Rör sig mest" under={`${data.marknad?.handelsdag ? 'Idag' : 'Senaste handelsdagen'}. Aktier över 2 dollar i bolag värda minst 300 miljoner dollar.`} hoger={<Val etikett="Lista" alternativ={VAL} val={val} onVal={setVal} />}>
        {rorelser.length ? (
          <ul className="grid gap-x-8 md:grid-cols-2">
            {rorelser.map((r) => (
              <li key={r.symbol} className="flex items-center gap-3 border-t border-ink-line py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-white">{r.symbol}</p>
                  <p className="truncate text-[13px] text-gray-400">{r.namn}</p>
                </div>
                <div className="tabular text-right text-sm">
                  <p className="text-gray-200">{kurs(r.kurs)} <Procent x={r.idag} /></p>
                  <p className="text-xs text-gray-400">{r.relVolym != null ? `volym ${tal(r.relVolym, 1)}× normalt` : '\u00a0'}</p>
                </div>
                <KollKnapp rad={r} stil="tyst" bara className="!px-3" />
                <AvanzaKnapp rad={r} stil="tyst" liten className="!px-3" />
              </li>
            ))}
          </ul>
        ) : (
          <Tom>Inget att visa just nu.</Tom>
        )}
      </Panel>
    </div>
  );
}
