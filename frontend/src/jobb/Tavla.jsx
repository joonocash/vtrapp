// Tavlan: fyra kolumner på dator (kort går att dra), en i taget på mobil.
import { useState } from 'react';
import { ChevronDown, FileText, PartyPopper, X } from 'lucide-react';
import { Knapp } from '../aktier/ui.jsx';
import { Tom } from '../wow/ui.jsx';
import { forHurLangeSen, harGattUt, KOLUMNER, kolumner, kortDag } from './format.js';
import { Poang, Sista } from './ui.jsx';

const LITEN = '!min-h-[40px] !px-3';

function Atgarder({ jobb, flytta }) {
  const [upptagen, setUpptagen] = useState(false);
  const gor = (status, svar) => async () => {
    setUpptagen(true);
    if (!(await flytta(jobb, { status, svar }))) setUpptagen(false);
  };
  if (jobb.status === 'tips') {
    return (
      <>
        <a href={`#/jobb/${jobb.id}`} draggable={false} className="inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3 text-sm font-medium text-gray-200 hover:bg-white/[0.05] hover:text-white" aria-label={`Brev till ${jobb.titel}`}>
          <FileText className={`h-4 w-4 ${jobb.harBrev ? 'text-[#4ade80]' : ''}`} aria-hidden="true" /> Brev
        </a>
        <Knapp className={`${LITEN} flex-1`} disabled={upptagen} onClick={gor('sokt')}>Jag har sökt</Knapp>
      </>
    );
  }
  if (jobb.status === 'sokt') {
    return (
      <>
        <Knapp className={`${LITEN} flex-1`} disabled={upptagen} onClick={gor('intervju')}>Intervju</Knapp>
        <Knapp stil="tyst" className={LITEN} disabled={upptagen} onClick={gor('svar', 'nej')}>Fick nej</Knapp>
      </>
    );
  }
  if (jobb.status === 'intervju') {
    return (
      <>
        <Knapp className={`${LITEN} flex-1`} disabled={upptagen} onClick={gor('svar', 'ja')}>Fick jobbet</Knapp>
        <Knapp stil="tyst" className={LITEN} disabled={upptagen} onClick={gor('svar', 'nej')}>Fick nej</Knapp>
      </>
    );
  }
  return null;
}

function Kort({ jobb, idag, flytta, setDrar }) {
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', jobb.id);
        setDrar(jobb);
      }}
      onDragEnd={() => setDrar(null)}
      className="flex flex-col gap-3 rounded-xl bg-ink-high p-4 ring-1 ring-inset ring-ink-line transition-shadow hover:ring-ink-line-strong lg:cursor-grab"
    >
      <a href={`#/jobb/${jobb.id}`} draggable={false} className="group flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-display text-base font-semibold leading-snug text-white group-hover:underline">{jobb.titel}</span>
          <span className="mt-1 line-clamp-2 text-[13px] text-gray-300">{jobb.arbetsgivare}{jobb.ort && <span className="text-gray-400">, {jobb.ort}</span>}</span>
        </span>
        {jobb.status === 'tips' && <Poang p={jobb.poang} />}
      </a>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {jobb.status === 'tips'
          ? (
            <>
              <Sista jobb={jobb} idag={idag} />
              <button type="button" onClick={() => flytta(jobb, { status: 'nej' })} aria-label={`${jobb.titel} är inget för mig`} title="Inte för mig" className="-my-2 -mr-2 ml-auto grid h-10 w-10 place-items-center rounded-lg text-gray-400 hover:bg-white/[0.05] hover:text-white">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )
          : <span className="text-[13px] text-gray-400">Sökte {forHurLangeSen(jobb.soktDatum, idag)}</span>}
        {jobb.harBrev && jobb.status !== 'tips' && <span className="inline-flex items-center gap-1.5 text-[13px] text-gray-400"><FileText className="h-3.5 w-3.5" aria-hidden="true" /> Brev</span>}
        {jobb.status === 'svar' && (jobb.svar === 'ja'
          ? <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#4ade80]"><PartyPopper className="h-3.5 w-3.5" aria-hidden="true" /> Fick jobbet</span>
          : <span className="text-[13px] text-gray-400">Det blev nej</span>)}
      </div>
      {jobb.status !== 'svar' && <div className="flex gap-2"><Atgarder jobb={jobb} flytta={flytta} /></div>}
    </li>
  );
}

// Släppyta för ett draget kort. Syns bara medan man drar.
function Slapp({ text, onSlapp }) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onSlapp(); }}
      className={`grid min-h-[72px] flex-1 place-items-center rounded-xl border-2 border-dashed p-3 text-center text-sm font-medium transition-colors ${over ? 'border-accent bg-accent-soft text-white' : 'border-ink-line-strong text-gray-300'}`}
    >
      {text}
    </div>
  );
}

