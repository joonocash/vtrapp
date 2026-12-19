// Pratar med Groq. Ett anrop i taget per modell, och väntar snällt när gratiskvoten
// per minut är slut. Kräver GROQ_API_KEY i backend/.env.

export const aiPa = () => Boolean(process.env.GROQ_API_KEY);

// Gratiskvoten räknas per modell. Därför går de tre första agenterna på den lilla och
// Skeptikern och Chefen på den stora.
export const MODELL = {
  liten: () => process.env.GROQ_MODEL_LITEN || 'openai/gpt-oss-20b',
  stor: () => process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
};

const adress = () => process.env.GROQ_URL || 'https://api.groq.com/openai/v1/chat/completions';
const sov = (ms) => new Promise((k) => setTimeout(k, ms));
const FORSOK = 4;
const MAX_VANTAN_S = 70; // längre än så = dagskvoten, då är det ingen idé att vänta

const sist = new Map(); // modell -> löfte för anropet före

async function skicka({ modell, system, underlag, max, tank }) {
  let tokens = max;
  for (let i = 1; ; i += 1) {
    const r = await fetch(adress(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modell,
        temperature: 0.2,
        max_completion_tokens: tokens,
        ...(modell.includes('gpt-oss') && { reasoning_effort: tank }),
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: system }, { role: 'user', content: underlag }],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (r.ok) {
      try {
        return JSON.parse((await r.json()).choices[0].message.content);
      } catch {
        if (i >= 2) throw new Error('AI:n svarade med trasig text');
        continue;
      }
    }
    if (r.status === 401) throw new Error('Groq godtar inte nyckeln i GROQ_API_KEY');
    if (r.status === 429) {
      const s = Number(r.headers.get('retry-after')) || 15;
      if (s > MAX_VANTAN_S) throw new Error('Groqs gratiskvot är slut för stunden, prova igen senare');
      if (i >= FORSOK) throw new Error('Groq har för mycket att göra just nu');
      await sov(s * 1000 + 300);
      continue;
    }
    // 400 kan betyda att svaret inte fick plats: prova en gång till med mer utrymme
    if (r.status === 400 && i === 1) { tokens = Math.round(tokens * 1.5); continue; }
    if (r.status >= 500 && i < 3) { await sov(1500 * i); continue; }
    throw new Error(`Groq svarade med fel ${r.status}`);
  }
}

export function fraga(allt) {
  const fore = sist.get(allt.modell) || Promise.resolve();
  const lofte = fore.catch(() => {}).then(() => skicka(allt));
  sist.set(allt.modell, lofte);
  return lofte;
}
