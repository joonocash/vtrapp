// Valen i yrkesguiden (yrke, läge och skill). Sparas i webbläsaren och delas av Yrken och Vid AH.
import { useCallback, useState } from 'react';

const NYCKEL = 'wow-guide';
export const LAGEN = [
  { id: 'billigast', namn: 'Billigast' },
  { id: 'vinst', namn: 'Vinst' },
];

const skill = (v) => {
  const n = Math.round(Number(v));
  return v === '' || v == null || Number.isNaN(n) ? null : Math.min(300, Math.max(1, n));
};

// Städar det som sparats eller skrivits in. Till måste vara högre än från.
export function stadaVal(v = {}) {
  const fran = skill(v.fran);
  let till = skill(v.till);
  if (fran != null && till != null && till <= fran) till = null;
  return {
    yrke: typeof v.yrke === 'string' ? v.yrke : '',
    lage: v.lage === 'vinst' ? 'vinst' : 'billigast',
    fran: fran != null ? Math.min(fran, 299) : null,
    till,
  };
}

// Val -> vägen till WoW-assistentens API
export function guideVag(v) {
  const p = new URLSearchParams();
  if (v.yrke) p.set('prof', v.yrke);
  if (v.lage === 'vinst') p.set('mode', 'vinst');
  if (v.fran != null) p.set('from', v.fran);
  if (v.till != null) p.set('to', v.till);
  const fraga = p.toString();
  return `craft${fraga ? `?${fraga}` : ''}`;
}

// Samma rutt på ForeverWowCraft, så att siffrorna går att jämföra.
export function jamforLank(compare, plan) {
  if (!compare || !plan) return null;
  const p = new URLSearchParams({
    realm: compare.realm,
    faction: compare.faction,
    profession: plan.profession.toLowerCase().replace(/\s+/g, '-'),
    skill: `${plan.skill}-${plan.target}`,
  });
  return `https://foreverwowcraft.com/?${p}`;
}

function las() {
  try {
    const sparat = JSON.parse(localStorage.getItem(NYCKEL) || 'null');
    // Före yrkesguiden sparades bara yrket, i en egen nyckel.
    return stadaVal(sparat || { yrke: localStorage.getItem('wow-yrke') || '' });
  } catch {
    return stadaVal();
  }
}

export function useGuide() {
  const [val, setVal] = useState(las);
  const andra = useCallback((nytt) => {
    setVal((gammalt) => {
      const v = stadaVal({ ...gammalt, ...nytt });
      try {
        localStorage.setItem(NYCKEL, JSON.stringify(v));
      } catch {
        // privat läge: valet gäller tills sidan laddas om
      }
      return v;
    });
  }, []);
  return [val, andra];
}
