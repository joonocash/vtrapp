// Det du äger och det du följer.
import { useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import { dag, kurs, tal } from './format.js';
import { AvanzaKnapp, FALT, Knapp, KollKnapp, Procent, SparaLank } from './ui.jsx';
import { Panel, Sparkline, Tom } from '../wow/ui.jsx';

function Formular({ etikett, platshallare, knapp, onSkicka, rensa = true, start = '', children, ...falt }) {
  const [text, setText] = useState(start);
  const [upptagen, setUpptagen] = useState(false);
  return (
    <form
      className="flex min-w-0 gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim() || upptagen) return;
        setUpptagen(true);
        const ok = await onSkicka(text.trim());
        setUpptagen(false);
        if (ok && rensa) setText('');
      }}
    >
      <input aria-label={etikett} placeholder={platshallare} value={text} onChange={(e) => setText(e.target.value)} className={`${FALT} flex-1`} autoComplete="off" spellCheck="false" {...falt} />
      <Knapp type="submit" stil="stark" disabled={upptagen || !text.trim()}>{children}{knapp}</Knapp>
    </form>
  );
}

function Ratta({ rad, ratta, sparaLank, stang }) {
  const [pris, setPris] = useState(tal(rad.kopkurs).replace(/\u00a0/g, ''));
  const [antal, setAntal] = useState(rad.antal ? String(rad.antal).replace('.', ',') : '');
  const [lank, setLank] = useState(rad.harLank ? rad.avanza : '');
  const [plan, setPlan] = useState(rad.plan || '');
  const spara = async (e) => {
    e.preventDefault();
    if (!(await ratta(rad.id, { kurs: pris, antal, plan }))) return;
    if (lank.trim() && lank.trim() !== rad.avanza && !(await sparaLank(rad.symbol, lank))) return;
    stang();
  };
  const etikett = 'flex min-w-0 flex-col gap-1 text-xs font-medium text-gray-400';
  return (
    <form onSubmit={spara} className="grid grid-cols-2 gap-3 rounded-xl bg-ink p-4 sm:grid-cols-[1fr_1fr_2fr]">
      <label className={etikett}>Köpkurs ({rad.valuta})<input inputMode="decimal" value={pris} onChange={(e) => setPris(e.target.value)} className={FALT} /></label>
      <label className={etikett}>Antal (valfritt)<input inputMode="decimal" value={antal} onChange={(e) => setAntal(e.target.value)} className={FALT} /></label>
      <label className={`${etikett} col-span-2 sm:col-span-1`}>Länk till aktien hos Avanza<input inputMode="url" value={lank} onChange={(e) => setLank(e.target.value)} placeholder="https://www.avanza.se/aktier/…" className={FALT} /></label>
      <label className={`${etikett} col-span-full sm:max-w-xs`}>
        Hur länge du tänker äga den
        <select value={plan} onChange={(e) => setPlan(e.target.value)} className={FALT}>
          <option value="">Ingen plan</option>
          <option value="veckor">Några veckor</option>
          <option value="lang">Ett år eller mer</option>
        </select>
      </label>
      <div className="col-span-full flex gap-2">
        <Knapp type="submit" stil="stark">Spara</Knapp>
        <Knapp stil="tyst" onClick={stang}>Avbryt</Knapp>
      </div>
    </form>
  );
}

function Agd({ rad, dagText, salj, ratta, sparaLank }) {
  const [andrar, setAndrar] = useState(false);
  const [letar, setLetar] = useState(false);
  const [upptagen, setUpptagen] = useState(false);
  return (
    <li className="flex flex-col gap-3 border-t border-ink-line py-4 first:border-0 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="min-w-0 flex-[1_1_150px]">
          <p className="font-display text-lg font-semibold text-white">{rad.symbol}</p>
          <p className="truncate text-[13px] text-gray-400">{rad.namn}</p>
        </div>
        <div className="text-right sm:order-none">
          <Procent x={rad.procent} className="font-display text-[22px] font-semibold leading-tight" />
          <p className="text-xs text-gray-400">{rad.procentSek != null ? <>i kronor <Procent x={rad.procentSek} /></> : 'sedan köp'}</p>
        </div>
        <dl className="tabular flex w-full flex-wrap gap-x-5 gap-y-1 text-[13px] text-gray-400 md:w-auto md:flex-col md:gap-y-0.5">
          <div className="flex gap-1.5"><dt>Köpt</dt><dd className="text-gray-200">{kurs(rad.kopkurs, rad.valuta)} <span className="text-gray-400">{dag(rad.tid)}</span></dd></div>
          <div className="flex gap-1.5"><dt>Nu</dt><dd className="text-gray-200">{kurs(rad.tal?.kurs, rad.valuta)} <Procent x={rad.tal?.idag ?? null} /> <span className="text-gray-400">{dagText}</span></dd></div>
          {rad.plan && <div className="flex gap-1.5"><dt>Plan</dt><dd className="text-gray-200">{rad.plan === 'lang' ? 'ett år eller mer' : 'några veckor'} <span className={rad.plan === 'veckor' && rad.dagar > 56 ? 'text-[#fdba74]' : 'text-gray-400'}>dag {rad.dagar + 1}</span></dd></div>}
          {rad.vinst != null && <div className="flex gap-1.5"><dt>{tal(rad.antal, Number.isInteger(rad.antal) ? 0 : 2)} st</dt><dd className="text-gray-200">{rad.vinst > 0 ? '+' : ''}{tal(rad.vinst, 0)} {rad.valuta}</dd></div>}
        </dl>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
          <Knapp
            className="flex-1 !px-3 sm:flex-none"
            disabled={upptagen}
            onClick={async () => { setUpptagen(true); if (!(await salj(rad))) setUpptagen(false); }}
          >
            Jag sålde
          </Knapp>
          <AvanzaKnapp rad={rad} onSok={() => setLetar(true)} className="flex-1 !px-3 sm:flex-none" />
          <KollKnapp rad={rad} stil="tyst" bara className="!px-3" />
          <Knapp stil="tyst" className="!px-3" aria-expanded={andrar} aria-label={`Ändra köpet av ${rad.symbol}`} onClick={() => setAndrar(!andrar)}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Knapp>
        </div>
      </div>
      {letar && !rad.harLank && !andrar && <SparaLank rad={rad} sparaLank={sparaLank} stang={() => setLetar(false)} />}
      {andrar && <Ratta rad={rad} ratta={ratta} sparaLank={sparaLank} stang={() => setAndrar(false)} />}
    </li>
  );
}

