import express from 'express';
import { randomUUID } from 'crypto';
import {
  arSokt, byggDiscord, byttStatus, flyttaManad, idag, kollaDatum, lasFalt, lasTips, MAL, MANAD, nyckel, RAPPORT_SISTA_DAG, webblank,
} from '../jobb/regler.js';
import { lager, spara } from '../jobb/lager.js';

// Jobb-fliken: tavlan med jobbtips och ansökningar, och listan till aktivitetsrapporten.
//
//   GET    /                 alla jobb (utan annonstext och brev), målet och rapportläget
//   POST   /                 lägg till ett jobb du sökt någon annanstans
//   GET    /:id              allt om ett jobb
//   PATCH  /:id              { status?, soktDatum?, svar?, … }  flytta eller ändra
//   DELETE /:id              bara jobb du lagt till själv
//   PUT    /rapport/:manad   { skickad }  bocka av en månads rapport
//
// n8n:
//   GET    /kanda            vilka annonser som redan finns
//   POST   /tips             ett jobb från Platsbanken, eller en rad ur gamla tabellen
//   PUT    /:id/brev         { brev, annonstext? }
//   GET    /discord?sajt=…   färdiga Discord-rutor för dagens datum

const router = express.Router();
const fel = (res, status, text) => res.status(status).json({ error: text });
const hitta = (id) => lager.jobb.find((j) => j.id === id);

// Fel i det man skrivit blir 400 med texten, allt annat går vidare som vanligt
const prova = (fn) => (req, res, next) => {
  try {
    return fn(req, res, next);
  } catch (err) {
    return err.constructor === Error ? fel(res, 400, err.message) : next(err);
  }
};

const kortform = ({ annonstext, brev, historik, ...j }) => ({ ...j, harBrev: Boolean(brev) });

router.get('/', (req, res) => {
  const dag = idag();
  const manad = dag.slice(0, 7);
  res.json({
    jobb: lager.jobb.map(kortform),
    mal: MAL,
    idag: dag,
    rapport: { manad: flyttaManad(manad, -1), oppen: Number(dag.slice(8)) <= RAPPORT_SISTA_DAG, sista: RAPPORT_SISTA_DAG },
    rapporter: lager.rapporter,
    n8n: lager.n8n,
  });
});

router.post('/', prova((req, res) => {
  const b = req.body || {};
  const falt = lasFalt({ arbetsgivare: '', yrkesroll: '', omfattning: 'Heltid', plats: 'Sverige', annons: 'Ja', ...b, titel: b.titel || b.yrkesroll });
  const jobb = {
    ...lasTips({ ...falt, jobbId: `egen-${randomUUID()}` }),
    lank: falt.lank || '', anteckning: falt.anteckning || '', poang: null,
    status: 'sokt', soktDatum: kollaDatum(b.soktDatum || idag()),
  };
  jobb.historik.push({ status: 'sokt', tid: Date.now() });
  lager.jobb.push(jobb);
  spara();
  res.status(201).json({ jobb });
}));

// ---------- n8n ----------

router.get('/kanda', (req, res) => {
  res.json({ idn: lager.jobb.map((j) => j.id), nycklar: lager.jobb.map(nyckel) });
});

router.post('/tips', prova((req, res) => {
  const nytt = lasTips(req.body);
  // n8n talar om var den finns, så att knappen Skriv brev hittar dit
  const n8n = webblank(req.body.n8nUrl).replace(/\/+$/, '');
  if (n8n) lager.n8n = n8n;
  const fanns = hitta(nytt.id);
  if (fanns) {
    // Rör aldrig det du själv gjort med jobbet, fyll bara i det som saknas
    if (!fanns.annonstext && nytt.annonstext) fanns.annonstext = nytt.annonstext;
  } else {
    if (arSokt(nytt)) nytt.historik.push({ status: nytt.status, tid: Date.now() });
    lager.jobb.push(nytt);
  }
  spara();
  res.status(fanns ? 200 : 201).json({ ny: !fanns, jobb: kortform(fanns || nytt) });
}));

router.get('/discord', (req, res) => {
  const sajt = webblank(req.query.sajt).replace(/\/+$/, '') || 'http://localhost:3000';
  res.json({ rutor: byggDiscord({ jobb: lager.jobb, rapporter: lager.rapporter, sajt }) });
});

router.put('/rapport/:manad', (req, res) => {
  const { manad } = req.params;
  if (!MANAD.test(manad)) return fel(res, 400, 'Okänd månad');
  if (req.body?.skickad) lager.rapporter[manad] = Date.now();
  else delete lager.rapporter[manad];
  spara();
  return res.json({ rapporter: lager.rapporter });
});

// ---------- ett jobb ----------

router.get('/:id', (req, res) => {
  const jobb = hitta(req.params.id);
  return jobb ? res.json({ jobb }) : fel(res, 404, 'Jobbet finns inte');
});

router.patch('/:id', prova((req, res) => {
  const jobb = hitta(req.params.id);
  if (!jobb) return fel(res, 404, 'Jobbet finns inte');
  const b = req.body || {};
  const fore = { status: jobb.status, soktDatum: jobb.soktDatum, svar: jobb.svar };
  const andring = lasFalt(b, jobb);
  if ('status' in b) Object.assign(andring, byttStatus(jobb, b));
  else if (b.soktDatum && arSokt(jobb)) andring.soktDatum = b.soktDatum;
  if (andring.status && andring.status !== jobb.status) jobb.historik = [...jobb.historik, { status: andring.status, tid: Date.now() }].slice(-50);
  Object.assign(jobb, andring);
  spara();
  return res.json({ jobb, fore });
}));

router.put('/:id/brev', (req, res) => {
  const jobb = hitta(req.params.id);
  if (!jobb) return fel(res, 404, 'Jobbet finns inte');
  const brev = String(req.body?.brev || '').trim().slice(0, 10_000);
  if (!brev) return fel(res, 400, 'Brevet är tomt');
  jobb.brev = brev;
  jobb.brevTid = Date.now();
  if (req.body.annonstext) jobb.annonstext = String(req.body.annonstext).slice(0, 15_000);
  spara();
  return res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  const i = lager.jobb.findIndex((j) => j.id === req.params.id);
  if (i < 0) return fel(res, 404, 'Jobbet finns inte');
  if (!lager.jobb[i].egen) return fel(res, 400, 'Tips från Platsbanken går inte att ta bort, bara att välja bort');
  lager.jobb.splice(i, 1);
  spara();
  return res.json({ ok: true });
});

export default router;
