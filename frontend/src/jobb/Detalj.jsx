// Allt om ett jobb: varför det passar, brevet, annonsen, uppgifterna och anteckningar.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ExternalLink, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { Fel, Knapp } from '../aktier/ui.jsx';
import { Laddar, Panel, Stapel } from '../wow/ui.jsx';
import { anropa, bestallBrev, brevLank, useJobb } from './api.js';
import { arSokt, kortDag, rapportfalt, STATUSTEXT } from './format.js';
import Formular from './Formular.jsx';
import { KopieraKnapp, Poang, Sista, Sparlage, useAutospar } from './ui.jsx';

const TEXT = 'w-full resize-y rounded-xl border border-ink-line-strong bg-ink px-4 py-3 text-[15px] leading-relaxed text-gray-100 placeholder:text-gray-500 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60';

function Betyg({ namn, varde }) {
  if (varde == null) return null;
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-sm"><span className="text-gray-300">{namn}</span><span className="tabular font-medium text-white">{varde} av 10</span></div>
      <Stapel procent={varde * 10} etikett={`${namn} ${varde} av 10`} />
    </div>
  );
}

const VANTA_MS = 120_000;

function Brev({ jobb, n8n, andrad }) {
  const { varde, satt, byt, lage, nu } = useAutospar(jobb.brev, (brev) => anropa(jobb.id, 'PATCH', { brev }).then(andrad));
  const [skriver, setSkriver] = useState(false);
  const [fel, setFel] = useState(null);
  const bytRef = useRef(byt);
  bytRef.current = byt;
  const gammal = useRef(jobb.brevTid || 0);
  const kanSkriva = /^\d+$/.test(jobb.id);

  // n8n skickar brevet till servern när det är klart, så fråga tills det kommit
  useEffect(() => {
    if (!skriver) return undefined;
    const start = Date.now();
    const id = setInterval(async () => {
      const svar = await anropa(jobb.id).catch(() => null);
      if ((svar?.jobb.brevTid || 0) > gammal.current) {
        gammal.current = svar.jobb.brevTid;
        bytRef.current(svar.jobb.brev);
        setSkriver(false);
        andrad();
      } else if (Date.now() - start > VANTA_MS) {
        setSkriver(false);
        setFel({ text: 'Brevet kom aldrig. Titta på Discord, där syns felet om n8n stannade.' });
      }
    }, 3000);
    return () => clearInterval(id);
  }, [skriver, jobb.id, andrad]);

  const skriv = async () => {
    setFel(null);
    await nu();
    setSkriver(true);
    try {
      await bestallBrev(n8n, jobb.id);
    } catch {
      setSkriver(false);
      setFel({ text: 'Når inte n8n. Det går bara hemifrån, om du inte satt Tailscale-adressen i n8n.', lank: true });
    }
  };

  return (
    <Panel titel="Personligt brev" under={varde ? 'Ett utkast. Läs igenom fakta och skriv om det så det låter som du.' : undefined} hoger={<Sparlage lage={lage} />}>
      {(varde || skriver || !kanSkriva) && (
        <textarea aria-label="Personligt brev" value={skriver ? 'Brevet skrivs. Det brukar ta en halv minut…' : varde} disabled={skriver} onChange={(e) => satt(e.target.value)} rows={varde && !skriver ? 16 : 4} placeholder="Skriv eller klistra in brevet du skickade" className={TEXT} />
      )}
      {!varde && !skriver && kanSkriva && <p className="text-sm text-gray-400">{n8n ? 'AI:n läser annonsen och ditt CV och skriver ett utkast.' : 'Kör Jobb 1 i n8n en gång, så vet sajten var n8n finns.'}</p>}
      {fel && <p className="text-sm text-[#fca5a5]" role="alert">{fel.text} {fel.lank && <a href={brevLank(n8n, jobb.id)} target="_blank" rel="noreferrer" className="underline">Prova att öppna länken</a>}</p>}
      <div className="flex flex-wrap gap-2">
        {varde && !skriver && <KopieraKnapp text={varde} stil="stark" etikett="Kopiera brevet">Kopiera brevet</KopieraKnapp>}
        {kanSkriva && n8n && (
          <Knapp stil={varde ? 'tyst' : 'stark'} disabled={skriver} onClick={skriv}><Sparkles className="h-4 w-4" aria-hidden="true" /> {skriver ? 'Skriver…' : varde ? 'Skriv ett nytt' : 'Skriv brev'}</Knapp>
        )}
      </div>
    </Panel>
  );
}

function Anteckning({ jobb, andrad }) {
  const { varde, satt, lage } = useAutospar(jobb.anteckning, (anteckning) => anropa(jobb.id, 'PATCH', { anteckning }).then(andrad));
  return (
    <Panel titel="Anteckningar" hoger={<Sparlage lage={lage} />}>
      <textarea aria-label="Anteckningar" value={varde} onChange={(e) => satt(e.target.value)} rows={4} placeholder="Kontaktperson, vad ni pratade om, när du ska höra av dig" className={TEXT} />
    </Panel>
  );
}

// Knapparna högst upp, efter var jobbet är just nu
const STEG = {
  tips: [['Jag har sökt', { status: 'sokt' }, 'stark'], ['Inte för mig', { status: 'nej' }, 'tyst']],
  sokt: [['Kallad till intervju', { status: 'intervju' }, 'stark'], ['Fick nej', { status: 'svar', svar: 'nej' }], ['Jag har inte sökt', { status: 'tips' }, 'tyst']],
  intervju: [['Fick jobbet', { status: 'svar', svar: 'ja' }, 'stark'], ['Fick nej', { status: 'svar', svar: 'nej' }], ['Ingen intervju', { status: 'sokt' }, 'tyst']],
  svar: [['Öppna igen', { status: 'sokt' }, 'tyst']],
  nej: [['Ta tillbaka', { status: 'tips' }], ['Jag har sökt', { status: 'sokt' }, 'tyst']],
  bort: [['Lägg bland tipsen', { status: 'tips' }], ['Jag har sökt', { status: 'sokt' }, 'tyst']],
};

