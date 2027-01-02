// Pratar med backendens /api/jobb.
import { useCallback, useEffect, useRef, useState } from 'react';

const TIMEOUT_MS = 15_000;

export async function anropa(sokvag = '', metod = 'GET', body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`/api/jobb${sokvag ? `/${sokvag}` : ''}`, {
      method: metod,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(typeof data?.error === 'string' ? data.error : `Servern svarade med fel ${r.status}`);
    return data;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Servern svarade inte i tid');
    if (e instanceof TypeError) throw new Error('Ingen kontakt med servern');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// Hämtar sokvag, och igen när man kommer tillbaka till fliken.
// nr gör att ett gammalt svar aldrig skriver över ett nyare.
export function useJobb(sokvag) {
  const [data, setData] = useState(null);
  const [fel, setFel] = useState(null);
  const nr = useRef(0);

  const ladda = useCallback(async () => {
    const mitt = ++nr.current;
    try {
      const d = await anropa(sokvag);
      if (nr.current !== mitt) return;
      setData(d);
      setFel(null);
    } catch (e) {
      if (nr.current === mitt) setFel(e);
    }
  }, [sokvag]);

  useEffect(() => {
    ladda();
    const igen = () => document.visibilityState === 'visible' && ladda();
    document.addEventListener('visibilitychange', igen);
    return () => {
      nr.current++;
      document.removeEventListener('visibilitychange', igen);
    };
  }, [ladda]);

  return { data, fel, ladda };
}

// Ber n8n skriva ett brev. Svaret går inte att läsa (annan adress), men kastar om
// n8n inte nås. Det gör den bara hemifrån.
export function bestallBrev(n8n, id) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  return fetch(brevLank(n8n, id), { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

export const brevLank = (n8n, id) => `${n8n}/webhook/jobb-brev?id=${encodeURIComponent(id)}`;
