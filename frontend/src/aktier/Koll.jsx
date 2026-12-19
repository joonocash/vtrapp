// Koll innan köp (#/aktier/koll/ASTS): AI-panelen granskar en aktie. Agenterna blir
// klara en i taget, och Chefen svarar för tre sätt att köpa: över dagen, några veckor,
// och ett år eller mer.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ExternalLink, Minus, RefreshCw, TriangleAlert, X } from 'lucide-react';
import { anropa, useAktier } from './api.js';
import { klocka, kurs, dag as datum, tal } from './format.js';
import { AvanzaKnapp, Fel, Knapp, Procent, SparaLank } from './ui.jsx';
import { Laddar, Panel, Val } from '../wow/ui.jsx';

const AGENTER = [
  { id: 'nyheter', namn: 'Nyhetsagenten', ser: 'Läser rubrikerna' },
  { id: 'bolag', namn: 'Bolagsagenten', ser: 'Kollar bolagets siffror' },
  { id: 'kurs', namn: 'Kursagenten', ser: 'Kollar kurs och volym' },
  { id: 'skeptiker', namn: 'Skeptikern', ser: 'Letar skäl att låta bli' },
  { id: 'chef', namn: 'Chefen', ser: 'Väger ihop allt' },
];

const OMDOME = {
  rimligt: { text: 'Ser rimligt ut', farg: '#4ade80', Ikon: Check },
  tveksamt: { text: 'Tveksamt', farg: '#ffd166', Ikon: Minus },
  avsta: { text: 'Avstå', farg: '#f87171', Ikon: X },
};

const RUBRIK = {
  veckor: 'Passar att äga några veckor',
  lang: 'Passar att äga länge, ett år eller mer',
  bada: 'Passar både några veckor och längre',
  tveksam: 'Panelen är tveksam just nu',
  inget: 'Panelen skulle låta bli just nu',
};
const rubrik = (r) => RUBRIK[r.bast === 'inget' && [r.veckor.omdome, r.lang.omdome].includes('tveksamt') ? 'tveksam' : r.bast];

function Omdome({ titel, svar, stark }) {
  const { text, farg, Ikon } = OMDOME[svar.omdome];
  return (
    <div className={`flex flex-col gap-2 rounded-xl p-4 ${stark ? 'bg-ink-high ring-1 ring-ink-line-strong' : 'bg-ink'}`}>
      <p className="text-[13px] text-gray-400">{titel}</p>
      <p className="flex items-center gap-2 font-display text-lg font-semibold" style={{ color: farg }}>
        <Ikon className="h-5 w-5 shrink-0" strokeWidth={2.6} aria-hidden="true" /> {text}
      </p>
      {svar.sankt?.length > 0 ? (
        <>
          <p className="text-sm text-gray-200">{svar.sankt.join('. ')}. Därför sänks svaret, vad agenterna än tycker.</p>
          <p className="text-[13px] text-gray-400">Chefen skrev: {svar.text}</p>
        </>
      ) : (
        <p className="text-sm text-gray-200">{svar.text}</p>
      )}
    </div>
  );
}

const BETYG = { '-2': 'Mycket dåligt', '-1': 'Dåligt', 0: 'Varken eller', 1: 'Bra', 2: 'Mycket bra' };
const ALLVAR = { 1: 'Vanlig risk', 2: 'Tveka', 3: 'Låt bli' };
const betygFarg = (r) => (r.allvar ? ['#b4bdd0', '#ffd166', '#f87171'][r.allvar - 1] : r.betyg > 0 ? '#4ade80' : r.betyg < 0 ? '#f87171' : '#b4bdd0');

function Okanda({ siffror }) {
  if (!siffror?.length) return null;
  return (
    <p className="mt-1.5 flex items-start gap-1.5 text-[13px] text-[#fdba74]">
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {siffror.map((x) => tal(x, Number.isInteger(x) ? 0 : 1)).join(', ')} finns inte i underlaget. Lita inte på den siffran.
    </p>
  );
}

