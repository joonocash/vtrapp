// Veckans aktier: före öppning första handelsdagen väljer AI:n upp till fem aktier som kan
// röra sig under veckan. Den låtsasköper dem och säljer vid öppning en vecka senare.
// Börsläget avgör hur många. Facit jämför AI:n med reglernas bästa och med S&P 500, efter avgifter.
import { useEffect, useState } from 'react';
import { Check, RefreshCw, Trash2, TriangleAlert } from 'lucide-react';
import { anropa, useAktier } from './api.js';
import { datum, klocka, kurs, procent, tal } from './format.js';
import { AvanzaKnapp, Fel, Knapp, KollKnapp, Procent, SparaLank } from './ui.jsx';
import { Laddar, Panel, Ruta, Tom } from '../wow/ui.jsx';

const FARG = { rapport: '#ffd166', volym: '#9dbbff', studs: '#fdba74', trend: '#86efac', bransch: '#c4b5fd' };

function Signaler({ lista }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Signaler">
      {lista.map((s) => (
        <li key={s.id} className="rounded-md bg-white/[0.05] px-2 py-0.5 text-xs" style={{ color: FARG[s.id] }}>{s.namn}</li>
      ))}
    </ul>
  );
}

const LOTTO = { hopp: ['Stora hopp på rapporter', '#ffd166'], blankad: ['Mycket blankad', '#fca5a5'], fart: ['Litet bolag med fart', '#9dbbff'] };

// Lotteriet: chansbollar som reglerna väljer, med låtsas-stop på −15 %
function Lotteri({ v, stopp, kop, sparaLank }) {
  if (!v.lotteri) return null;
  const rader = v.lotteri.val.map((x) => ({ x, k: v.kandidater.find((k) => k.symbol === x.symbol) })).filter((r) => r.k);
  return (
    <Panel titel="Lotteri" under={`Små chansbollar som kan röra sig mycket åt båda hållen. Reglerna väljer, utan AI, och låtsas-stoppen ligger på −${stopp} %. Sådana här aktier går i snitt sämre än börsen, så facit får visa om det stämmer här.`}>
      {rader.length ? (
        <ul className="flex flex-col">
          {rader.map(({ x, k }) => <LottoRad key={x.symbol} x={x} k={k} kop={kop} sparaLank={sparaLank} />)}
        </ul>
      ) : (
        <Tom>Inga chansbollar den här veckan.</Tom>
      )}
      {v.lotteri.bortvalda?.length > 0 && (
        <p className="text-xs text-gray-400">Sållades bort: {v.lotteri.bortvalda.map((b) => `${b.symbol} (${b.varfor.toLowerCase()})`).join(', ')}.</p>
      )}
    </Panel>
  );
}

function LottoRad({ x, k, kop, sparaLank }) {
  const [upptagen, setUpptagen] = useState(false);
  const [letar, setLetar] = useState(false);
  return (
    <li className="flex flex-col gap-2 border-t border-ink-line py-3.5 first:border-0 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-white">{k.symbol}</p>
          <p className="truncate text-[13px] text-gray-400">{k.namn}</p>
        </div>
        <div className="tabular text-right text-sm">
          <p className="text-gray-200">{kurs(k.kurs, k.valuta)}</p>
          {(k.procent ?? k.sedanKop) != null && <p className="text-[13px]"><Procent x={k.procent ?? k.sedanKop} /> <span className="text-gray-400">{k.procent != null ? 'veckan' : 'sedan köpet'}</span></p>}
        </div>
      </div>
      <ul className="flex flex-wrap gap-1.5" aria-label="Varför den är med">
        {x.signaler.map((s) => <li key={s} className="rounded-md bg-white/[0.05] px-2 py-0.5 text-xs" style={{ color: LOTTO[s][1] }}>{LOTTO[s][0]}</li>)}
      </ul>
      <p className="text-sm text-gray-200">{x.varfor}</p>
      <Extra rad={{ ...k, underStopp: k.underStoppLotteri, lottoRad: true }} />
      <div className="flex flex-wrap gap-2">
        <KollKnapp rad={k} stil="tyst" bara className="!px-3" />
        <AvanzaKnapp rad={k} onSok={() => setLetar(true)} className="flex-1" />
        <Knapp className="flex-1" disabled={upptagen} onClick={async () => { setUpptagen(true); await kop(k.symbol, 'veckor'); setUpptagen(false); }}>
          {k.ager && <Check className="h-4 w-4 text-[#4ade80]" aria-hidden="true" />}{k.ager ? 'Köpt, köp mer' : 'Jag köpte'}
        </Knapp>
      </div>
      {letar && !k.harLank && <SparaLank rad={k} sparaLank={sparaLank} stang={() => setLetar(false)} />}
    </li>
  );
}

