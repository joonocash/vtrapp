// Byggstenar för Aktier-flikens vyer. Paneler och rutor delas med WoW-fliken.
import { useState } from 'react';
import { AlertTriangle, ExternalLink, RefreshCw, Search, Users } from 'lucide-react';
import { farg, procent } from './format.js';

const BAS = 'inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-medium transition-colors disabled:opacity-50';
const STIL = {
  stark: 'bg-accent-strong text-white hover:bg-accent',
  vanlig: 'bg-ink-high text-gray-100 ring-1 ring-inset ring-ink-line-strong hover:bg-gray-700',
  tyst: 'px-3 text-gray-300 hover:bg-white/[0.05] hover:text-white',
};

export function Knapp({ stil = 'vanlig', className = '', ...rest }) {
  return <button type="button" className={`${BAS} ${STIL[stil]} ${className}`} {...rest} />;
}

// liten = bara ikonen på mobil, där raden annars blir för trång
// navigator.clipboard finns bara på https, och sajten körs på http hemma.
function kopiera(text) {
  const f = document.createElement('textarea');
  f.value = text;
  f.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(f);
  f.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    // får inte kopiera: då får man skriva namnet själv
  }
  f.remove();
  return ok;
}

// Finns ingen direktlänk öppnas Avanzas sök med bolagsnamnet kopierat. Med onSok kan
// raden då visa fältet där man klistrar in rätt länk (SparaLank).
export function AvanzaKnapp({ rad, stil = 'vanlig', liten = false, onSok, className = '' }) {
  const Ikon = rad.harLank ? ExternalLink : Search;
  return (
    <a
      href={rad.avanza}
      target="_blank"
      rel="noreferrer"
      onClick={rad.harLank ? undefined : () => { kopiera(rad.sokord); onSok?.(); }}
      className={`${BAS} ${STIL[stil]} ${className}`}
      aria-label={rad.harLank ? `Öppna ${rad.symbol} i Avanza` : `Sök efter ${rad.symbol} hos Avanza`}
    >
      <span className={liten ? 'hidden sm:inline' : undefined}>{!rad.harLank && <span className="hidden sm:inline">Hitta i </span>}Avanza</span>
      <Ikon className="h-4 w-4" aria-hidden="true" />
    </a>
  );
}

// Vad panelen tyckte, kort. Samma ord på kort, i listor och i Discord.
const PASSAR = {
  veckor: ['Passar några veckor', '#4ade80'],
  lang: ['Passar ett år eller mer', '#4ade80'],
  bada: ['Passar kort och långt', '#4ade80'],
  tveksam: ['Panelen tvekar', '#ffd166'],
  inget: ['Panelen avstår', '#fca5a5'],
};

export function KollKnapp({ rad, stil = 'vanlig', bara = false, className = '' }) {
  const p = rad.panel && PASSAR[rad.panel.bast];
  return (
    <a href={`#/aktier/koll/${encodeURIComponent(rad.symbol)}`} className={`${BAS} ${STIL[stil]} ${className}`} aria-label={`Koll innan köp av ${rad.symbol}${p ? `: ${p[0]}` : ''}`}>
      <Users className="h-4 w-4" aria-hidden="true" style={p && stil !== 'stark' ? { color: p[1] } : undefined} />
      {!bara && (p ? p[0] : 'Koll innan köp')}
    </a>
  );
}

export function SparaLank({ rad, sparaLank, stang }) {
  const [lank, setLank] = useState('');
  return (
    <form
      className="flex w-full flex-col gap-2 rounded-xl bg-ink p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (lank.trim() && (await sparaLank(rad.symbol, lank))) stang();
      }}
    >
      <label className="flex flex-col gap-2 text-[13px] text-gray-300">
        <span><span className="font-medium text-white">{rad.sokord}</span> är kopierat. Klistra in det i Avanzas sök och öppna aktien. Klistra sen in aktiens adress här, så går knappen rakt dit nästa gång.</span>
        <input inputMode="url" autoComplete="off" value={lank} onChange={(e) => setLank(e.target.value)} placeholder="https://www.avanza.se/aktier/…" className={FALT} />
      </label>
      <div className="flex gap-2">
        <Knapp type="submit" stil="stark" disabled={!lank.trim()}>Spara länken</Knapp>
        <Knapp stil="tyst" onClick={stang}>Inte nu</Knapp>
      </div>
    </form>
  );
}

export function Procent({ x, className = '' }) {
  return <span className={`tabular ${className}`} style={{ color: farg(x) }}>{procent(x)}</span>;
}

export const FALT =
  'min-h-[44px] min-w-0 rounded-lg border border-ink-line-strong bg-ink px-3 text-base text-white placeholder:text-gray-500 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent sm:text-sm';

export function Fel({ fel, igen }) {
  return (
    <div className="panel flex flex-col items-start gap-3 p-6" role="alert">
      <p className="flex items-center gap-2 font-display text-lg font-semibold text-white">
        <AlertTriangle className="h-5 w-5 text-[#fb923c]" aria-hidden="true" /> Det gick inte att hämta
      </p>
      <p className="text-sm text-gray-300">{fel.message}</p>
      <Knapp stil="stark" onClick={igen}>
        <RefreshCw className="h-4 w-4" aria-hidden="true" /> Försök igen
      </Knapp>
    </div>
  );
}