function Agent({ agent, rapport, jobbar }) {
  return (
    <li className="flex gap-3 border-t border-ink-line py-3.5 first:border-0 first:pt-0 last:pb-0">
      <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center" aria-hidden="true">
        {rapport ? (
          rapport.fel ? <X className="h-4 w-4 text-[#f87171]" /> : <Check className="h-4 w-4 text-accent" strokeWidth={3} />
        ) : jobbar ? (
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/15 border-t-accent" />
        ) : (
          <span className="h-2 w-2 rounded-full bg-gray-600" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className={`font-medium ${rapport || jobbar ? 'text-white' : 'text-gray-400'}`}>{agent.namn}</span>
          {rapport && !rapport.fel && !rapport.saknas && (
            <span className="text-[13px]" style={{ color: betygFarg(rapport) }}>{rapport.allvar ? ALLVAR[rapport.allvar] : BETYG[rapport.betyg]}</span>
          )}
          {rapport?.varning && <span className="inline-flex items-center gap-1 text-[13px] text-[#fca5a5]"><TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" /> varning{typeof rapport.varning === 'string' && `: ${rapport.varning}`}</span>}
        </p>
        <p className={`text-sm ${rapport && !rapport.fel ? 'text-gray-200' : 'text-gray-400'}`}>
          {rapport ? (rapport.fel ? `Kunde inte svara: ${rapport.fel}` : rapport.text) : agent.ser}
        </p>
        <Okanda siffror={rapport?.okanda} />
      </div>
    </li>
  );
}

function IngenNyckel() {
  return (
    <Panel titel="Panelen är inte på än">
      <p className="max-w-2xl text-sm text-gray-300">
        Agenterna körs gratis hos Groq och behöver en nyckel. Lägg raden <code className="text-white">GROQ_API_KEY=din-nyckel</code> i <code className="text-white">~/vtrapp/backend/.env</code> på webbservern och kör <code className="text-white">pm2 restart vtrapp-backend</code>.
      </p>
    </Panel>
  );
}

// Bolagets senaste rapport hos SEC: varningen om den finns, annars en rad om att den är läst
function Rapport({ rapport: r }) {
  if (!r) return null;
  if (r.fel) {
    return (
      <p className="flex items-start gap-1.5 text-[13px] text-[#fdba74]">
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">Bolagets rapport hos SEC är inte med i bedömningen. {typeof r.fel === 'string' && `${r.fel}.`}</span>
      </p>
    );
  }
  const lank = (
    <a href={r.lank} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gray-200 underline decoration-gray-500 underline-offset-2 hover:text-white">
      Läs rapporten <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
    </a>
  );
  const datum_ = datum(Date.parse(r.datum)).replace(/\.$/, ''); // "6 nov." mitt i en mening
  if (!r.citat) return <p className="text-[13px] text-gray-400">Ingen varning om bolagets överlevnad i senaste rapporten till SEC, {datum_}. {lank}</p>;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-[#f87171]/10 p-4 text-sm ring-1 ring-inset ring-[#f87171]/40">
      <p className="flex items-start gap-2 font-medium text-white">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#f87171]" aria-hidden="true" /> Bolaget skriver själv att det är osäkert om det kan leva vidare
      </p>
      <blockquote lang="en" className="break-words text-gray-200">”{r.citat}”</blockquote>
      <p className="text-[13px] text-gray-400">Ur rapporten till USA:s finansinspektion SEC, {datum_}. {lank}</p>
    </div>
  );
}

const ochLista = (a) => (a.length > 1 ? `${a.slice(0, -1).join(', ')} och ${a.at(-1)}` : a[0]);

// "Nyhetsagenten och Bolagsagenten: gemini-3.5-flash-lite. Chefen: gpt-oss-120b."
function VemSvarade({ r }) {
  if (!r.av) return null;
  const svar = [...r.rapporter.filter((x) => x.av).map((x) => [x.namn, x.av]), ['Chefen', r.av]];
  const modeller = [...new Set(svar.map(([, av]) => av.modell))];
  const byten = [...new Set(svar.map(([, av]) => av.byte).filter(Boolean))];
  return (
    <p className="break-words text-[13px] text-gray-400">
      {modeller.map((m) => `${ochLista(svar.filter(([, av]) => av.modell === m).map(([namn]) => namn))}: ${m.split('/').pop()}.`).join(' ')}
      {byten.length > 0 && ` ${ochLista(byten)}, så en reserv tog över.`}
    </p>
  );
}

const PLANER = [{ id: 'veckor', namn: 'Några veckor' }, { id: 'lang', namn: 'Ett år eller mer' }];

function Kop({ aktie, bast, kop, sparaLank }) {
  const [plan, setPlan] = useState(bast === 'lang' ? 'lang' : 'veckor');
  const [letar, setLetar] = useState(false);
  const [upptagen, setUpptagen] = useState(false);
  return (
    <Panel titel="Om du köper" under="Planen visas i Discord, så att du minns hur du tänkte.">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm text-gray-300">Jag tänker äga den</span>
        <Val etikett="Hur länge" alternativ={PLANER} val={plan} onVal={setPlan} />
      </div>
      <div className="flex flex-wrap gap-2">
        <AvanzaKnapp rad={aktie} stil="stark" onSok={() => setLetar(true)} className="flex-1 sm:flex-none" />
        <Knapp className="flex-1 sm:flex-none" disabled={upptagen} onClick={async () => { setUpptagen(true); await kop(aktie.symbol, plan); setUpptagen(false); }}>
          {aktie.ager && <Check className="h-4 w-4 text-[#4ade80]" aria-hidden="true" />}{aktie.ager ? 'Köpt, köp mer' : 'Jag köpte'}
        </Knapp>
      </div>
      {letar && !aktie.harLank && <SparaLank rad={aktie} sparaLank={sparaLank} stang={() => setLetar(false)} />}
    </Panel>
  );
}

export default function Koll({ symbol, version, kop, sparaLank }) {
  const vag = `panel/${encodeURIComponent(symbol)}`;
  const { data, fel, ladda } = useAktier(vag, (d) => (d?.status === 'kor' ? 1_500 : 60_000));
  const [startfel, setStartfel] = useState(null);
  const startad = useRef('');

  const starta = useCallback(async (igen) => {
    setStartfel(null);
    try {
      await anropa(vag, 'POST', { igen });
      await ladda();
    } catch (e) {
      setStartfel(e.message);
    }
  }, [vag, ladda]);

  // Öppnar man sidan för en aktie som aldrig granskats, eller där svaret är från en
  // annan dag, börjar panelen direkt. Nyare svar visas som de är.
  useEffect(() => {
    if (!data || data.aktie.symbol !== symbol || !data.ai || startad.current === symbol) return;
    startad.current = symbol;
    const gammalt = data.resultat && Date.now() - data.resultat.tid > 12 * 3600_000;
    if (data.status === 'ingen' || (data.status === 'klar' && gammalt)) starta(true);
  }, [data, symbol, starta]);

  useEffect(() => { if (version) ladda(); }, [version, ladda]);

  const tillbaka = (
    <a href="#/aktier/usa" className="inline-flex min-h-[44px] w-fit items-center gap-2 text-sm text-gray-300 hover:text-white">
      <ArrowLeft className="h-4 w-4" aria-hidden="true" /> USA just nu
    </a>
  );
  if (!data || data.aktie.symbol !== symbol) return <div className="flex flex-col gap-3">{tillbaka}{fel ? <Fel fel={fel} igen={ladda} /> : <Laddar rader={5} />}</div>;

  const { aktie, resultat: r, status } = data;
  const kor = status === 'kor';
  const rapporter = Object.fromEntries((kor ? data.steg : r?.rapporter || []).map((x) => [x.id, x]));
  const forstaKlara = ['nyheter', 'bolag', 'kurs'].every((id) => rapporter[id]);
  const jobbar = (id) => kor && !data.vantar && (id === 'skeptiker' ? forstaKlara : id === 'chef' ? Boolean(rapporter.skeptiker) : true);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col">
        {tillbaka}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-2xl font-semibold text-white">{aktie.symbol}</h2>
            <p className="text-sm text-gray-400">{aktie.namn}</p>
          </div>
          <p className="tabular text-right font-display text-xl font-medium text-white">
            {kurs(aktie.tal.kurs, aktie.valuta)} <Procent x={aktie.tal.idag} className="text-base" /> <span className="font-sans text-sm font-normal text-gray-400">{data.marknad?.handelsdag ? 'idag' : 'senast'}</span>
          </p>
        </div>
        {aktie.tal.volymNu != null && (
          <p className="mt-2 text-[13px] text-gray-400">
            Volym senaste två veckorna: {tal(aktie.tal.volymNu, 1)}× mot månaderna innan, {tal(aktie.tal.volymUpp, 0)}{'\u00a0'}% på dagar då kursen steg
          </p>
        )}
      </div>

      {!data.ai && <IngenNyckel />}

      {(status === 'fel' || startfel) && (
        <div className="panel flex flex-wrap items-center justify-between gap-3 p-5" role="alert">
          <p className="text-sm text-gray-200"><span className="font-medium text-white">Panelen blev inte klar.</span> {startfel || data.fel}.</p>
          <Knapp onClick={() => starta(true)}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Försök igen</Knapp>
        </div>
      )}

      {r && !kor && (
        <section className="panel flex flex-col gap-4 p-5 sm:p-6" aria-label="Panelens svar">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-xl font-semibold text-white">{rubrik(r)}</h3>
              <p className="mt-0.5 text-[13px] text-gray-400">Granskad {datum(r.tid)} klockan {klocka(r.tid)}, när kursen var {kurs(r.kurs, aktie.valuta)}</p>
            </div>
            <Knapp stil="tyst" disabled={!data.ai} onClick={() => starta(true)}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Granska igen</Knapp>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <Omdome titel="Över dagen" svar={r.dag} />
            <Omdome titel="Några veckor" svar={r.veckor} stark={r.bast === 'veckor' || r.bast === 'bada'} />
            <Omdome titel="Ett år eller mer" svar={r.lang} stark={r.bast === 'lang' || r.bast === 'bada'} />
          </div>
          <Okanda siffror={r.okanda} />
          <Rapport rapport={r.rapport} />
          <p className="text-sm text-gray-300">
            {r.andrar && <><span className="font-medium text-white">Skulle ändra svaret:</span> {r.andrar} </>}
            {r.dagarTillRapport != null && <><span className="font-medium text-white">Nästa rapport:</span> om ungefär {r.dagarTillRapport} dagar.</>}
          </p>
        </section>
      )}

      {data.ai && (r || kor) && (
        <Panel
          titel={kor ? 'Panelen jobbar' : 'Så tyckte agenterna'}
          under={kor
            ? (data.vantar ? `${data.vantar} ${data.vantar === 1 ? 'aktie' : 'aktier'} före i kön` : 'Brukar ta under en minut, men kan ta några när Gemini eller Groq har mycket att göra.')
            : 'De tre första ser bara sitt eget underlag, så att de inte smittar varandra.'}
        >
          <ul className="flex flex-col" aria-live="polite">
            {AGENTER.filter((a) => kor || a.id !== 'chef').map((a) => <Agent key={a.id} agent={a} rapport={rapporter[a.id]} jobbar={jobbar(a.id)} />)}
          </ul>
          {!kor && r && <VemSvarade r={r} />}
          {!kor && r?.nyheter?.length > 0 && (
            <details className="text-sm">
              <summary className="min-h-[32px] cursor-pointer text-gray-300 hover:text-white">Rubrikerna som Nyhetsagenten läste</summary>
              <ul className="mt-2 flex flex-col gap-1.5 text-[13px]">
                {r.nyheter.map((n) => (
                  <li key={n.lank}><a href={n.lank} target="_blank" rel="noreferrer" lang="en" className="text-gray-300 underline decoration-gray-600 underline-offset-2 hover:text-white">{n.rubrik}</a>{n.kalla && <span className="text-gray-400"> · {n.kalla}</span>}</li>
                ))}
              </ul>
            </details>
          )}
        </Panel>
      )}

      <Kop key={`${symbol}-${r?.tid || 0}`} aktie={aktie} bast={r?.bast} kop={kop} sparaLank={sparaLank} />
      <p className="text-xs text-gray-400">Panelen är AI och kan ha fel. Den vet inte hur din ekonomi ser ut. Det är ett underlag, inget köpråd.</p>
    </div>
  );
}
