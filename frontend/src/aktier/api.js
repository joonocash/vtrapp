// Pratar med backendens /api/aktier.
import { useCallback, useEffect, useRef, useState } from 'react';

const TIMEOUT_MS = 90_000; // första skanningen av USA kan ta en stund

export async function anropa(sokvag, metod = 'GET', body, signal) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  const avbryt = () => ctrl.abort();
  signal?.addEventListener('abort', avbryt);
  try {
    const r = await fetch(`/api/aktier/${sokvag}`, {
      method: metod,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) throw new Error(typeof data?.error === 'string' ? data.error : `Servern svarade med fel ${r.status}`);
    return data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', avbryt);
  }
}

// Hämtar sokvag, och igen varje `intervall` ms när fliken syns. Högst ett anrop åt gången.
// `intervall` kan vara en funktion av senaste svaret.
export function useAktier(sokvag, intervall = 0) {
  const [data, setData] = useState(null);
  const [fel, setFel] = useState(null);
  const pagar = useRef(null);

  const ladda = useCallback(async () => {
    pagar.current?.abort();
    const ctrl = new AbortController();
    pagar.current = ctrl;
    try {
      const d = await anropa(sokvag, 'GET', undefined, ctrl.signal);
      if (pagar.current === ctrl) {
        setData(d);
        setFel(null);
      }
    } catch (e) {
      if (pagar.current === ctrl) setFel(e.name === 'AbortError' ? new Error('Servern svarade inte i tid') : e);
    } finally {
      if (pagar.current === ctrl) pagar.current = null;
    }
  }, [sokvag]);

  useEffect(() => {
    ladda();
    return () => {
      const c = pagar.current;
      pagar.current = null;
      c?.abort();
    };
  }, [ladda]);

  const ms = typeof intervall === 'function' ? intervall(data) : intervall;
  useEffect(() => {
    if (!ms) return undefined;
    const igen = () => document.visibilityState === 'visible' && !pagar.current && ladda();
    const id = setInterval(igen, ms);
    document.addEventListener('visibilitychange', igen);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', igen);
    };
  }, [ms, ladda]);

  return { data, fel, ladda };
}
