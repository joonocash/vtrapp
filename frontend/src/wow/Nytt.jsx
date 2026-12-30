// Översiktens extra rutor: hotfixar som rör dig, veckans checklista på 60, och tips medan du levlar.
import { useState } from 'react';
import { Check, ExternalLink } from 'lucide-react';
import { skicka, useWow } from './api.js';
import { Panel, Tom } from './ui.jsx';
import { datumKort, lokalTid } from './format.js';

const RIDNING = 1000;

export function Hotfixar() {
  const { data, fel } = useWow('hotfixes');
  const [alla, setAlla] = useState(false);
  if (fel || !data?.fetched_at) return null;
  const dagar = data.days.filter((d) => d.lines.length);
  const visa = alla ? dagar : dagar.slice(0, 2);
  return (
    <Panel
      titel="Hotfixar som rör dig"
      under="Din klass, dina yrken, saker du har och ekonomin"
      className="flex-[2_1_520px]"
      hoger={
        <a href={data.url} target="_blank" rel="noreferrer" className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white/5 px-3 text-sm font-medium text-gray-200 hover:bg-white/10">
          Hela listan <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      }
    >
      {!visa.length ? (
        <Tom>Inget som rör dig i de senaste hotfixarna.</Tom>
      ) : (
        visa.map((d) => (
          <div key={d.date}>
            <h3 className="text-xs font-medium text-gray-400">{datumKort(d.date)}</h3>
            <ul className="mt-1 flex flex-col">
              {d.lines.slice(0, alla ? 99 : 5).map((l) => (
                <li key={l.text} lang="en" className="border-t border-ink-line py-2 text-sm text-gray-200 first:border-0">
                  <span className="font-medium text-white">{l.path[l.path.length - 1]}:</span> {l.text}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {(dagar.length > 2 || dagar.some((d) => d.lines.length > 5)) && (
        <button type="button" onClick={() => setAlla(!alla)} className="min-h-[36px] self-start rounded-lg text-sm text-gray-400 hover:text-white">
          {alla ? 'Visa färre' : 'Visa fler'}
        </button>
      )}
    </Panel>
  );
}

function Veckan({ mal, onMal }) {
  const { data, setData, fel } = useWow('checklist');
  const [felText, setFelText] = useState('');
  if (fel || !data) return null;
  const satt = async (id, done) => {
    setFelText('');
    setData({ ...data, items: data.items.map((i) => (i.id === id ? { ...i, done } : i)) });
    try {
      setData(await skicka('checklist', 'POST', { id, done }));
    } catch {
      setData(data);
      setFelText('Kunde inte spara bocken. Prova igen.');
    }
  };
  const ridning = async () => {
    setFelText('');
    try {
      await skicka('goal', 'POST', { gold: RIDNING, name: 'Epic riding' });
      onMal?.();
    } catch {
      setFelText('Kunde inte sätta guldmålet. Prova igen.');
    }
  };
  return (
    <Panel titel="Veckan på 60" under={`Nollas ${lokalTid(data.resets_at)}`} className="flex-[1_1_320px]">
      <ul>
        {data.items.map((i) => (
          <li key={i.id} className="border-t border-ink-line first:border-0">
            <label className="flex min-h-[48px] cursor-pointer items-start gap-3 py-2.5">
              <input type="checkbox" checked={i.done} onChange={() => satt(i.id, !i.done)} className="mt-0.5 h-5 w-5 shrink-0 accent-accent" />
              <span className="min-w-0">
                <span className={`block font-medium ${i.done ? 'text-gray-400 line-through' : 'text-white'}`}>{i.name}</span>
                <span className="block text-xs text-gray-400">{[i.where, i.what].filter(Boolean).join(' · ')}</span>
                <span className="block text-xs text-gray-300">{i.reward}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {!mal && (
        <button type="button" onClick={ridning} className="min-h-[44px] rounded-lg bg-white/5 px-4 text-sm font-medium text-gray-200 hover:bg-white/10">
          Sätt epic riding (1 000g) som guldmål
        </button>
      )}
      {felText && <p role="alert" className="text-sm text-[#fdba74]">{felText}</p>}
    </Panel>
  );
}

// Handplockat ur guider i december 2026. Startpunkterna är Alliance-vägen.
const TIPS = [
  {
    id: 'sovsack', namn: 'Cozy Sleeping Bag', fran: 14, till: 59, vinst: 'Upp till 3 % mer XP när du vilat i den',
    steg: [
      'Westfall 37.5, 50.8: Burned-Out Remains vid Alexston Farmstead',
      'The Barrens 46.4, 73.9: klicka på Nailed Plank',
      'Stonetalon Mountains 40.8, 52.6: Pocket Litter, sedan Mound of Dirt vid 39.6, 50.0',
      'Loch Modan 49.4, 12.9: hoppa ner på avsatsen under dammen och ta Carved Figurine',
      "Hillsbrad Foothills 87.3, 49.6: klättra upp på Thoradin's Wall från den trasiga vagnen",
      'Arathi Highlands 22.5, 24.2: Messenger Bag, sedan den hoprullade säcken på golvet',
    ],
  },
  { id: 'crates', namn: 'Lämna in din första crate', fran: 10, till: 59, vinst: '9 000 rykte för tre engångsuppdrag',
    steg: ['Fyll en Waylaid Crate och ta den till Marcy Baker i Redridge (9.6, 70.9)', 'Lämna in tre crates till, och sedan tre Craftsman\'s Writs'] },
  { id: 'cooking', namn: 'Levla Cooking tidigt', fran: 1, till: 45, vinst: 'Fler campingsaker vid elden, som ger buffar',
    steg: ['Vid skill 90 rymmer lägret fem saker, vid 200 tio'] },
  { id: 'root', namn: 'Malignant Root', fran: 28, till: 40, vinst: 'Ring med 7 Stamina och 8 Attack Power (grupp)',
    steg: ['Döda Nightveiled Rotheap i Wetlands', 'Visa Rotheap Innards för Rethiel the Greenwarden'] },
  { id: 'vaska', namn: 'Red Bag', fran: 55, till: 60, vinst: 'Gratis väska med 16 platser',
    steg: ['Börja med två klick på Half-Buried Mech i Tanaris'] },
];

export const tipsFor = (level) => TIPS.filter((t) => level >= t.fran && level <= t.till);

function Levlingstips({ level }) {
  const [klara, setKlara] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('wow-tips') || '{}');
    } catch {
      return {};
    }
  });
  const kvar = tipsFor(level).filter((t) => !klara[t.id]);
  if (!kvar.length) return null;
  const klar = (id) => {
    const nya = { ...klara, [id]: true };
    setKlara(nya);
    try {
      localStorage.setItem('wow-tips', JSON.stringify(nya));
    } catch {
      // privat läge: tipset kommer tillbaka nästa gång
    }
  };
  return (
    <Panel titel="Tips för din level" className="flex-[1_1_320px]">
      <ul className="flex flex-col">
        {kvar.map((t) => (
          <li key={t.id} className="border-t border-ink-line py-3 first:border-0 first:pt-0">
            <details>
              <summary className="cursor-pointer">
                <span className="font-medium text-white">{t.namn}</span>
                <span className="block pl-4 text-[13px] text-[#86efac]">{t.vinst}</span>
              </summary>
              <ol className="mt-2 list-decimal pl-8 text-[13px] text-gray-300">
                {t.steg.map((s) => (
                  <li key={s} className="py-0.5">{s}</li>
                ))}
              </ol>
              <button type="button" onClick={() => klar(t.id)} className="ml-3 mt-1 inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-1 text-sm text-gray-400 hover:text-white">
                <Check className="h-4 w-4" aria-hidden="true" /> Klart, dölj
              </button>
            </details>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function VeckanEllerTips({ level, mal, onMal }) {
  if (!level) return null;
  return level >= 60 ? <Veckan mal={mal} onMal={onMal} /> : <Levlingstips level={level} />;
}