const OMDOME = { rimligt: ['ja', '#4ade80'], tveksamt: ['tvekar', '#ffd166'], avsta: ['nej', '#fca5a5'] };

function Val({ rad, val, behalls, kop, sparaLank }) {
  const [upptagen, setUpptagen] = useState(false);
  const [letar, setLetar] = useState(false);
  return (
    <li className="panel flex flex-col gap-3.5 p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-semibold text-white">{rad.symbol}</h3>
          <p className="truncate text-[13px] text-gray-400">{rad.namn}</p>
          {behalls && <p className="mt-1 text-xs text-[#ffd166]">Behålls från förra veckan</p>}
        </div>
        <div className="tabular shrink-0 text-right">
          <p className="font-medium text-white">{kurs(rad.kurs, rad.valuta)}</p>
          {rad.procent != null ? <p className="text-[13px]"><Procent x={rad.procent} /> <span className="text-gray-400">veckan</span></p>
            : rad.sedanKop != null ? <p className="text-[13px]"><Procent x={rad.sedanKop} /> <span className="text-gray-400">sedan köpet</span></p>
              : rad.rorelse5 != null && <p className="text-[13px]"><Procent x={rad.rorelse5} /> <span className="text-gray-400">förra veckan</span></p>}
        </div>
      </div>
      <Signaler lista={rad.signaler} />
      <Extra rad={rad} />
      {(val.varfor || val.risk) && (
        <dl className="flex flex-col gap-2 text-sm">
          {val.varfor && <div><dt className="text-xs font-medium text-[#86efac]">Varför</dt><dd className="text-gray-200">{val.varfor}</dd></div>}
          {val.risk && <div><dt className="text-xs font-medium text-[#fca5a5]">Risk</dt><dd className="text-gray-200">{val.risk}</dd></div>}
        </dl>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        <KollKnapp rad={{ ...rad, panel: rad.panel && { bast: rad.panel.bast } }} className="w-full" />
        <AvanzaKnapp rad={rad} onSok={() => setLetar(true)} className="flex-1" />
        <Knapp className="flex-1" disabled={upptagen} onClick={async () => { setUpptagen(true); await kop(rad.symbol, 'veckor'); setUpptagen(false); }}>
          {rad.ager && <Check className="h-4 w-4 text-[#4ade80]" aria-hidden="true" />}{rad.ager ? 'Köpt, köp mer' : 'Jag köpte'}
        </Knapp>
      </div>
      {letar && !rad.harLank && <SparaLank rad={rad} sparaLank={sparaLank} stang={() => setLetar(false)} />}
    </li>
  );
}

// Förhandeln, stop-nivån och en svag bransch: det som kan ändra ett köp
function Extra({ rad }) {
  const f = rad.forhandel;
  const rader = [
    rad.underStopp && [`Under stop-nivån sedan ${datum(rad.underStopp.d)}`, '#fca5a5'],
    rad.hopp && [`${rad.lottoRad ? 'Senaste rapporterna' : `Brukar röra sig ungefär ${tal(rad.hopp.typisk, 1)}\u00a0% på rapporterna, senaste`}: ${rad.hopp.senaste.map((x) => procent(x)).join(', ')}${rad.hopp.uppskattad ? ' (dagarna är uppskattade)' : ''}`, '#b4bdd0'],
    f && Math.abs(f.procent) >= 0.05 && [`Förhandeln ${procent(f.procent)}${f.procent >= 4 ? ', köpet blir dyrare' : f.procent <= -4 ? ', kolla nyheterna' : ''}`, Math.abs(f.procent) >= 4 ? '#ffd166' : '#b4bdd0'],
    rad.bransch?.lage === 'svag' && [`Svag bransch: ${rad.bransch.namn.toLowerCase()}, ${procent(rad.bransch.mot)} mot S&P 500`, '#b4bdd0'],
  ].filter(Boolean);
  if (!rader.length) return null;
  return (
    <ul className="flex flex-col gap-0.5 text-[13px]">
      {rader.map(([t, farg]) => <li key={t} style={{ color: farg }}>{t}</li>)}
    </ul>
  );
}

const LAGEN = { gron: ['grönt', '#4ade80'], gul: ['gult', '#ffd166'], rod: ['rött', '#f87171'] };

function Borslage({ lage }) {
  if (!lage) return null;
  const [namn, farg] = LAGEN[lage.lage];
  return (
    <div className="flex items-start gap-2.5 rounded-xl bg-ink-high px-4 py-3">
      <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: farg }} aria-hidden="true" />
      <p className="text-sm text-gray-200">
        <span className="font-medium text-white">Börsläget är {namn}, högst {lage.max} köp.</span>{' '}
        <span className="text-gray-400">{lage.skal.join('. ')}.</span>
      </p>
    </div>
  );
}

