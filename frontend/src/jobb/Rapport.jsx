// Listan till aktivitetsrapporten, en månad i taget.
import { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { Knapp } from '../aktier/ui.jsx';
import { flyttaManad, manadAr, manadsnamn, rapportfalt, sokta } from './format.js';
import { KopieraKnapp } from './ui.jsx';

const AF = 'https://arbetsformedlingen.se/for-arbetssokande/arbetslos---vad-hander-nu/aktivitetsrapportera';
const PIL = 'grid h-11 w-11 place-items-center rounded-lg text-gray-300 hover:bg-white/[0.05] hover:text-white';

function Rad({ falt, jobb }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-3 border-t border-ink-line py-1.5">
      <div className="min-w-0">
        <dt className="text-xs text-gray-400">{falt.namn}</dt>
        <dd className="break-words text-[15px] text-white">{falt.varde}</dd>
      </div>
      {falt.kopiera && <KopieraKnapp text={falt.varde} etikett={`Kopiera ${falt.namn.toLowerCase()} för ${jobb.titel}`} className="!min-h-[40px] shrink-0 !px-3" />}
    </div>
  );
}

export default function Rapport({ data, manad, bocka, visaForm }) {
  const { jobb, mal, idag, rapport, rapporter } = data;
  const lista = sokta(jobb, manad);
  const nu = idag.slice(0, 7);
  const [inlagda, setInlagda] = useState(() => new Set());
  const skickad = Boolean(rapporter[manad]);
  const pagar = manad === nu;
  const nasta = manad < nu ? flyttaManad(manad, 1) : null;
  const lamnas = manadsnamn(flyttaManad(manad, 1));
  const vaxla = (id) => setInlagda((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <a href={`#/jobb/rapport/${flyttaManad(manad, -1)}`} className={PIL} aria-label={`Visa ${manadAr(flyttaManad(manad, -1))}`}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></a>
        <h2 className="font-display text-xl font-semibold text-white first-letter:uppercase">{manadAr(manad)}</h2>
        {nasta
          ? <a href={`#/jobb/rapport/${nasta}`} className={PIL} aria-label={`Visa ${manadAr(nasta)}`}><ChevronRight className="h-5 w-5" aria-hidden="true" /></a>
          : <span className="h-11 w-11" />}
      </div>

      <div className="panel flex flex-col gap-4 p-5">
        <p className="text-[15px] text-gray-200">
          <strong className="font-semibold text-white">{lista.length} av {mal} jobb sökta.</strong>{' '}
          {skickad ? 'Rapporten är inskickad.' : pagar ? `De rapporteras 1–${rapport.sista} ${lamnas}.` : `Rapporten lämnas 1–${rapport.sista} ${lamnas}.`}
        </p>
        {!skickad && !pagar && lista.length < mal && (
          <p className="text-sm text-gray-400">Rapportera de du har, plus annat du gjort, som intervjuer och rekryteringsträffar.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {!pagar && (
            <a href={AF} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-accent-strong px-4 text-sm font-medium text-white hover:bg-accent">
              Till Arbetsförmedlingen <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          )}
          {!pagar && <Knapp onClick={() => bocka(manad, !skickad)}>{skickad ? 'Ångra inskickad' : 'Jag har skickat in den'}</Knapp>}
          <Knapp stil="tyst" onClick={visaForm}>Lägg till ett jobb</Knapp>
        </div>
      </div>

      {lista.map((j, i) => {
        const klar = inlagda.has(j.id);
        return (
          <section key={j.id} className="panel px-5 py-4" aria-label={j.titel}>
            <div className="flex items-start justify-between gap-3">
              <h3 className={`min-w-0 pt-2 font-display text-[17px] font-semibold ${klar ? 'text-gray-400' : 'text-white'}`}>
                {i + 1}. <a href={`#/jobb/${j.id}`} className="hover:underline">{j.titel}</a>
              </h3>
              <Knapp stil={klar ? 'tyst' : 'vanlig'} className="!min-h-[40px] shrink-0 !px-3" aria-pressed={klar} onClick={() => vaxla(j.id)}>
                <Check className={`h-4 w-4 ${klar ? 'text-[#4ade80]' : ''}`} aria-hidden="true" /> {klar ? 'Inlagt' : 'Lagt in'}
              </Knapp>
            </div>
            {!klar && <dl className="mt-3">{rapportfalt(j).map((f) => <Rad key={f.namn} falt={f} jobb={j} />)}</dl>}
          </section>
        );
      })}
    </div>
  );
}
