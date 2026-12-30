// Yrkesguiden: vägen 1–300 för alla yrken, billigast eller med vinst, plus vad som är värt att crafta och sälja.
import { useEffect, useState } from 'react';
import { ExternalLink, Smartphone, TriangleAlert } from 'lucide-react';
import { useBockar, useWow } from './api.js';
import { Fel, GULD, ItemNamn, Laddar, MINUS, PLUS, Panel, Ruta, Stapel, Tom, Val } from './ui.jsx';
import { kvalitetsfarg, pengar, saljtakt } from './format.js';
import { LAGEN, guideVag, jamforLank, useGuide } from './guide.js';

const STEGFARG = { orange: '#fb923c', yellow: '#ffd166', green: '#4ade80' };
const FARGTEXT = { orange: 'alltid skill-up', yellow: 'oftast skill-up', green: 'ibland skill-up' };
const plats = (where) => (where === 'vendor' ? 'hos vendor' : 'på AH');

// Netto från servern är en kostnad: minus betyder att du går plus.
const netto = (kostnad) => pengar(-kostnad, { tecken: true });
const nettofarg = (kostnad) => (kostnad < 0 ? PLUS : kostnad > 0 ? MINUS : '#ffffff');

function SkillFalt({ id, etikett, varde, platshallare, onKlar }) {
  const [text, setText] = useState(varde ?? '');
  useEffect(() => setText(varde ?? ''), [varde]);
  const klar = () => String(text) !== String(varde ?? '') && onKlar(text);
  return (
    <label htmlFor={id} className="flex items-center gap-2 text-sm text-gray-300">
      {etikett}
      <input
        id={id}
        inputMode="numeric"
        value={text}
        placeholder={String(platshallare ?? '')}
        onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 3))}
        onBlur={klar}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="tabular h-10 w-16 rounded-lg bg-ink px-2 text-center text-white ring-1 ring-ink-line placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-accent"
      />
    </label>
  );
}