function Byten({ byten, forra, gjort }) {
  const grupper = [
    [gjort ? 'Såldes' : 'Sälj vid öppning', byten.salj, '#fca5a5', `Förra veckans val, köpt ${datum(forra.kopt || forra.kopDag, false)}`],
    [gjort ? 'Behölls' : 'Behåll', byten.behall, '#ffd166'],
    [gjort ? 'Köptes' : 'Köp vid öppning', byten.kop, '#4ade80'],
  ].filter(([, lista], i) => lista.length || i === 2);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {grupper.map(([namn, lista, farg, under]) => (
        <div key={namn} className="rounded-xl bg-ink-high px-4 py-3">
          <p className="text-xs font-medium" style={{ color: farg }}>{namn}</p>
          <p className="mt-1 font-display text-lg font-semibold text-white">{lista.length ? lista.join(', ') : 'Inga nya'}</p>
          {under && <p className="text-xs text-gray-400">{under}</p>}
        </div>
      ))}
    </div>
  );
}

function Status({ data, upptagen, kor }) {
  const v = data.aktuell;
  if (data.pagar) {
    return (
      <p className="flex items-center gap-2 text-sm text-gray-200" role="status">
        <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-white/15 border-t-accent" aria-hidden="true" />
        {data.pagar.steg}. Det tar några minuter.
      </p>
    );
  }
  const nyttVal = !v || v.id !== data.nasta.id;
  if (v?.kopt && !nyttVal) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Knapp stil={v ? 'vanlig' : 'stark'} disabled={upptagen} onClick={() => kor(!nyttVal)}>
        <RefreshCw className="h-4 w-4" aria-hidden="true" /> {nyttVal ? `Gör valet för vecka ${data.nasta.nummer}` : 'Gör om med färska kurser'}
      </Knapp>
      <span className="text-xs text-gray-400">
        {nyttVal ? `Görs annars av sig själv ${datum(data.nasta.kopDag)} runt kl 13.` : `Valet gjordes ${datum(new Date(v.skapad).toLocaleDateString('sv-SE'))} kl ${klocka(v.skapad)}. Det går att göra om fram till öppningen.`}
      </span>
    </div>
  );
}