function Foljd({ rad: r, kop, slutaFolja, sparaLank }) {
  const [letar, setLetar] = useState(false);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-ink-line py-3 first:border-0 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-[1_1_120px]">
        <p className="font-medium text-white">{r.symbol}</p>
        <p className="truncate text-[13px] text-gray-400">{r.namn}</p>
      </div>
      <span className="hidden md:block"><Sparkline varden={r.tal?.kurva} etikett={`${r.symbol} senaste tre månaderna`} /></span>
      <div className="tabular w-24 text-right text-sm">
        <p className="text-gray-100">{kurs(r.tal?.kurs, r.valuta)}</p>
        <Procent x={r.tal?.idag ?? null} />
      </div>
      <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
        <Knapp className="flex-1 !px-3 sm:flex-none" onClick={() => kop(r.symbol)}>Jag köpte</Knapp>
        <AvanzaKnapp rad={r} onSok={() => setLetar(true)} className="flex-1 !px-3 sm:min-w-[148px] sm:flex-none" />
        <KollKnapp rad={r} stil="tyst" bara className="!px-3" />
        <Knapp stil="tyst" className="!px-3" aria-label={`Sluta följa ${r.symbol}`} onClick={() => slutaFolja(r.symbol)}><X className="h-4 w-4" aria-hidden="true" /></Knapp>
      </div>
      {letar && !r.harLank && <SparaLank rad={r} sparaLank={sparaLank} stang={() => setLetar(false)} />}
    </li>
  );
}

export default function Mina({ data, kop, salj, ratta, folj, slutaFolja, sparaLank }) {
  return (
    <div className="flex flex-col gap-5">
      <Panel titel="Det jag äger" under="Kursen sparas när du trycker. Kvällens Discord-meddelande använder samma lista.">
        <Formular etikett="Ticker för aktien du köpt" platshallare="Ticker, t.ex. ASTS" knapp="Jag köpte" onSkicka={kop} autoCapitalize="characters" />
        {data.innehav.length ? (
          <ul className="flex flex-col">{data.innehav.map((r) => <Agd key={r.id} rad={r} dagText={data.marknad?.handelsdag ? 'idag' : 'senast'} salj={salj} ratta={ratta} sparaLank={sparaLank} />)}</ul>
        ) : (
          <Tom>Inget här än. När du köpt en aktie hos Avanza skriver du tickern ovanför och trycker på Jag köpte.</Tom>
        )}
        {data.innehav.length > 0 && (
          <p className="text-xs text-gray-400">
            Före avgifter. Räkna med runt 1 % för köp och sälj av USA-aktier i Avanzas minsta courtageklass: 0,25 % courtage (minst 1 dollar) och 0,25 % växling, åt båda hållen.
          </p>
        )}
      </Panel>

      <Panel titel="Följer" under="Aktier du vill ha koll på utan att äga.">
        <Formular etikett="Tickers att följa" platshallare="En eller flera, t.ex. AAPL, NVDA" knapp="Följ" onSkicka={folj} autoCapitalize="characters">
          <Plus className="h-4 w-4" aria-hidden="true" />
        </Formular>
        {data.foljer.length ? (
          <ul className="flex flex-col">
            {data.foljer.map((r) => <Foljd key={r.symbol} rad={r} kop={kop} slutaFolja={slutaFolja} sparaLank={sparaLank} />)}
          </ul>
        ) : (
          <Tom>Du följer inga aktier än.</Tom>
        )}
      </Panel>
    </div>
  );
}
