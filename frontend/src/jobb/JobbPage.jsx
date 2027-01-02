// Jobb-fliken:
//   #/jobb                    tavlan: Tips, Sökt, Intervju, Svar
//   #/jobb/rapport            sökta jobb att klistra in i aktivitetsrapporten
//   #/jobb/rapport/2027-01    en viss månad
//   #/jobb/31814002           ett jobb: brev, annons, anteckningar
//   #/jobb/31814002/sokt      knapparna i Discord: gör det och visa jobbet (även /nej)
import { useCallback, useEffect, useRef, useState } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import { Besked, Fel, Knapp } from '../aktier/ui.jsx';
import { Laddar, Panel } from '../wow/ui.jsx';
import { anropa, useJobb } from './api.js';
import { manadsnamn, sokta } from './format.js';
import Detalj from './Detalj.jsx';
import Formular from './Formular.jsx';
import Rapport from './Rapport.jsx';
import Tavla from './Tavla.jsx';

const KLART = {
  sokt: (j) => `Sparat som sökt ${j.soktDatum}`,
  intervju: () => 'Snyggt! Flyttat till Intervju',
  svar: (j) => (j.svar === 'ja' ? 'Grattis till jobbet!' : 'Flyttat till Svar'),
  nej: () => 'Bortvalt',
  tips: () => 'Tillbaka bland tipsen',
};

function Mal({ data }) {
  const manad = data.idag.slice(0, 7);
  const antal = sokta(data.jobb, manad).length;
  const kvar = Math.max(0, data.mal - antal);
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-gray-300">
        <span className="font-semibold text-white">{antal} av {data.mal}</span> sökta i {manadsnamn(manad)}{kvar ? `, ${kvar} kvar` : '. Målet är nått!'}
      </p>
      <div className="flex max-w-sm gap-1.5" aria-hidden="true">
        {Array.from({ length: data.mal }, (_, i) => <span key={i} className={`h-2 flex-1 rounded-full transition-colors duration-500 ${i < antal ? 'bg-[#4ade80]' : 'bg-ink-high'}`} />)}
      </div>
    </div>
  );
}