function Installningar({ data, val, andra }) {
  const alla = data?.all || (data?.professions || []).map((p) => ({ name: p.name, skill: p.skill }));
  const plan = data?.plan;
  const valt = plan?.profession || val.yrke;
  return (
    <Panel className="flex-[1_1_100%]">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-8" role="group" aria-label="Yrke">
        {alla.map((p) => (
          <button
            key={p.name}
            type="button"
            aria-pressed={p.name === valt}
            onClick={() => andra({ yrke: p.name, fran: null, till: null })}
            className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl px-2 text-sm font-medium transition-colors ${
              p.name === valt ? 'bg-accent-soft text-white ring-2 ring-inset ring-accent' : 'bg-ink-high text-gray-200 hover:bg-[#1d2740]'
            }`}
          >
            {p.name}
            <span className="tabular text-xs font-normal text-gray-400">{p.skill != null ? `du har ${p.skill}` : 'inte ditt yrke'}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Val etikett="Läge" val={val.lage} onVal={(lage) => andra({ lage })} alternativ={LAGEN} />
        <div className="flex items-center gap-3">
          <SkillFalt id="guide-fran" etikett="Från" varde={val.fran} platshallare={plan?.skill} onKlar={(fran) => andra({ fran })} />
          <SkillFalt id="guide-till" etikett="till" varde={val.till} platshallare={plan?.target} onKlar={(till) => andra({ till })} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {plan?.own_skill != null && plan.own_skill < 300 && (
            <button type="button" onClick={() => andra({ fran: null, till: 300 })} className="min-h-[36px] rounded-lg bg-white/5 px-3 text-sm text-gray-200 hover:bg-white/10">
              Min skill → 300
            </button>
          )}
          <button type="button" onClick={() => andra({ fran: 1, till: 300 })} className="min-h-[36px] rounded-lg bg-white/5 px-3 text-sm text-gray-200 hover:bg-white/10">
            1 → 300
          </button>
          {(val.fran != null || val.till != null) && (
            <button type="button" onClick={() => andra({ fran: null, till: null })} className="min-h-[36px] rounded-lg px-3 text-sm text-gray-400 hover:text-white">
              Nollställ
            </button>
          )}
        </div>
      </div>
      <p className="text-[13px] text-gray-400">
        {val.lage === 'vinst'
          ? 'Räknar med att du säljer det du craftar på AH, men högst hälften av det som brukar säljas på tre dagar. Resten går till vendorn.'
          : 'Lägsta kostnad per skill-up. Det du craftar räknas bara till vendorpris.'}
      </p>
    </Panel>
  );
}

function Steg({ plan }) {
  const storst = Math.max(...plan.steps.map((s) => Math.abs(s.cost)), 1);
  return (
    <ol className="flex flex-col">
      {plan.steps.map((s) => (
        <li key={`${s.from}-${s.recipe}`} className="flex gap-3 border-t border-ink-line py-3 first:border-0 first:pt-0">
          <span className="tabular w-[72px] shrink-0 pt-0.5 text-sm font-medium text-gray-300">
            {s.from}–{s.to}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 font-medium text-white">
                {s.recipe} <span className="tabular font-normal text-gray-400">×{s.count}</span>
              </span>
              <span className="tabular shrink-0 font-semibold" style={{ color: plan.mode === 'vinst' ? nettofarg(s.cost) : '#ffffff' }}>
                {plan.mode === 'vinst' ? netto(s.cost) : pengar(s.cost)}
              </span>
            </div>
            <div className="mt-1.5">
              <Stapel procent={(Math.abs(s.cost) / storst) * 100} farg={STEGFARG[s.color]} hojd="h-1" etikett={`${s.recipe}: ${netto(s.cost)}`} />
            </div>
            <p className="mt-1.5 text-xs text-gray-400">
              {FARGTEXT[s.color]}
              {s.buy ? (
                <span className="text-[#b4c8ff]"> · köp receptet {plats(s.buy.where)}, {pengar(s.buy.price)}</span>
              ) : s.learn ? (
                ' · lär dig hos trainern'
              ) : (
                ''
              )}
              {s.alternatives?.length > 0 && ` · annars ${s.alternatives.map((a) => a.recipe).join(' eller ')}`}
            </p>
            {s.thin && (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-[#fdba74]">
                <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Materialet räcker inte till på AH just nu
              </p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Inkop({ plan, navigera }) {
  const { bockar, vaxla, rensa } = useBockar(`wow-inkop-${plan.profession}-${plan.target}`);
  const kvar = plan.shopping.filter((i) => i.buy > 0 && !bockar[i.id]).reduce((s, i) => s + i.cost, 0);
  return (
    <Panel
      titel="Inköpslista"
      under="Det du har i väskor och bank är avdraget"
      hoger={
        Object.values(bockar).some(Boolean) && (
          <button type="button" onClick={rensa} className="min-h-[36px] rounded-lg px-2 text-xs text-gray-400 hover:text-white">
            Avmarkera alla
          </button>
        )
      }
    >
      {plan.buy_recipes?.length > 0 && (
        <div className="rounded-xl bg-ink-high p-3.5 ring-1 ring-inset ring-accent">
          <h3 className="text-[13px] font-semibold text-white">Recept att köpa</h3>
          <ul className="mt-1.5 flex flex-col gap-1">
            {plan.buy_recipes.map((r) => (
              <li key={r.id} className="flex justify-between gap-3 text-sm">
                <span className="min-w-0">
                  <ItemNamn item={{ ...r, name: r.name || r.recipe }} /> <span className="text-gray-400">skill {r.req}, {plats(r.where)}</span>
                </span>
                <span className="tabular shrink-0 text-white">{pengar(r.price)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul>
        {plan.shopping.map((i) => {
          const klar = i.buy === 0 || bockar[i.id];
          return (
            <li key={i.id} className="border-t border-ink-line first:border-0">
              <label className="flex min-h-[44px] cursor-pointer items-center gap-3 py-1.5">
                <input type="checkbox" checked={Boolean(klar)} disabled={i.buy === 0} onChange={() => vaxla(i.id)} className="h-[18px] w-[18px] shrink-0 accent-accent" />
                <span className="min-w-0 flex-1">
                  <span style={{ color: klar ? '#8e99b1' : kvalitetsfarg(i.quality) }}>
                    {i.name || `Item ${i.id}`} <span className="tabular text-gray-400">×{i.buy || i.need}</span>
                  </span>
                  {(i.source === 'vendor' || i.short) && (
                    <span className={`block text-xs ${i.short ? 'text-[#fdba74]' : 'text-gray-400'}`}>
                      {i.short ? (i.listed ? `bara ${i.listed} ute på AH` : 'inte ute på AH nu') : 'vendor'}
                    </span>
                  )}
                </span>
                <span className="tabular shrink-0 text-right text-white">{i.buy ? pengar(i.cost) : 'har allt'}</span>
              </label>
            </li>
          );
        })}
      </ul>
      <div className="flex items-baseline justify-between border-t border-ink-line-strong pt-3">
        <span className="text-gray-300">Kvar att köpa</span>
        <span className="tabular font-display text-2xl font-semibold" style={{ color: GULD }}>{pengar(kvar)}</span>
      </div>
      <button
        type="button"
        onClick={() => navigera('ah')}
        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-white hover:bg-accent-strong"
      >
        <Smartphone className="h-4 w-4" aria-hidden="true" /> Öppna vid AH
      </button>
    </Panel>
  );
}

function Saljlista({ plan }) {
  const [alla, setAlla] = useState(false);
  const lista = (plan.sells || []).filter((s) => s.ah > 0);
  if (plan.mode !== 'vinst') return null;
  return (
    <Panel titel="Sälj på AH" under="Lägg ut några åt gången, priset sjunker om du lägger ut allt">
      {!lista.length ? (
        <Tom>Inget på den här vägen säljer tillräckligt bra på AH just nu.</Tom>
      ) : (
        <ul>
          {lista.slice(0, alla ? lista.length : 7).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 border-t border-ink-line py-2.5 first:border-0">
              <span className="min-w-0">
                <ItemNamn item={s} href={`#/wow/marknad/${s.id}`} /> <span className="tabular text-gray-400">×{s.ah}</span>
                <span className="block text-xs text-gray-400">
                  {saljtakt(s.per_day)}
                  {s.vendor > 0 ? ` · ${s.vendor} till vendorn` : ''}
                </span>
              </span>
              <span className="tabular shrink-0" style={{ color: PLUS }}>{pengar(s.value)}</span>
            </li>
          ))}
        </ul>
      )}
      {lista.length > 7 && (
        <button type="button" onClick={() => setAlla(!alla)} className="min-h-[36px] self-start rounded-lg text-sm text-gray-400 hover:text-white">
          {alla ? 'Visa färre' : `Visa alla ${lista.length}`}
        </button>
      )}
    </Panel>
  );
}

