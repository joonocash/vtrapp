// Waylaid Crates och Craftsman's Writs: billigaste sättet att fylla en crate, och vilka writs som lönar sig.
import { useState } from 'react';
import { Check } from 'lucide-react';
import { useWow } from './api.js';
import { Fel, GULD, ItemNamn, Laddar, MINUS, PLUS, Panel, Stapel, Tom, Val } from './ui.jsx';
import { pengar } from './format.js';

const HUR = { ah: 'köp på AH', crafta: 'crafta själv', har: 'du har den' };

function Crate({ c }) {
  const [oppen, setOppen] = useState(false);
  const b = c.best;
  return (
    <li className={`rounded-xl bg-ink-high p-4 ${c.locked ? 'opacity-60' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium text-white">{c.name}</div>
          <div className="text-xs text-gray-400">
            {c.favor} Favor{c.locked ? ` · från level ${c.level}` : ''}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="tabular font-semibold" style={{ color: GULD }}>{b ? (b.cost ? pengar(b.cost) : 'har allt') : '–'}</div>
          {c.per_favor != null && <div className="tabular text-xs text-gray-400">{pengar(c.per_favor)}/Favor</div>}
        </div>
      </div>
      <p className="mt-2 text-sm text-gray-200">
        {b ? (
          <>
            <span className="tabular">{b.count}×</span> <ItemNamn item={{ id: b.id, name: b.name }} href={`#/wow/marknad/${b.id}`} />
            {b.have > 0 && <span className="text-[#86efac]"> (du har {b.have})</span>}
          </>
        ) : (
          <span className="text-gray-400">Inget av materialen finns på AH i rätt antal just nu</span>
        )}
      </p>
      <button type="button" aria-expanded={oppen} onClick={() => setOppen(!oppen)} className="mt-1 min-h-[32px] text-xs text-gray-400 hover:text-white">
        {oppen ? 'Dölj' : 'Visa'} alla {c.options.length} alternativ
      </button>
      {oppen && (
        <ul className="mt-1 flex flex-col gap-1 text-[13px]">
          {c.options.map((o) => (
            <li key={o.id} className="flex justify-between gap-3 text-gray-300">
              <span className="min-w-0">
                <span className="tabular">{o.count}×</span> {o.name}
                {o.have > 0 && <span className="text-[#86efac]"> (har {o.have})</span>}
              </span>
              <span className="tabular shrink-0">{o.cost == null ? 'okänt pris' : o.short ? 'för få ute' : pengar(o.cost)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

const NIVAER = [
  { id: 'alla', namn: 'Alla' },
  { id: 'Journeyman', namn: 'Journeyman' },
  { id: 'Expert', namn: 'Expert' },
  { id: 'Artisan', namn: 'Artisan' },
];

function Writs({ data }) {
  const [niva, setNiva] = useState('alla');
  const [klara, setKlara] = useState(false);
  const lista = data.writs.filter((w) => (niva === 'alla' || w.tier === niva) && (klara || !w.done));
  return (
    <Panel
      titel="Craftsman's Writs"
      under="Engångsuppdrag. Netto räknas på det lägsta guldet i börsen"
      className="flex-[1_1_100%]"
      hoger={<Val etikett="Nivå" val={niva} onVal={setNiva} alternativ={NIVAER} />}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-[180px] flex-1">
          <Stapel procent={(data.writs_done / data.writs_total) * 100} etikett={`${data.writs_done} av ${data.writs_total} writs klara`} />
        </div>
        <span className="tabular text-sm text-gray-300">{data.writs_done} av {data.writs_total} klara</span>
        {data.writs_done > 0 && (
          <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-sm text-gray-300">
            <input type="checkbox" checked={klara} onChange={() => setKlara(!klara)} className="h-4 w-4 accent-accent" /> Visa klara
          </label>
        )}
      </div>
      {!data.tracked && <p className="text-[13px] text-gray-400">Vilka du gjort syns när du kört installera.ps1 igen och loggat in en gång.</p>}
      <div className="-mx-1 max-h-[560px] overflow-auto px-1">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-[#131927]">
            <tr className="text-left text-xs text-gray-400">
              <th className="py-2 pr-2 font-medium">Vara</th>
              <th className="hidden px-2 py-2 font-medium sm:table-cell">Yrke</th>
              <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Kostar</th>
              <th className="hidden px-2 py-2 text-right font-medium md:table-cell">Rykte</th>
              <th className="py-2 pl-2 text-right font-medium">Netto</th>
            </tr>
          </thead>
          <tbody>
            {lista.map((w) => (
              <tr key={w.name} className={`border-t border-ink-line align-top ${w.locked || w.done ? 'opacity-60' : ''}`}>
                <td className="py-2.5 pr-2">
                  <span className="inline-flex items-center gap-1.5">
                    {w.done && <Check className="h-4 w-4 shrink-0 text-[#4ade80]" aria-label="Klar" />}
                    <ItemNamn item={{ id: w.id, name: w.name }} href={`#/wow/marknad/${w.id}`} />
                    {w.count > 1 && <span className="tabular text-gray-400">×{w.count}</span>}
                  </span>
                  <span className="block text-xs text-gray-400">
                    {w.tier}{w.locked ? ` · från level ${w.level}` : ''}{w.how ? ` · ${HUR[w.how]}` : ' · finns inte på AH nu'}
                    <span className="sm:hidden">{w.cost ? ` för ${pengar(w.cost)}` : ''}</span>
                  </span>
                </td>
                <td className="hidden px-2 py-2.5 text-gray-300 sm:table-cell">{w.profession}</td>
                <td className="tabular hidden px-2 py-2.5 text-right text-gray-200 sm:table-cell">{w.cost == null ? '–' : pengar(w.cost)}</td>
                <td className="tabular hidden px-2 py-2.5 text-right text-gray-300 md:table-cell">{w.reputation}</td>
                <td className="tabular py-2.5 pl-2 text-right font-semibold" style={{ color: w.net == null ? '#8e99b1' : w.net > 0 ? PLUS : MINUS }}>
                  {w.net == null ? '–' : pengar(w.net, { tecken: true })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!lista.length && <Tom>Inga writs här.</Tom>}
      </div>
    </Panel>
  );
}

export default function Crates() {
  const { data, fel, laddar, ladda } = useWow('supplies');
  const [alla, setAlla] = useState(false);
  if (fel) return <Fel fel={fel} igen={ladda} />;
  if (laddar || !data) return <Laddar rader={6} />;
  const visa = alla ? data.crates : data.crates.slice(0, 9);
  return (
    <div className="flex flex-wrap gap-5">
      <Panel titel="Waylaid Crates" under="Billigast per Merchant's Favor först. Alla alternativ i en crate ger lika mycket" className="flex-[1_1_100%]">
        <ul className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visa.map((c) => (
            <Crate key={c.name} c={c} />
          ))}
        </ul>
        {data.crates.length > 9 && (
          <button type="button" onClick={() => setAlla(!alla)} className="min-h-[44px] self-center rounded-lg px-4 text-sm font-medium text-gray-300 hover:bg-white/5 hover:text-white">
            {alla ? 'Visa färre' : `Visa alla ${data.crates.length}`}
          </button>
        )}
        <p className="text-xs text-gray-400">Lämnas in hos Marcy Baker i Redridge Mountains (9.6, 70.9). Hur mycket Favor Artisan-kistor ger är osäkert.</p>
      </Panel>
      <Writs data={data} />
    </div>
  );
}
