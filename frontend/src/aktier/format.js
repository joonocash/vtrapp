// Formatering för Aktier-fliken. Rena funktioner.

const medMellanrum = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');

export function tal(x, dec = 2) {
  if (x == null || Number.isNaN(Number(x))) return '–';
  const [hel, del] = Math.abs(Number(x)).toFixed(dec).split('.');
  return `${x < 0 ? '−' : ''}${medMellanrum(hel)}${del ? `,${del}` : ''}`;
}

export const kurs = (x, valuta = 'USD') => (x == null ? '–' : valuta === 'USD' ? `$${tal(x)}` : `${tal(x)} ${valuta}`);

export function procent(x, dec = 1) {
  if (x == null) return '–';
  const avrundat = Number(x.toFixed(dec));
  return `${avrundat > 0 ? '+' : ''}${tal(avrundat, dec)} %`;
}

export const farg = (x) => (x == null || Number(x.toFixed(1)) === 0 ? '#d5dbe7' : x > 0 ? '#4ade80' : '#f87171');

export const dag = (ms) =>
  new Date(ms).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });

export const klocka = (ms) => new Date(ms).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