export default function JobbPage({ sub = '', ga }) {
  const [del, resten = ''] = sub.split('/');
  const { data, fel, ladda } = useJobb('');
  const [besked, setBesked] = useState(null);
  const [form, setForm] = useState(false);
  const stang = useCallback(() => setBesked(null), []);

  const rapportManad = del === 'rapport'
    ? (/^\d{4}-(0[1-9]|1[0-2])$/.test(resten) ? resten : data && (data.rapport.oppen ? data.rapport.manad : data.idag.slice(0, 7)))
    : null;
  const id = del && del !== 'rapport' ? del : '';

  // Flyttar ett jobb och visar besked med Ångra. Ger true om det gick.
  const flytta = useCallback(async (jobb, till) => {
    try {
      const { jobb: nytt, fore } = await anropa(jobb.id, 'PATCH', till);
      await ladda();
      setBesked({
        text: KLART[nytt.status](nytt),
        angra: async () => {
          try {
            await anropa(jobb.id, 'PATCH', fore);
            await ladda();
            setBesked({ text: 'Ångrat' });
          } catch (e) {
            setBesked({ text: e.message, fel: true });
          }
        },
      });
      return true;
    } catch (e) {
      setBesked({ text: e.message, fel: true });
      return false;
    }
  }, [ladda]);

  // Knapparna i Discord. Adressen byts direkt, så att en omladdning inte gör om det.
  const gjord = useRef('');
  useEffect(() => {
    if (!data || !id || !['sokt', 'nej'].includes(resten) || gjord.current === sub) return;
    gjord.current = sub;
    ga(id, { ersatt: true });
    const jobb = data.jobb.find((j) => j.id === id);
    if (!jobb) setBesked({ text: 'Jobbet finns inte i listan', fel: true });
    else if (['tips', 'bort', 'nej'].includes(jobb.status)) flytta(jobb, { status: resten });
    else setBesked({ text: `Jobbet är redan sökt ${jobb.soktDatum}` });
  }, [data, id, resten, sub, ga, flytta]);

  const bocka = async (manad, skickad) => {
    try {
      await anropa(`rapport/${manad}`, 'PUT', { skickad });
      await ladda();
      setBesked({ text: skickad ? `Rapporten för ${manadsnamn(manad)} är avbockad` : 'Ångrat' });
    } catch (e) {
      setBesked({ text: e.message, fel: true });
    }
  };

  const laggTill = async (falt) => {
    const { jobb } = await anropa('', 'POST', falt);
    await ladda();
    setForm(false);
    setBesked({ text: `${jobb.titel} är sparat som sökt` });
  };

  const taBort = async (jobb) => {
    try {
      await anropa(jobb.id, 'DELETE');
      ga('', { ersatt: true });
      await ladda();
      setBesked({ text: 'Jobbet är borttaget' });
    } catch (e) {
      setBesked({ text: e.message, fel: true });
    }
  };

  const flikar = [{ id: '', namn: 'Tavlan' }, { id: 'rapport', namn: 'Rapporten' }];
  const paminn = data && data.rapport.oppen && !data.rapporter[data.rapport.manad] && del !== 'rapport';

  return (
    <div className="flex flex-col gap-5">
      {!id && (
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="mb-2 font-display text-[28px] font-semibold tracking-tight text-white sm:text-[30px]">Jobb</h1>
            {data && <Mal data={data} />}
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <nav aria-label="Delar av Jobb-fliken" className="flex-1 sm:flex-none">
              <ul className="flex gap-1 rounded-xl bg-white/[0.03] p-1 ring-1 ring-ink-line">
                {flikar.map((f) => (
                  <li key={f.id} className="flex flex-1 sm:flex-none">
                    <a
                      href={`#/jobb${f.id ? `/${f.id}` : ''}`}
                      aria-current={f.id === del ? 'page' : undefined}
                      className={`flex min-h-[44px] flex-1 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors ${f.id === del ? 'bg-accent-soft text-white' : 'text-gray-300 hover:bg-white/[0.04] hover:text-white'}`}
                    >
                      {f.namn}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
            <Knapp className="!min-h-[52px] !px-3.5" aria-expanded={form} aria-label="Lägg till ett jobb du sökt" title="Lägg till ett jobb du sökt" onClick={() => setForm(!form)}><Plus className="h-5 w-5" aria-hidden="true" /></Knapp>
          </div>
        </div>
      )}

      {data && form && !id && (
        <Panel titel="Lägg till ett jobb du sökt" under="För jobb utanför tipsen, till exempel från LinkedIn eller en spontanansökan.">
          <Formular idag={data.idag} spara={laggTill} stang={() => setForm(false)} knapp="Lägg till" />
        </Panel>
      )}

      {paminn && !id && (
        <a href="#/jobb/rapport" className="flex items-center gap-3 rounded-xl bg-[#ffd166]/10 px-4 py-3 text-sm text-gray-100 ring-1 ring-inset ring-[#ffd166]/25 hover:bg-[#ffd166]/15">
          <ClipboardList className="h-5 w-5 shrink-0 text-[#ffd166]" aria-hidden="true" />
          <span>Aktivitetsrapporten för {manadsnamn(data.rapport.manad)} ska in senast den {data.rapport.sista}:e.</span>
        </a>
      )}

      {!data ? (fel ? <Fel fel={fel} igen={ladda} /> : <Laddar rader={6} />)
        : rapportManad ? <Rapport key={rapportManad} data={data} manad={rapportManad} bocka={bocka} visaForm={() => { setForm(true); window.scrollTo({ top: 0 }); }} />
          : id ? <Detalj key={id} id={id} data={data} flytta={flytta} taBort={taBort} laddaLista={ladda} />
            : <Tavla data={data} flytta={flytta} />}
      <Besked besked={besked} stang={stang} />
    </div>
  );
}