function Vinstcraft({ yrke }) {
  const { data, fel, laddar } = useWow(yrke ? `craft/profit?prof=${encodeURIComponent(yrke)}` : null);
  if (fel) return null; // guiden ovanför visar redan om något är fel
  return (
    <Panel
      titel="Värt att crafta och sälja just nu"
      under={data ? `${data.profession} upp till skill ${data.skill} · efter AH:s avgift, sorterat på vinst per dag` : undefined}
      className="flex-[1_1_100%]"
    >
      {laddar || !data ? (
        <Laddar rader={4} />
      ) : !data.items.length ? (
        <Tom>Inget ger vinst just nu. Det kräver kända priser och att varan säljs minst en gång om dagen.</Tom>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.items.slice(0, 12).map((i) => (
            <li key={`${i.id}-${i.recipe}`} className="flex flex-col gap-1.5 rounded-xl bg-ink-high p-4">
              <div className="flex items-start justify-between gap-2">
                <ItemNamn item={{ ...i, name: i.name || i.recipe }} href={`#/wow/marknad/${i.id}`} />
                <span className="shrink-0 text-xs text-gray-400">{saljtakt(i.per_day)}</span>
              </div>
              <div className="tabular font-display text-xl font-semibold" style={{ color: PLUS }}>
                {pengar(i.profit, { tecken: true })}
                <span className="text-sm font-normal text-gray-400"> per craft</span>
              </div>
              <div className="tabular text-[13px] text-gray-300">
                material {pengar(i.cost)}, säljs för {pengar(i.income)}
                {i.makes > 1 ? ` (${i.makes} st)` : ''}
              </div>
              {(i.buy || i.thin || i.cooldown) && (
                <div className="text-xs text-[#fdba74]">
                  {[
                    i.buy && `receptet kostar ${pengar(i.buy.price)} ${plats(i.buy.where)}`,
                    i.thin && 'ont om material',
                    i.cooldown && 'har cooldown',
                  ].filter(Boolean).join(' · ')}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default function Yrken({ navigera }) {
  const [val, andra] = useGuide();
  const { data, fel, laddar, ladda } = useWow(guideVag(val));
  const plan = data?.plan;
  const lank = jamforLank(data?.compare, plan);

  if (fel) return <Fel fel={fel} igen={ladda} />;
  return (
    <div className="flex flex-wrap gap-5">
      <Installningar data={data} val={val} andra={andra} />
      {laddar || !data ? (
        <div className="flex-[1_1_100%]"><Laddar rader={6} /></div>
      ) : !plan ? (
        <Panel className="flex-[1_1_100%]"><Tom>Välj ett yrke ovan.</Tom></Panel>
      ) : (
        <>
          <div className="grid flex-[1_1_100%] grid-cols-2 gap-3 lg:grid-cols-4">
            <Ruta etikett={plan.total_cost < 0 ? 'Du går plus' : 'Kostar netto'} varde={pengar(Math.abs(plan.total_cost))} farg={plan.mode === 'vinst' ? nettofarg(plan.total_cost) : GULD} under={`skill ${plan.skill} → ${plan.stuck_at ?? plan.target}`} />
            <Ruta etikett="Lägg ut först" varde={pengar((plan.spend ?? plan.to_buy_cost) + (plan.recipe_cost || 0))} under="material och recept" />
            <Ruta etikett="Får tillbaka" varde={pengar(plan.income ?? 0)} under={plan.mode === 'vinst' ? 'AH och vendor' : 'vendor'} />
            <Ruta etikett="Antal crafts" varde={plan.steps.reduce((s, x) => s + x.count, 0)} under={plan.buy_recipes?.length ? `${plan.buy_recipes.length} recept att köpa` : 'inga recept att köpa'} />
          </div>
          <Panel
            titel={`${plan.profession} ${plan.skill} → ${plan.target}`}
            under="Dagens priser i ditt auktionshus"
            className="flex-[2_1_520px] self-start"
            hoger={
              lank && (
                <a href={lank} target="_blank" rel="noreferrer" className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-white/5 px-3 text-sm font-medium text-gray-200 hover:bg-white/10">
                  Jämför med ForeverWowCraft <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )
            }
          >
            {plan.needs_training && plan.own_skill === plan.skill && (
              <p className="rounded-xl bg-[#fb923c]/10 px-3.5 py-2.5 text-sm text-[#fdba74]">
                Du är på max för din nivå. Träna nästa nivå hos trainern först.
              </p>
            )}
            {!plan.steps.length ? (
              <Tom>Hittar inget recept med kända priser härifrån. Prisdatan kanske inte räcker än.</Tom>
            ) : (
              <Steg plan={plan} />
            )}
            {plan.stuck_at != null && plan.steps.length > 0 && (
              <p className="rounded-xl bg-[#fb923c]/10 px-3.5 py-2.5 text-sm text-[#fdba74]">
                Vid {plan.stuck_at} tar recepten med kända priser slut. Summan ovan gäller bara fram till dit.
              </p>
            )}
            {!plan.used_known && plan.own_skill != null && (
              <p className="text-xs text-gray-400">
                Jag ser inte vilka recept du kan. Öppna yrkesfönstret en gång i spelet med addonet på, så räknas de in.
              </p>
            )}
          </Panel>
          <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-5">
            {plan.shopping.length > 0 && <Inkop plan={plan} navigera={navigera} />}
            <Saljlista plan={plan} />
          </div>
          <Vinstcraft yrke={plan.profession} />
        </>
      )}
    </div>
  );
}
