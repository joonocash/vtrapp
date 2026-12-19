// Pratar med AI-modellerna. Finns GEMINI_API_KEY i backend/.env går alla på Gemini, med
// Groq som sista reserv: Skeptikern och Chefen har det svåraste jobbet och får de bästa
// modellerna, de andra tre den lilla. Utan Gemini-nyckel går allt på Groq. Kräver GROQ_API_KEY.

export const aiPa = () => Boolean(process.env.GROQ_API_KEY);

const GROQ_URL = () => process.env.GROQ_URL || 'https://api.groq.com/openai/v1/chat/completions';
const GEMINI_URL = () => process.env.GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
// Gratiskvoten räknas per modell: runt 20 anrop om dagen för de två bästa och 500 för den
// lilla. När en är slut tar nästa vid.
const lista = (s) => s.split(',').map((m) => m.trim()).filter(Boolean);
const LITEN = () => lista(process.env.GEMINI_MODEL_LITEN || 'gemini-3.5-flash-lite');
const STOR = () => lista(process.env.GEMINI_MODEL || 'gemini-4-hydrogen,gemini-3.8-flash');

// Vilka modeller som ska provas, i tur och ordning. Groq räknar också kvoten per modell.
export function kedja(niva) {
  const groq = niva === 'liten' ? process.env.GROQ_MODEL_LITEN || 'openai/gpt-oss-20b' : process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
  const geminis = !process.env.GEMINI_API_KEY ? [] : niva === 'liten' ? LITEN() : [...STOR(), ...LITEN()];
  return [...geminis.map((modell) => ({ tjanst: 'Gemini', modell })), { tjanst: 'Groq', modell: groq }];
}

const sov = (ms) => new Promise((k) => setTimeout(k, ms));
const FORSOK = 4;
const MAX_VANTAN_S = 70; // längre än så = dagskvoten, då är det ingen idé att vänta
const MINUT = 60_000;

// Modellerna lägger ibland text runt JSON-objektet
const lasJson = (t) => JSON.parse(String(t).slice(String(t).indexOf('{'), String(t).lastIndexOf('}') + 1));

