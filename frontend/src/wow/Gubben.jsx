// Gubben: utrustningen plats för plats med uppgraderingar från AH.
import { useEffect, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { useWow } from './api.js';
import { Fel, GULD, ItemNamn, Laddar, Panel, Tom } from './ui.jsx';
import { kvalitetsfarg, pengar } from './format.js';

function Utrustning() {
  const { data, fel, laddar, ladda } = useWow('gear');
  const [vald, setVald] = useState(null);

  useEffect(() => {
    if (!data?.slots?.length || vald) return;
    const forsta = data.slots.find((s) => s.upgrades.length) || data.slots[0];
    setVald(forsta.slot);
  }, [data, vald]);

  if (fel) return <Fel fel={fel} igen={ladda} />;
  if (laddar || !data) {
    return (
      <Panel titel="Utrustning" className="flex-[2_1_640px]">
        <Laddar rader={6} />
      </Panel>
    );
  }
  if (!data.slots.length) {
    return (
      <Panel titel="Utrustning" className="flex-[2_1_640px]">
        <Tom>Jag vet inte vilken gubbe du kör. Kör <code className="text-gray-200">/koppla</code> i Discord.</Tom>
      </Panel>
    );
  }
  const plats = data.slots.find((s) => s.slot === vald) || data.slots[0];
  const harUtrustning = data.slots.some((s) => s.item);

  return (
    <>
      <Panel
        titel="Utrustning"
        under={
          harUtrustning
            ? 'Gröna pilar = bättre och billigt på AH just nu. Klicka på en plats.'
            : 'Utrustningen hämtas från Blizzard efter att du loggat ut.'
        }
        className="flex-[2_1_640px]"
      >
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {data.slots.map((s) => {
            const ar = s.slot === plats.slot;
            const farg = s.item ? kvalitetsfarg(s.item.quality) : '#4d5770';
            const basta = s.upgrades[0];
            return (
              <button
                key={s.slot}
                type="button"
                aria-pressed={ar}
                onClick={() => setVald(s.slot)}
                className={`flex min-h-[56px] items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${
                  ar ? 'bg-[#1d2740] ring-2 ring-inset ring-accent' : 'bg-ink-high hover:bg-[#1d2740]'
                }`}
              >
                <span
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-[9px] bg-ink text-xs font-semibold"
                  style={{ color: farg, boxShadow: `inset 0 0 0 2px ${farg}` }}
                  aria-hidden="true"
                >
                  {s.label.slice(0, 2)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-gray-400">{s.label}</span>
                  <span className="block truncate font-medium" style={{ color: s.item ? farg : '#8e99b1' }}>
                    {s.item ? s.item.name || `Item ${s.item.id}` : 'Inget'}
                  </span>
                </span>
                {basta && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#4ade80]/15 px-2 py-1 text-xs font-semibold text-[#86efac]">
                    <ArrowUp className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                    {Math.round(basta.gain)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel className="flex-[1_1_320px]">
        <div>
          <p className="text-xs font-medium text-gray-400">{plats.label}</p>
          <h2 className="mt-0.5 font-display text-[19px] font-semibold" style={{ color: plats.item ? kvalitetsfarg(plats.item.quality) : '#ffffff' }}>
            {plats.item ? plats.item.name || `Item ${plats.item.id}` : 'Tom plats'}
          </h2>
          {plats.item?.stats && <p className="mt-1 text-[13px] text-gray-300">{plats.item.stats}</p>}
        </div>
        <div className="h-px bg-ink-line" />
        <h3 className="text-[13px] font-semibold text-white">
          På AH nu, för {data.char?.class || 'din klass'} lvl {data.info?.level ?? '?'}–{(data.info?.level ?? 0) + 2}
        </h3>
        {plats.upgrades.length ? (
          <ul className="flex flex-col gap-2">
            {plats.upgrades.map((u) => (
              <li key={u.id} className="flex items-center gap-3 rounded-xl bg-ink-high p-2.5">
                <div className="min-w-0 flex-1">
                  <ItemNamn item={u} />
                  <div className="text-xs text-gray-400">
                    {u.stats}
                    {u.req > (data.info?.level ?? 0) ? ` · kräver lvl ${u.req}` : ''}
                  </div>
                </div>
                <div className="text-right">
                  <div className="tabular font-semibold" style={{ color: GULD }}>{pengar(u.price)}</div>
                  <div className="text-xs text-[#86efac]">+{Math.round(u.gain)} poäng</div>
                  {!u.affordable && <div className="text-xs text-gray-400">har inte råd än</div>}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <Tom>Inget billigt som är bättre just nu.</Tom>
        )}
        <p className="mt-auto text-xs text-gray-400">
          Poängen bygger på enkla leveling-vikter för din klass. AH visar{' '}
          {data.info?.gear_known ?? 0} av {data.info?.gear_listed ?? 0} utrustningsitems med kända stats.
        </p>
      </Panel>
    </>
  );
}

export default function Gubben() {
  return (
    <div className="flex flex-wrap gap-5">
      <Utrustning />
    </div>
  );
}
