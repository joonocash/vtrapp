// Byggstenar för Jobb-fliken.
import { useEffect, useRef, useState } from 'react';
import { Check, Clock, Copy } from 'lucide-react';
import { Knapp } from '../aktier/ui.jsx';
import { kopiera } from '../utils/kopiera.js';
import { sista } from './format.js';

const poangFarg = (p) => (p >= 9 ? '#4ade80' : p >= 7 ? '#ffd166' : '#b4bdd0');

export function Poang({ p, stor = false }) {
  if (p == null) return null;
  return (
    <span
      className={`tabular shrink-0 rounded-lg font-display font-semibold ${stor ? 'bg-ink-high px-3.5 py-2 text-2xl' : 'grid h-9 w-9 place-items-center bg-ink text-base'}`}
      style={{ color: poangFarg(p) }}
      aria-label={`${p} av 10`}
      title={`${p} av 10`}
    >
      {p}{stor && <span className="text-sm font-medium text-gray-400"> av 10</span>}
    </span>
  );
}

const NIVA = ['text-gray-400', 'text-[#ffd166]', 'text-[#fca5a5]'];

export function Sista({ jobb, idag }) {
  const { text, niva } = sista(jobb, idag);
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] font-medium ${NIVA[niva]}`}>
      <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {text}
    </span>
  );
}

export function KopieraKnapp({ text, etikett, stil = 'vanlig', children = 'Kopiera', onKopierat, className = '' }) {
  const [lage, setLage] = useState('');
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Knapp
      stil={stil}
      className={className}
      aria-label={etikett}
      onClick={() => {
        const ok = kopiera(text);
        setLage(ok ? 'ok' : 'fel');
        if (ok) onKopierat?.();
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setLage(''), 1800);
      }}
    >
      {lage === 'ok' ? <Check className="h-4 w-4 text-[#4ade80]" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
      <span aria-live="polite">{lage === 'ok' ? 'Kopierat' : lage === 'fel' ? 'Gick inte' : children}</span>
    </Knapp>
  );
}

// Sparar medan man skriver. Ger [värde, sätt, läge], där läge är '', 'skriver', 'sparat' eller 'fel'.
export function useAutospar(start, spara) {
  const [varde, setVarde] = useState(start);
  const [lage, setLage] = useState('');
  const timer = useRef(0);
  const osparat = useRef(null);
  const sparaRef = useRef(spara);
  sparaRef.current = spara;

  const skicka = useRef(async () => {
    clearTimeout(timer.current);
    if (osparat.current == null) return;
    const text = osparat.current;
    osparat.current = null;
    try {
      await sparaRef.current(text);
      if (osparat.current == null) setLage('sparat');
    } catch {
      osparat.current ??= text; // försöks igen vid nästa tangent eller när man lämnar sidan
      setLage('fel');
    }
  });

  useEffect(() => {
    const nu = skicka.current;
    return () => { nu(); };
  }, []);

  const satt = (text) => {
    setVarde(text);
    setLage('skriver');
    osparat.current = text;
    clearTimeout(timer.current);
    timer.current = setTimeout(skicka.current, 700);
  };
  // Nytt innehåll utifrån (ett färskt brev): visa det utan att spara tillbaka det
  const byt = (text) => {
    clearTimeout(timer.current);
    osparat.current = null;
    setVarde(text);
    setLage('');
  };
  return { varde, satt, byt, lage, nu: () => skicka.current() };
}

export function Sparlage({ lage }) {
  return (
    <span className={`text-xs ${lage === 'fel' ? 'text-[#fca5a5]' : 'text-gray-400'}`} role="status">
      {{ skriver: 'Sparar…', sparat: 'Sparat', fel: 'Gick inte att spara' }[lage] || ''}
    </span>
  );
}