const MAX = 6; // så många kort syns innan man trycker Visa alla

function Kolumn({ kol, jobb, idag, flytta, drar, setDrar, synligMobil }) {
  const [alla, setAlla] = useState(false);
  const visas = alla ? jobb : jobb.slice(0, MAX);
  const tarEmot = drar && drar.status !== kol.id;
  const slapp = (svar) => () => { const j = drar; setDrar(null); flytta(j, { status: kol.id, svar }); };
  return (
    <section aria-label={kol.namn} className={`min-w-0 flex-col gap-3 ${synligMobil ? 'flex' : 'hidden'} lg:flex`}>
      <h2 className="hidden items-baseline gap-2 px-1 font-display text-[17px] font-semibold text-white lg:flex">
        {kol.namn} <span className="tabular text-sm font-medium text-gray-400">{jobb.length}</span>
      </h2>
      {tarEmot && (
        <div className="flex gap-2">
          {kol.id === 'svar'
            ? <><Slapp text="Fick jobbet" onSlapp={slapp('ja')} /><Slapp text="Fick nej" onSlapp={slapp('nej')} /></>
            : <Slapp text={`Släpp i ${kol.namn}`} onSlapp={slapp()} />}
        </div>
      )}
      {jobb.length ? (
        <ul className="flex flex-col gap-3">
          {visas.map((j) => <Kort key={j.id} jobb={j} idag={idag} flytta={flytta} setDrar={setDrar} />)}
        </ul>
      ) : !tarEmot && (
        <div className="rounded-xl border border-dashed border-ink-line-strong p-4"><Tom>{kol.tom}</Tom></div>
      )}
      {jobb.length > MAX && (
        <Knapp stil="tyst" aria-expanded={alla} onClick={() => setAlla(!alla)}>{alla ? 'Visa färre' : `Visa alla ${jobb.length}`}</Knapp>
      )}
    </section>
  );
}

function Bortvalda({ jobb, idag, flytta }) {
  const [antal, setAntal] = useState(20);
  const lista = jobb
    .filter((j) => j.status === 'nej' || j.status === 'bort' || harGattUt(j, idag))
    .sort((a, b) => b.skapad - a.skapad);
  if (!lista.length) return null;
  const varfor = (j) => (j.status === 'nej' ? 'Du valde bort det' : j.status === 'bort' ? `Fick ${j.poang ?? '–'} av 10` : `Stängde ${kortDag(j.sistaDag)}`);
  return (
    <details className="group">
      <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-2 rounded-lg px-1 text-sm font-medium text-gray-300 hover:text-white [&::-webkit-details-marker]:hidden">
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden="true" /> Bortvalda och stängda ({lista.length})
      </summary>
      <ul className="panel mt-2 flex flex-col px-5 py-2">
        {lista.slice(0, antal).map((j) => (
          <li key={j.id} className="flex items-center gap-4 border-t border-ink-line py-2.5 first:border-0">
            <a href={`#/jobb/${j.id}`} className="min-w-0 flex-1 hover:underline">
              <span className="block truncate text-sm font-medium text-white">{j.titel}</span>
              <span className="block truncate text-[13px] text-gray-400">{j.arbetsgivare} · {varfor(j)}</span>
            </a>
            {!(j.sistaDag && j.sistaDag < idag) && <Knapp stil="tyst" className={LITEN} onClick={() => flytta(j, { status: 'tips' })}>Ta tillbaka</Knapp>}
          </li>
        ))}
        {lista.length > antal && <li className="border-t border-ink-line py-2"><Knapp stil="tyst" onClick={() => setAntal(antal + 50)}>Visa fler</Knapp></li>}
      </ul>
    </details>
  );
}

export default function Tavla({ data, flytta }) {
  const { jobb, idag } = data;
  const kol = kolumner(jobb, idag);
  const [vald, setVald] = useState('tips');
  const [drar, setDrar] = useState(null);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-white/[0.03] p-1 ring-1 ring-ink-line lg:hidden" role="group" aria-label="Kolumn">
        {KOLUMNER.map((k) => (
          <button
            key={k.id}
            type="button"
            aria-pressed={vald === k.id}
            onClick={() => setVald(k.id)}
            className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center rounded-lg text-[13px] font-medium transition-colors ${vald === k.id ? 'bg-accent-soft text-white' : 'text-gray-300'}`}
          >
            <span className="tabular font-display text-lg font-semibold leading-tight">{kol[k.id].length}</span>
            {k.namn}
          </button>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-4">
        {KOLUMNER.map((k) => (
          <Kolumn key={k.id} kol={k} jobb={kol[k.id]} idag={idag} flytta={flytta} drar={drar} setDrar={setDrar} synligMobil={vald === k.id} />
        ))}
      </div>
      <Bortvalda jobb={jobb} idag={idag} flytta={flytta} />
    </div>
  );
}