const lage = (j) => ({
  sokt: 'Sökt', intervju: 'Intervju', svar: j.svar === 'ja' ? 'Fick jobbet' : 'Det blev nej', nej: 'Bortvalt', bort: 'Fick för låg poäng',
}[j.status]);

export default function Detalj({ id, data, flytta, taBort, laddaLista }) {
  const { data: svar, fel, ladda } = useJobb(encodeURIComponent(id));
  const [rattar, setRattar] = useState(false);
  const jobb = svar?.jobb;
  // Flyttas jobbet via ett besked (Ångra) ska sidan hänga med
  const iLista = data.jobb.find((j) => j.id === id);
  const version = iLista && `${iLista.status}|${iLista.soktDatum}|${iLista.svar}`;
  useEffect(() => { ladda(); }, [version, ladda]);

  const tillbaka = (
    <a href="#/jobb" className="inline-flex min-h-[44px] items-center gap-2 self-start text-sm font-medium text-gray-300 hover:text-white"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Tavlan</a>
  );
  if (!jobb) return <div className="flex flex-col gap-4">{tillbaka}{fel ? <Fel fel={fel} igen={ladda} /> : <Laddar rader={6} />}</div>;

  return (
    <div className="flex flex-col gap-5">
      {tillbaka}
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-2xl font-semibold leading-tight text-white">{jobb.titel}</h2>
            <p className="mt-1 text-[15px] text-gray-300">{[jobb.arbetsgivare, jobb.ort, jobb.omfattning].filter(Boolean).join(' · ')}</p>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {jobb.status === 'tips'
                ? <Sista jobb={jobb} idag={data.idag} />
                : <span className="text-[13px] font-medium text-gray-300">{lage(jobb)}{arSokt(jobb) && ` · sökte ${kortDag(jobb.soktDatum)}`}</span>}
            </p>
          </div>
          <Poang p={jobb.poang} stor />
        </div>
        <div className="flex flex-wrap gap-2">
          {STEG[jobb.status].map(([text, till, stil]) => <Knapp key={text} stil={stil} onClick={() => flytta(jobb, till)}>{text}</Knapp>)}
          {jobb.lank && <a href={jobb.lank} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-ink-high px-4 text-sm font-medium text-gray-100 ring-1 ring-inset ring-ink-line-strong hover:bg-gray-700">Annonsen <ExternalLink className="h-4 w-4" aria-hidden="true" /></a>}
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <div className="flex min-w-0 flex-col gap-5">
          <Brev key={`brev-${jobb.id}`} jobb={jobb} n8n={data.n8n} andrad={laddaLista} />
          {jobb.annonstext && (
            <details className="panel group p-5 sm:p-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-display text-[17px] font-semibold text-white [&::-webkit-details-marker]:hidden">
                Annonsen, sparad här <ChevronDown className="h-5 w-5 text-gray-400 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-4 whitespace-pre-line break-words text-[15px] leading-relaxed text-gray-300">{jobb.annonstext}</p>
            </details>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          {(jobb.varfor || jobb.roll != null) && (
            <Panel titel="Passar det dig?">
              {jobb.varfor && <p className="text-[15px] leading-relaxed text-gray-200">{jobb.varfor}</p>}
              {jobb.saknas && <p className="text-sm leading-relaxed text-gray-400"><span className="font-medium text-gray-200">Saknas:</span> {jobb.saknas}</p>}
              <Betyg namn="Rollen" varde={jobb.roll} />
              <Betyg namn="Din chans" varde={jobb.chans} />
            </Panel>
          )}
          <Panel
            titel="Uppgifter till rapporten"
            hoger={!rattar && <Knapp stil="tyst" className="!-my-2 !px-3" aria-label="Ändra uppgifterna" onClick={() => setRattar(true)}><Pencil className="h-4 w-4" aria-hidden="true" /></Knapp>}
          >
            {rattar ? (
              <div className="[&_form]:!grid-cols-1 [&_form>*]:!col-span-1">
                <Formular
                  jobb={jobb}
                  idag={data.idag}
                  knapp="Spara"
                  stang={() => setRattar(false)}
                  spara={async (falt) => { await anropa(jobb.id, 'PATCH', falt); await Promise.all([ladda(), laddaLista()]); setRattar(false); }}
                />
              </div>
            ) : (
              <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-sm">
                {rapportfalt(jobb).map((f) => <div key={f.namn} className="contents"><dt className="text-gray-400">{f.namn}</dt><dd className="break-words text-right text-gray-100">{f.varde}</dd></div>)}
              </dl>
            )}
          </Panel>
          <Anteckning key={`ant-${jobb.id}`} jobb={jobb} andrad={laddaLista} />
          {jobb.historik.length > 0 && (
            <Panel titel="Det här har hänt">
              <ol className="flex flex-col gap-2 text-sm">
                {jobb.historik.map((h, i) => (
                  <li key={i} className="flex justify-between gap-4"><span className="text-gray-200">{STATUSTEXT[h.status] || h.status}</span><span className="text-gray-400">{new Date(h.tid).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' })}</span></li>
                ))}
              </ol>
            </Panel>
          )}
          {jobb.egen && <Knapp stil="tyst" className="self-start" onClick={() => taBort(jobb)}><Trash2 className="h-4 w-4" aria-hidden="true" /> Ta bort jobbet</Knapp>}
        </div>
      </div>
    </div>
  );
}