async function groq({ modell, system, underlag, max, tank }) {
  let tokens = max;
  for (let i = 1; ; i += 1) {
    const r = await fetch(GROQ_URL(), {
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
        return lasJson((await r.json()).choices[0].message.content);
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

// Är modellen överbelastad (503) går samma fråga ofta igenom några sekunder senare, så den
// får två försök till om tiden räcker. Annars väntar vi aldrig på Gemini, nästa tar vid.
const OVERLAST_MS = () => (process.env.GEMINI_PAUSER || '2000,6000').split(',').map(Number);

// De bästa modellerna är ofta överbelastade på gratisnivån. Tillsammans får de högst så här
// länge på sig per fråga, sen tar den lilla över och de får vila en halvtimme.
const TID_STORA = () => Number(process.env.GEMINI_TID_MS) || 30_000;
const TID_LITEN = () => Number(process.env.GEMINI_TID_LITEN_MS) || 25_000;

// vila = hur länge modellen (eller hela tjänsten, med alla) ska få vara i fred innan vi
// provar den igen.
const stopp = (text, vila, alla = false) => Object.assign(new Error(text), { vila, alla });

async function gemini({ modell, system, underlag, tid, vila }) {
  const pauser = OVERLAST_MS();
  const slut = Date.now() + tid;
  for (let i = 1; ; i += 1) {
    let r;
    let t;
    try {
      r = await fetch(GEMINI_URL(), {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.GEMINI_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modell,
          // Tillval. Säger Google nej till dem provar vi en gång utan.
          // På 'high' hinner de ofta inte svara i tid när det är mycket att göra.
          ...(i === 1 && { reasoning_effort: 'medium', response_format: { type: 'json_object' } }),
          messages: [{ role: 'system', content: system }, { role: 'user', content: underlag }],
        }),
        signal: AbortSignal.timeout(Math.max(1, Math.round(slut - Date.now()))),
      });
      t = await r.text();
    } catch (err) {
      // För långsam: låt den modellen vila och prova nästa. Går Google inte att nå alls är det
      // ingen idé att prova fler av deras modeller.
      if (err.name === 'TimeoutError') throw stopp(`${modell} hann inte svara`, vila);
      if (err.name === 'TypeError') throw stopp('Gemini går inte att nå', MINUT, true); // så heter nätfel i fetch
      throw stopp(`Gemini gick inte att fråga: ${err.message}`, 0); // fel hos oss, inte hos Google
    }
    if (r.ok) {
      try {
        return lasJson(JSON.parse(t).choices[0].message.content);
      } catch {
        if (i >= 2) throw stopp('Gemini svarade med trasig text', 0);
        continue;
      }
    }
    // Google skriver vilken kvot som är slut i själva texten, inte i svarets huvud
    if (r.status === 429) throw /PerDay/.test(t) ? stopp('Geminis gratiskvot för idag är slut', 60 * MINUT) : stopp('Gemini har nått sin gräns för minuten', MINUT);
    if (r.status === 401 || r.status === 403 || /API key/i.test(t)) throw stopp('Gemini godtar inte nyckeln i GEMINI_API_KEY', 10 * MINUT, true);
    if (r.status === 404) throw stopp(`Gemini har ingen modell som heter ${modell}`, 60 * MINUT);
    if (r.status === 400 && i === 1) continue;
    if (r.status === 503) {
      if (!pauser.length || Date.now() + pauser[0] >= slut) throw stopp(`${modell} var överbelastad`, vila);
      await sov(pauser.shift());
      i -= 1; // samma fråga igen, med tillvalen kvar
      continue;
    }
    throw stopp(`Gemini svarade med fel ${r.status}`, 0);
  }
}

const vilar = new Map(); // modell eller tjänst -> { till, text }
export const glomVila = () => vilar.clear(); // för testerna
const vilan = (k) => [vilar.get(k.tjanst), vilar.get(k.modell)].find((v) => v?.till > Date.now());

// Groqs kvot per minut är liten, så där går anropen ett i taget.
const sist = new Map(); // modell -> löfte för anropet före
function iTur(modell, fn) {
  const lofte = (sist.get(modell) || Promise.resolve()).catch(() => {}).then(fn);
  sist.set(modell, lofte);
  return lofte;
}

// Ger { svar, av }. av säger vilken modell som svarade, hur lång tid det tog, och varför om
// det blev reserven.
export async function fraga({ niva, ...allt }) {
  const alla = kedja(niva);
  let byte = null;
  const start = Date.now();
  const stora = niva === 'stor' ? STOR() : [];
  for (const k of alla) {
    const vila = k.tjanst === 'Gemini' && vilan(k);
    if (vila) { byte = vila.text; continue; }
    try {
      // De stora delar på tiden som är kvar
      const kvar = stora.length - stora.indexOf(k.modell);
      const tider = stora.includes(k.modell)
        ? { tid: (start + TID_STORA() - Date.now()) / kvar, vila: 30 * MINUT }
        : { tid: TID_LITEN(), vila: 2 * MINUT };
      const anrop = { ...allt, ...tider, modell: k.modell };
      const svar = await (k.tjanst === 'Gemini' ? gemini(anrop) : iTur(k.modell, () => groq(anrop)));
      return { svar, av: { ...k, ms: Date.now() - start, ...(byte && { byte }) } };
    } catch (err) {
      if (k.tjanst !== 'Gemini') throw err; // Groq ligger alltid sist
      console.warn(`[aktier] ${k.modell}: ${err.message}`);
      if (err.vila) vilar.set(err.alla ? k.tjanst : k.modell, { till: Date.now() + err.vila, text: err.message });
      byte = err.message;
    }
  }
  throw new Error('Det finns ingen AI-modell att fråga');
}
