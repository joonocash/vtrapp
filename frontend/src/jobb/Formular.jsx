// Fälten i aktivitetsrapporten. Används för att lägga till ett jobb och för att rätta.
import { useState } from 'react';
import { FALT, Knapp } from '../aktier/ui.jsx';

const ETIKETT = 'flex min-w-0 flex-col gap-1.5 text-[13px] font-medium text-gray-300';

function Flerval({ namn, val, varde, onVal }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-[13px] font-medium text-gray-300">{namn}</legend>
      <div className="flex flex-wrap gap-1 rounded-[10px] bg-ink p-[3px]">
        {val.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === varde}
            onClick={() => onVal(v)}
            className={`min-h-[40px] flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors ${v === varde ? 'bg-accent-soft text-white' : 'text-gray-300 hover:text-white'}`}
          >
            {v}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

const TOMT = { yrkesroll: '', arbetsgivare: '', omfattning: 'Heltid', plats: 'Sverige', ort: '', annons: 'Ja', lank: '' };

export default function Formular({ jobb, idag, spara, stang, knapp }) {
  const [f, setF] = useState({ ...TOMT, soktDatum: idag, ...jobb });
  const [fel, setFel] = useState('');
  const [upptagen, setUpptagen] = useState(false);
  const satt = (k) => (v) => setF((x) => ({ ...x, [k]: v?.target ? v.target.value : v }));
  const medDatum = !jobb || Boolean(jobb.soktDatum);
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (upptagen) return;
        setUpptagen(true);
        setFel('');
        try {
          const { yrkesroll, arbetsgivare, omfattning, plats, ort, annons, lank, soktDatum } = f;
          await spara({ yrkesroll, arbetsgivare, omfattning, plats, ort, annons, lank, ...(medDatum && { soktDatum }) });
        } catch (err) {
          setFel(err.message);
          setUpptagen(false);
        }
      }}
    >
      <label className={ETIKETT}>Yrkesroll<input required value={f.yrkesroll} onChange={satt('yrkesroll')} placeholder="Projektledare, IT" className={FALT} /></label>
      <label className={ETIKETT}>Arbetsgivare<input required value={f.arbetsgivare} onChange={satt('arbetsgivare')} className={FALT} /></label>
      <Flerval namn="Omfattning" val={['Heltid', 'Deltid', 'Timmar vid behov']} varde={f.omfattning} onVal={satt('omfattning')} />
      <Flerval namn="Var finns jobbet?" val={['Sverige', 'Obestämd ort', 'Utomlands']} varde={f.plats} onVal={satt('plats')} />
      <label className={ETIKETT}>Ort<input value={f.ort} onChange={satt('ort')} placeholder="Göteborg" className={FALT} /></label>
      {medDatum && <label className={ETIKETT}>Datum du sökte<input type="date" required max={idag} min={jobb?.publicerad || undefined} value={f.soktDatum} onChange={satt('soktDatum')} className={FALT} /></label>}
      <Flerval namn="Svarade du på en annons?" val={['Ja', 'Nej']} varde={f.annons} onVal={satt('annons')} />
      <label className={ETIKETT}>Länk till annonsen (valfritt)<input inputMode="url" value={f.lank} onChange={satt('lank')} placeholder="https://" className={FALT} /></label>
      {fel && <p className="text-sm text-[#fca5a5] sm:col-span-2" role="alert">{fel}</p>}
      <div className="flex gap-2 sm:col-span-2">
        <Knapp type="submit" stil="stark" disabled={upptagen}>{knapp}</Knapp>
        <Knapp stil="tyst" onClick={stang}>Avbryt</Knapp>
      </div>
    </form>
  );
}