function Facit({ data }) {
  const t = data.totalt;
  return (
    <Panel titel="Facit" under={`Låtsasköp vid öppning, sälj vid öppning en vecka senare. Efter ${tal(data.avgift * 2, 0)} % i avgift per byte: courtage och valutaväxling, ${tal(data.avgift / 2, 2)} % vardera åt varje håll. Med stop säljs en aktie direkt om den faller ${data.stopp} % under köpet.`}>
      {t.veckor ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Ruta etikett="AI:ns val, totalt" varde={procent(t.ai)} farg={t.ai >= t.index ? '#4ade80' : '#f87171'} under={`Slog S&P 500 ${t.aiSlog} av ${t.veckor} veckor`} />
            <Ruta etikett={`AI:ns val med stop −${data.stopp} %`} varde={procent(t.aiStopp)} farg={t.aiStopp >= t.index ? '#4ade80' : '#f87171'} under={`Slog S&P 500 ${t.aiStoppSlog} av ${t.veckor} veckor`} />
            <Ruta etikett="Reglernas bästa" varde={procent(t.regler)} farg={t.regler >= t.index ? '#4ade80' : '#f87171'} under={`Slog S&P 500 ${t.reglerSlog} av ${t.veckor} veckor`} />
            <Ruta
              etikett={`Lotteri, stop \u2212${data.stoppLotteri} %`}
              varde={t.lotteri.veckor ? procent(t.lotteri.total) : '–'}
              farg={!t.lotteri.veckor ? '#b4bdd0' : t.lotteri.total >= t.lotteri.index ? '#4ade80' : '#f87171'}
              under={t.lotteri.veckor ? `S&P 500 ${procent(t.lotteri.index)} samma ${t.lotteri.veckor === 1 ? 'vecka' : `${t.lotteri.veckor} veckor`}` : 'Kommer när en vecka med Lotteri är slut'}
            />
            <Ruta etikett="S&P 500, utan avgifter" varde={procent(t.index)} farg="#d5dbe7" under={`${t.veckor} ${t.veckor === 1 ? 'vecka' : 'veckor'}`} />
          </div>
          <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-gray-400">AI mot S&P 500</dt><dd className="text-gray-200">{t.slump.aiIndex.text}.</dd></div>
            <div><dt className="text-xs text-gray-400">AI mot reglerna</dt><dd className="text-gray-200">{t.slump.aiRegler.text}.</dd></div>
          </dl>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px] sm:text-sm">
              <thead>
                <tr className="text-left text-xs text-gray-400">
                  <th scope="col" className="py-2 pr-3 font-medium">Vecka</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">AI</th>
                  <th scope="col" className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Med stop</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Regler</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Lotteri</th>
                  <th scope="col" className="py-2 text-right font-medium">S&P 500</th>
                </tr>
              </thead>
              <tbody className="tabular">
                {data.facit.map((v) => (
                  <tr key={v.id} className="border-t border-ink-line">
                    <th scope="row" className="py-2 pr-3 text-left font-normal">
                      <span className="text-white">v. {v.nummer}</span>
                      <span className="block text-xs text-gray-400">{v.val.length ? v.val.join(', ') : 'inga köp'}{v.reserv ? ' (reglerna valde)' : ''}</span>
                    </th>
                    <td className="whitespace-nowrap py-2 pr-2 text-right sm:pr-3"><Procent x={v.ai} /></td>
                    <td className="hidden whitespace-nowrap py-2 pr-3 text-right sm:table-cell"><Procent x={v.aiStopp} /></td>
                    <td className="whitespace-nowrap py-2 pr-2 text-right sm:pr-3"><Procent x={v.regler} /></td>
                    <td className="whitespace-nowrap py-2 pr-2 text-right sm:pr-3">{v.lotteri == null ? <span className="text-gray-500">–</span> : <Procent x={v.lotteri} />}</td>
                    <td className="whitespace-nowrap py-2 text-right"><Procent x={v.index} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <Tom>Första facit kommer när den första veckan är slut, efter öppningen måndagen efter.</Tom>
      )}
      <p className="text-xs text-gray-400">En vecka är mest slump. Det behövs ungefär ett halvår innan siffrorna säger något om AI:n är bättre än reglerna.</p>
    </Panel>
  );
}

function Signalfacit({ data }) {
  return (
    <Panel titel="Hur signalerna gått" under="Alla sparade kandidater, inte bara de som köptes. En vecka mot S&P 500, före avgifter.">
      <ul className="flex flex-col">
        {data.signaler.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 border-t border-ink-line py-2.5 first:border-0 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <p className="text-sm" style={{ color: FARG[s.id] }}>{s.namn}</p>
              <p className="text-xs text-gray-400">{s.antal ? `${s.antal} aktier, ${Math.round(s.slog)} % slog index` : 'Inga än'}{s.mogen ? ' · Veckochefen ser siffran' : ''}</p>
            </div>
            {s.antal > 0 && <Procent x={s.mot} className="font-medium" />}
          </li>
        ))}
      </ul>
      <p className="text-xs text-gray-400">Veckochefen får se en signals siffror först efter fyra veckor och tio aktier.</p>
    </Panel>
  );
}

const STATUS = { gissning: ['Gissning', '#b4bdd0'], anvands: ['Används', '#4ade80'], avfardad: ['Avfärdad', '#fca5a5'] };

function Lardomar({ data, ladda }) {
  const [fel, setFel] = useState(null);
  const ordning = { anvands: 0, gissning: 1, avfardad: 2 };
  const lista = [...data.lardomar].sort((a, b) => ordning[a.status] - ordning[b.status]);
  return (
    <Panel titel="Vad AI:n lärt sig" under="Efter varje vecka skriver Efteranalysen ner lärdomar. En lärdom måste stämma tre veckor innan Veckochefen får se den.">
      {data.analys?.text && <p className="rounded-xl bg-ink-high px-4 py-3 text-sm text-gray-200"><span className="text-gray-400">Vecka {data.analys.nummer}: </span>{data.analys.text}</p>}
      {data.analys?.fel && <p className="text-sm text-[#fdba74]">Efteranalysen för vecka {data.analys.nummer} gick inte: {data.analys.fel}</p>}
      {lista.length ? (
        <ul className="flex flex-col">
          {lista.map((l) => (
            <li key={l.id} className="flex items-start gap-3 border-t border-ink-line py-2.5 first:border-0 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <p className={`text-sm ${l.status === 'avfardad' ? 'text-gray-400 line-through' : 'text-gray-200'}`}>{l.text}</p>
                <p className="text-xs text-gray-400">
                  <span style={{ color: STATUS[l.status][1] }}>{STATUS[l.status][0]}</span> · stämde {l.stamde}, stämde inte {l.stammeInte}
                </p>
              </div>
              <Knapp
                stil="tyst"
                className="!px-3"
                aria-label={`Ta bort lärdomen: ${l.text}`}
                onClick={async () => {
                  try {
                    await anropa(`veckan/lardom/${encodeURIComponent(l.id)}`, 'DELETE');
                    setFel(null);
                    await ladda();
                  } catch (e) {
                    setFel(e.message);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Knapp>
            </li>
          ))}
        </ul>
      ) : (
        <Tom>Inga lärdomar än. De första kommer när en vecka är slut.</Tom>
      )}
      {fel && <p className="text-sm text-[#fca5a5]" role="alert">{fel}</p>}
    </Panel>
  );
}

const VISA_FORST = 8;

export default function Veckan({ version, kop, sparaLank }) {
  const { data, fel, ladda } = useAktier('veckan', (d) => (d?.pagar ? 4_000 : 120_000));
  const [upptagen, setUpptagen] = useState(false);
  const [allaKandidater, setAllaKandidater] = useState(false);
  const [korFel, setKorFel] = useState(null);
  useEffect(() => { if (version) ladda(); }, [version, ladda]);

  if (!data) return fel ? <Fel fel={fel} igen={ladda} /> : <Laddar rader={5} />;

  const kor = async (igen) => {
    setUpptagen(true);
    setKorFel(null);
    try {
      await anropa('veckan/kor', 'POST', { igen });
    } catch (e) {
      setKorFel(e.message);
    }
    await ladda();
    setUpptagen(false);
  };

  const v = data.aktuell;
  const visaFel = korFel || (data.fel && !data.pagar && data.fel.id === data.nasta.id ? data.fel.text : null);
  const valda = v ? v.ai.val.map((x) => ({ val: x, rad: v.kandidater.find((k) => k.symbol === x.symbol) })).filter((x) => x.rad) : [];
  const ovriga = v ? v.kandidater.filter((k) => k.signaler.length && !v.ai.val.some((x) => x.symbol === k.symbol)) : [];
  const forra = data.forra;

  return (
    <div className="flex flex-col gap-7">
      <section aria-label="Veckans val" className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-[19px] font-semibold text-white">{v ? `Vecka ${v.nummer}` : 'Veckans aktier'}</h2>
          <p className="mt-1 max-w-2xl text-sm text-gray-400">
            {v
              ? <>AI:n {v.kopt ? 'köpte' : 'köper'} på låtsas vid öppning {datum(v.kopt || v.kopDag)} och säljer vid öppning {datum(v.salt || v.saljDag)}. Den letar efter rapporter i veckan, kraftigt ökad volym, fall som kan studsa och stark trend. Panelen granskar de åtta bästa, och Veckochefen väljer så många som börsläget tillåter.</>
              : <>Före öppning första handelsdagen letar AI:n efter aktier som kan röra sig under veckan, och låtsasköper upp till fem. En vecka senare säljer den och ser hur det gick.</>}
          </p>
        </div>
        {!data.ai && <p className="text-sm text-[#fdba74]">AI:n är inte på, så reglerna väljer. Lägg in GROQ_API_KEY i backend/.env på servern.</p>}
        <Status data={data} upptagen={upptagen} kor={kor} />
        {visaFel && <p className="flex items-start gap-1.5 text-sm text-[#fca5a5]" role="alert"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{visaFel}</p>}

        {v && (
          <>
            <Borslage lage={v.borslage} />
            {data.byten && forra && <Byten byten={data.byten} forra={forra} gjort={Boolean(v.kopt)} />}
            {v.hittills && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Ruta etikett="AI:ns val hittills" varde={procent(v.hittills.ai)} farg={v.hittills.ai >= (v.hittills.index ?? 0) ? '#4ade80' : '#f87171'} under="Före avgifter" />
                <Ruta etikett="Reglernas val hittills" varde={procent(v.hittills.regler)} farg="#d5dbe7" under="Före avgifter" />
                {v.hittills.lotteri != null && <Ruta etikett="Lotteriet hittills" varde={procent(v.hittills.lotteri)} farg="#d5dbe7" under="Före avgifter" />}
                <Ruta etikett="S&P 500 hittills" varde={procent(v.hittills.index)} farg="#d5dbe7" under={`Sedan öppningen ${datum(v.kopt, false)}`} />
              </div>
            )}
            {v.ai.reserv && data.ai && <p className="text-sm text-[#fdba74]">AI:n kunde inte välja{v.ai.fel ? ` (${v.ai.fel})` : ''}, så reglerna valde.</p>}
            {v.ai.text && <p className="max-w-2xl text-sm text-gray-200">{v.ai.text}</p>}
            {valda.length ? (
              <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {valda.map(({ val, rad }) => <Val key={rad.symbol} rad={rad} val={val} behalls={data.byten?.behall.includes(rad.symbol)} kop={kop} sparaLank={sparaLank} />)}
              </ul>
            ) : (
              <Tom>AI:n valde inga aktier den här veckan. Att stå över är också ett val.</Tom>
            )}
          </>
        )}
      </section>

      {v && <Lotteri v={v} stopp={data.stoppLotteri} kop={kop} sparaLank={sparaLank} />}

      {v && ovriga.length > 0 && (
        <Panel titel="Fler kandidater" under={`Sorterade efter signaler. Reglerna köper de översta, utan AI, lika många som börsläget tillåter.${v.kalender ? ` Rapporterna kommer från ${v.kalender}.` : ' Rapportkalendern gick inte att nå.'}`}>
          {v.reglerBortvalda?.length > 0 && (
            <p className="text-xs text-gray-400">Reglerna hoppade över: {v.reglerBortvalda.map((b) => `${b.symbol} (${b.varfor.toLowerCase()})`).join(', ')}.</p>
          )}
          {v.rapportTvivel?.length > 0 && (
            <p className="text-xs text-gray-400">
              Rapportdatum som inte stämde med Yahoo räknas inte: {v.rapportTvivel.map((x) => `${x.symbol} (Nasdaq ${datum(x.nasdaq, false)}, Yahoo ${datum(x.yahoo, false)})`).join(', ')}.
            </p>
          )}
          <ul className="flex flex-col">
            {(allaKandidater ? ovriga : ovriga.slice(0, VISA_FORST)).map((k) => {
              const inte = v.ai.inte?.find((x) => x.symbol === k.symbol);
              const o = k.panel && OMDOME[k.panel.veckor];
              return (
                <li key={k.symbol} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-ink-line py-3 first:border-0 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-white">{k.symbol}</p>
                    <p className="truncate text-[13px] text-gray-400">{k.namn}</p>
                  </div>
                  <div className="tabular text-right text-sm">
                    <p className="text-gray-200">{kurs(k.kurs, k.valuta)}{(k.procent ?? k.sedanKop) != null && <> <Procent x={k.procent ?? k.sedanKop} /></>}</p>
                    {o && <p className="text-xs" style={{ color: o[1] }}>Panelen {o[0]}</p>}
                  </div>
                  <div className="flex shrink-0">
                    <KollKnapp rad={k} stil="tyst" bara className="!px-3" />
                    <AvanzaKnapp rad={k} stil="tyst" liten className="!px-3" />
                  </div>
                  <div className="flex w-full flex-col gap-1">
                    <Signaler lista={k.signaler} />
                    <Extra rad={k} />
                    {inte && <p className="text-[13px] text-gray-300">Valdes inte: {inte.varfor}</p>}
                    {v.regler.includes(k.symbol) && <p className="text-xs text-gray-400">Reglerna köper den här veckan.</p>}
                  </div>
                </li>
              );
            })}
          </ul>
          {ovriga.length > VISA_FORST && (
            <Knapp stil="tyst" className="self-start" onClick={() => setAllaKandidater((x) => !x)} aria-expanded={allaKandidater}>
              {allaKandidater ? 'Visa färre' : `Visa alla ${ovriga.length}`}
            </Knapp>
          )}
        </Panel>
      )}

      {forra?.hittills && !forra.stangd && (
        <Panel titel={`Förra veckan, vecka ${forra.nummer}`} under="Inte slut än: den säljs vid öppning. Före avgifter, till senaste kursen.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Ruta etikett="AI" varde={procent(forra.hittills.ai)} farg="#d5dbe7" under={forra.ai.val.map((x) => x.symbol).join(', ') || 'Inga köp'} />
            <Ruta etikett="Reglerna" varde={procent(forra.hittills.regler)} farg="#d5dbe7" under={forra.regler.join(', ') || 'Inga köp'} />
            {forra.hittills.lotteri != null && <Ruta etikett="Lotteriet" varde={procent(forra.hittills.lotteri)} farg="#d5dbe7" under={forra.lotteri.val.map((x) => x.symbol).join(', ') || 'Inga köp'} />}
            <Ruta etikett="S&P 500" varde={procent(forra.hittills.index)} farg="#d5dbe7" />
          </div>
        </Panel>
      )}

      <Facit data={data} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Signalfacit data={data} />
        <Lardomar data={data} ladda={ladda} />
      </div>
    </div>
  );
}
