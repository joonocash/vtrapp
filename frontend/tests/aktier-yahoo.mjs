// Låtsas-Yahoo för testerna: samma svarsformat som Yahoos chart-, sök- och
// screener-adresser men med påhittade kurser. Går också att köra fristående för att
// titta på Aktier-fliken utan internet:
//   node frontend/tests/aktier-yahoo.mjs 4599
//   AKTIER_YAHOO_URL=http://127.0.0.1:4599 AKTIER_DATA_DIR=/tmp/aktier npm run dev:backend
// Vill du se AI-panelen också: lägg till GROQ_API_KEY=x GROQ_URL=http://127.0.0.1:4599/groq
// och för Gemini och SEC: GEMINI_API_KEY=x GEMINI_URL=http://127.0.0.1:4599/gemini
// SEC_KONTAKT=jag@example.com SEC_URL=http://127.0.0.1:4599
// Veckans aktier: AKTIER_NASDAQ_URL=http://127.0.0.1:4599
import http from 'node:http'
import { fileURLToPath } from 'node:url'

const DAG = 86400

// [symbol, namn, startkurs, tillväxt per dag, svängning, dagens rörelse, volym idag ggr normalt]
export const BOLAG = {
  SPY: ['SPDR S&P 500', 580, 0.0005, 0.006, 0.004, 1],
  'SEK=X': ['USD/SEK', 9.4, 0, 0.002, 0.001, 1],
  UPPAT: ['Stadig Uppåt Inc', 40, 0.0035, 0.012, 0.021, 2.2],
  LUGN: ['Lugn Tillväxt Corp', 120, 0.002, 0.008, 0.006, 1.1],
  RAKET: ['Raket Biotech', 12, 0.001, 0.03, 0.42, 9],
  NERAT: ['Nedåt Holdings', 90, -0.003, 0.015, -0.083, 1.8],
  SMA: ['Småaktie Ltd', 1.2, 0.002, 0.03, 0.03, 1],
  QSX: ['Batteri Test', 9, 0.0015, 0.035, -0.012, 0.8],
  SOLX: ['Solcell på upphällningen', 4, -0.007, 0.03, -0.048, 1.1],
  // Veckans aktier: oro på börsen och två sektorfonder, en stark och en svag
  '^VIX': ['VIX', 15, 0, 0.02, 0.01, 1],
  XLK: ['Technology Select Sector SPDR', 200, 0.004, 0.004, 0.003, 1],
  XLE: ['Energy Select Sector SPDR', 90, -0.002, 0.004, -0.004, 1],
  // Lotteriet: ett litet bolag som hoppar på rapporterna, och ett som är hårt blankat
  HOPPA: ['Hoppa Therapeutics', 30, 0.001, 0.008, 0.004, 1],
  KORT: ['Kort Position Inc', 25, 0.0015, 0.01, 0.006, 1],
  DODA: ['Döende Bolag Inc', 20, 0.0005, 0.01, 0.005, 1], // ännu mer blankad, men varnar för konkurs hos SEC
}

// HOPPA: så här mycket hoppade kursen dagen efter de fyra senaste rapporterna (dagar från slutet)
const HOPPA_HOPP = { 21: 1.12, 84: 0.88, 147: 1.1, 210: 0.87 }

const slump = (fro) => () => {
  fro = (fro * 16807) % 2147483647
  return fro / 2147483647
}

// Handelsdagar (mån–fre) bakåt från `nu`, öppning 14:30 UTC
export function handelsdagar(nu, antal) {
  const ut = []
  let t = Math.floor(nu / DAG) * DAG + 14.5 * 3600
  if (t > nu) t -= DAG
  while (ut.length < antal) {
    const v = new Date(t * 1000).getUTCDay()
    if (v !== 0 && v !== 6) ut.unshift(t)
    t -= DAG
  }
  return ut
}

export function chart(symbol, nu = Date.now() / 1000) {
  const b = BOLAG[symbol]
  if (!b) return null
  const [namn, start, drift, svang, idag, volym] = b
  const r = slump([...symbol].reduce((s, c) => s * 31 + c.charCodeAt(0), 7) % 2147483646 + 1)
  const tider = handelsdagar(nu, 251)
  const close = []
  let k = start
  tider.forEach((_, i) => {
    k *= i === tider.length - 1 ? 1 + idag : 1 + drift + (r() - 0.5) * 2 * svang
    if (symbol === 'HOPPA' && HOPPA_HOPP[tider.length - 1 - i]) k *= HOPPA_HOPP[tider.length - 1 - i]
    close.push(Math.round(k * 100) / 100)
  })
  const sista = tider[tider.length - 1]
  const kurs = close[close.length - 1]
  const stangd = nu >= sista + 6.5 * 3600
  return {
    chart: {
      result: [{
        meta: {
          symbol, currency: symbol === 'SEK=X' ? 'SEK' : 'USD', shortName: namn, instrumentType: ['SPY', 'XLK', 'XLE'].includes(symbol) ? 'ETF' : symbol === '^VIX' ? 'INDEX' : 'EQUITY',
          exchangeTimezoneName: 'America/New_York', regularMarketPrice: kurs, regularMarketTime: Math.round(stangd ? sista + 6.5 * 3600 : nu),
          regularMarketDayHigh: kurs * 1.02, regularMarketDayLow: kurs * 0.97, regularMarketVolume: Math.round(8e6 * volym),
          currentTradingPeriod: { regular: { start: sista, end: sista + 6.5 * 3600 } },
        },
        timestamp: tider,
        indicators: { quote: [{
          // Öppnar en halv procent över gårdagens stängning
          close, open: close.map((c, i) => Math.round((i ? close[i - 1] : c) * 100.5) / 100), high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99),
          // SOLX: volymen har fördubblats de senaste två veckorna
          volume: close.map((_, i) => (i === close.length - 1 ? Math.round(8e6 * volym) : Math.round(8e6 * (0.8 + r() * 0.4) * (symbol === 'SOLX' && i > close.length - 11 ? 2 : ['KORT', 'DODA'].includes(symbol) && i > close.length - 7 ? 2.5 : 1)))),
        }] },
      }],
      error: null,
    },
  }
}

const rad = (s) => {
  const m = chart(s).chart.result[0]
  const c = m.indicators.quote[0].close
  return {
    symbol: s, shortName: BOLAG[s][0], quoteType: 'EQUITY', regularMarketPrice: m.meta.regularMarketPrice,
    regularMarketChangePercent: (c.at(-1) / c.at(-2) - 1) * 100, regularMarketVolume: m.meta.regularMarketVolume,
    averageDailyVolume3Month: 8e6, marketCap: s === 'SMA' ? 5e7 : 4e9,
  }
}
const v = (raw) => ({ raw, fmt: String(raw) })
export function bolag(symbol) {
  if (!BOLAG[symbol] || symbol === 'QSX') return null // QSX: inga siffror hos Yahoo
  const bra = symbol !== 'NERAT'
  const kurs = chart(symbol).chart.result[0].meta.regularMarketPrice
  if (symbol === 'SOLX') {
    // Ett litet bolag som nästan inte säljer något. Yahoo skickar marginalen 0 då.
    return {
      assetProfile: { sector: 'Technology', industry: 'Solar', longBusinessSummary: 'Gör tunna solceller.' },
      financialData: { currentPrice: v(kurs), financialCurrency: 'USD', totalRevenue: v(337e3), revenueGrowth: v(5.143), profitMargins: v(0), operatingCashflow: v(-7.1e6), freeCashflow: v(-3.4e6), totalCash: v(12.991e6), totalDebt: v(965073) },
      defaultKeyStatistics: { netIncomeToCommon: v(-7.9e6), shortPercentOfFloat: v(0.3) },
      summaryDetail: { marketCap: v(7e6), priceToSalesTrailing12Months: v(20.8) },
      calendarEvents: { earnings: { earningsDate: [] } },
    }
  }
  // LUGN: en sektor utan fond i låtsas-Yahoo. NERAT: energi, som går svagt.
  const sector = symbol === 'LUGN' ? 'Healthcare' : symbol === 'NERAT' ? 'Energy' : 'Technology'
  return {
    // UPPAT har redan stigit 6,2 % i förhandeln, KORT 9,1 %
    ...({ UPPAT: 1, KORT: 1 }[symbol] && { price: { preMarketPrice: v(kurs * (symbol === 'KORT' ? 1.091 : 1.062)), regularMarketPrice: v(kurs), preMarketTime: v(Math.round(Date.now() / 1000) - 600) } }),
    assetProfile: { sector, industry: 'Software', longBusinessSummary: `${BOLAG[symbol][0]} säljer program till företag.` },
    financialData: { currentPrice: v(kurs), revenueGrowth: v(bra ? 0.184 : -0.12), earningsGrowth: v(0.25), profitMargins: v(bra ? 0.117 : -0.35), freeCashflow: v(2.4e8), totalCash: v(5.1e8), totalDebt: v(3.6e8), targetMeanPrice: v(kurs * 1.15), numberOfAnalystOpinions: v(19) },
    defaultKeyStatistics: { forwardPE: v(27.3), shortPercentOfFloat: v({ KORT: 0.28, DODA: 0.35 }[symbol] ?? 0.041) },
    summaryDetail: { marketCap: v({ SMA: 5e7, HOPPA: 9e8, KORT: 1.2e9, DODA: 1.5e9 }[symbol] ?? 4e9), priceToSalesTrailing12Months: v(6.8) },
    calendarEvents: { earnings: { earningsDate: [v(Math.round(Date.now() / 1000) + (['LUGN', 'HOPPA'].includes(symbol) ? 4 : 47) * DAG)] } },
  }
}

// Låtsas-AI: svarar som respektive roll. server.groq styr vad som går fel.
export function groqSvar(kropp, lage = {}) {
  const roll = ['Nyhetsagenten', 'Bolagsagenten', 'Kursagenten', 'Skeptikern', 'Chefen', 'Veckochefen', 'Efteranalysen'].find((r) => kropp.messages[0].content.includes(`Du är ${r}`))
  const svar = {
    Nyhetsagenten: { betyg: 1, text: 'Bolaget har höjt sin prognos för helåret, och det är en bra signal.', varning: false },
    Bolagsagenten: { betyg: 1, text: 'Försäljningen växer 18,4 % och bolaget går med vinst. Priset är lite högt, men skulderna är små.' },
    Kursagenten: { betyg: 1, text: 'Trenden är hel och volymen är högre än vanligt. Den ligger nära årshögsta, så en paus vore inte konstig.' },
    Skeptikern: { allvar: 2, text: 'Priset är redan 6,8 gånger försäljningen. Växer bolaget långsammare än väntat finns det inte mycket som håller emot.' },
    Chefen: {
      veckor: { omdome: 'rimligt', text: 'Trenden är stark och nyheterna är bra, så några veckor ser rimligt ut. Räkna med att den svänger.' },
      lang: { omdome: 'tveksamt', text: 'Bolaget växer och tjänar pengar, men priset är redan högt. Vänta hellre på ett lägre pris.' },
      andrar: 'Om nästa rapport visar att försäljningen växer långsammare.',
    },
    // FINNSEJ och dubbletten ska sållas bort av koden
    Veckochefen: {
      val: [
        { symbol: 'UPPAT', varfor: 'Trenden är stark och volymen ökar.', risk: 'Den ligger nära årshögsta.' },
        { symbol: 'FINNSEJ', varfor: 'Påhittad.', risk: '' },
        { symbol: 'uppat', varfor: 'Dubblett.', risk: '' },
      ],
      valdes_inte: [{ symbol: 'LUGN', varfor: 'Rapporten är en för stor risk.' }],
      text: 'En vecka med få tydliga lägen.',
    },
    Efteranalysen: { text: 'AI:n slog index den här veckan, mest tack vare en aktie.', bedomning: [], nya: ['Aktier med stark trend höll bättre än de som fallit.'] },
  }[roll]
  return { roll, svar: { ...svar, ...lage[roll] } }
}

// Yahoos kvartalssiffror: samma kvartal förra året, ett däremellan och det senaste
export function kvartal(drift, netto) {
  const serie = (namn, varden) => ({ meta: { symbol: ['X'], type: [namn] }, timestamp: [1, 2, 3], [namn]: varden.map((raw, i) => (raw == null ? null : { asOfDate: ['2025-10-31', '2026-07-31', '2026-10-31'][i], periodType: '3M', currencyCode: 'USD', reportedValue: { raw, fmt: String(raw) } })) })
  return { timeseries: { result: [serie('quarterlyNetIncome', netto), serie('quarterlyOperatingIncome', drift)], error: null } }
}

// Låtsas-SEC: bara SOLX har en rapport, och den har varningen gömd bland standardtexten
const SEC = {
  '/files/company_tickers.json': { 0: { cik_str: 77, ticker: 'SOLX', title: 'SOLX' }, 1: { cik_str: 78, ticker: 'NERAT', title: 'NERAT' }, 2: { cik_str: 77, ticker: 'DODA', title: 'DODA' } },
  '/submissions/CIK0000000077.json': { cik: '0000000077', filings: { recent: { form: ['4', '8-K', '10-Q', '10-Q'], filingDate: ['2026-12-18', '2026-12-18', '2026-11-06', '2026-08-06'], accessionNumber: ['0-1', '0-2', '0001193125-26-451929', '0-4'], primaryDocument: ['a.xml', 'b.htm', 'solx-10q.htm', 'd.htm'] } } },
  '/submissions/CIK0000000078.json': { cik: '0000000078', filings: { recent: { form: ['10-K'], filingDate: ['2026-03-01'], accessionNumber: ['0000000078-26-000001'], primaryDocument: ['nerat-10k.htm'] } } },
}
const RAPPORT = {
  '/Archives/edgar/data/77/000119312526451929/solx-10q.htm': '<html><ix:header>Substantial doubt about going concern, dolt.</ix:header><li>&#8226;The substantial doubt about our ability to continue as a going concern due to our history of losses;</li><p>We evaluate whether conditions raise substantial doubt about our ability to continue as a going&nbsp;concern.</p><p>The Company has <b>recurring</b> losses. This raises substantial doubt as to the Company&#8217;s ability to continue as a <span>going concern</span>. More text.</p></html>',
  '/Archives/edgar/data/78/000000007826000001/nerat-10k.htm': '<p>If we cannot borrow, this could raise substantial doubt about our ability to continue as a going concern.</p>',
}

const LISTOR = { day_gainers: ['RAKET', 'SMA', 'UPPAT'], day_losers: ['NERAT', 'QSX'], most_shorted_stocks: ['SOLX', 'KORT', 'DODA'] }

// HOPPA:s rapporter kom efter stängning dagen före hoppen, i Nasdaqs format "MM/DD/YYYY"
export function hoppaRapporter(nu = Date.now() / 1000) {
  const tider = chart('HOPPA', nu).chart.result[0].timestamp
  return Object.keys(HOPPA_HOPP).map((bak) => {
    const d = new Date(tider[tider.length - 2 - Number(bak)] * 1000).toISOString().slice(0, 10)
    return `${d.slice(5, 7)}/${d.slice(8, 10)}/${d.slice(0, 4)}`
  })
}

export function startaYahoo(port = 0) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    const svara = (kod, j) => res.writeHead(kod, { 'content-type': 'application/json' }).end(JSON.stringify(j))
    if (server.nere) return svara(500, {})
    if (u.pathname.startsWith('/v8/finance/chart/')) {
      // trotsig = så många kurser till svarar Yahoo 429 på, "för många frågor"
      if (server.trotsig > 0) {
        server.trotsig -= 1
        return svara(429, { finance: { error: { code: 'Too Many Requests' } } })
      }
      const c = chart(decodeURIComponent(u.pathname.split('/').pop()))
      return c ? svara(200, c) : svara(404, { chart: { result: null, error: { code: 'Not Found', description: 'No data found' } } })
    }
    if (u.pathname.startsWith('/ws/fundamentals-timeseries/')) {
      const s = decodeURIComponent(u.pathname.split('/').pop())
      if (!BOLAG[s] || s === 'QSX') return svara(404, {})
      return svara(200, kvartal(...(s === 'LUGN' ? [[309e6, null, 96e6], [334e6, 400e6, 482e6]] : [[2e8, 2.1e8, 2.6e8], [1.5e8, 1.6e8, 2e8]])))
    }
    if (u.pathname.startsWith('/v10/finance/quoteSummary/')) {
      const b = bolag(decodeURIComponent(u.pathname.split('/').pop()))
      return b ? svara(200, { quoteSummary: { result: [b] } }) : svara(404, {})
    }
    if (SEC[u.pathname] || RAPPORT[u.pathname]) {
      server.sec = [...(server.sec || []), [u.pathname, req.headers['user-agent']]]
      if (server.secNere) return svara(403, {})
      return SEC[u.pathname] ? svara(200, SEC[u.pathname]) : res.writeHead(200, { 'content-type': 'text/html' }).end(RAPPORT[u.pathname])
    }
    if (u.pathname === '/gemini') {
      let t = ''
      req.on('data', (d) => { t += d })
      req.on('end', () => {
        const kropp = JSON.parse(t)
        const lage = server.gemini || {}
        const { roll, svar } = groqSvar(kropp, lage.svar)
        server.anrop?.push({ roll, modell: kropp.model, tjanst: 'Gemini', tank: kropp.reasoning_effort, underlag: kropp.messages[1].content })
        if (lage.hanger?.includes(kropp.model)) return undefined // svarar aldrig
        if (lage.overlast > 0 && kropp.model === 'gemini-4-hydrogen') {
          lage.overlast -= 1
          return svara(503, [{ error: { code: 503, status: 'UNAVAILABLE' } }])
        }
        const fel = lage.fel?.[kropp.model] // [status, text]
        if (fel && !(fel[2] && !kropp.response_format)) return res.writeHead(fel[0], { 'content-type': 'application/json' }).end(fel[1])
        return setTimeout(() => svara(200, { choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(svar)}\n\`\`\`` } }] }), server.troghet || 0)
      })
      return undefined
    }
    if (u.pathname === '/groq') {
      let t = ''
      req.on('data', (d) => { t += d })
      req.on('end', () => {
        const kropp = JSON.parse(t)
        const lage = server.groq || {}
        const { roll, svar } = groqSvar(kropp, lage.svar)
        server.anrop?.push({ roll, modell: kropp.model, underlag: kropp.messages[1].content, system: kropp.messages[0].content })
        if (lage.kvot > 0) {
          lage.kvot -= 1
          return res.writeHead(429, { 'retry-after': String(lage.vanta ?? 1) }).end('{}')
        }
        if (lage.nere?.includes(roll)) return svara(403, {})
        return setTimeout(() => svara(200, { choices: [{ message: { content: lage.trasig?.includes(roll) ? '{"text": "avhugg' : JSON.stringify(svar) } }] }), server.troghet || 0)
      })
      return undefined
    }
    // Låtsas-Nasdaq: LUGN och ett bolag som Yahoo inte känner till har rapport varje dag
    if (u.pathname === '/api/calendar/earnings') {
      server.nasdaq = [...(server.nasdaq || []), [u.searchParams.get('date'), req.headers['user-agent']]]
      if (server.nasdaqNere) return svara(403, {})
      // LUGN och HOPPA bara nära dagen Yahoo säger (om fyra dagar). UPPAT varje dag, fast Yahoo
      // säger om 47 dagar: det datumet ska inte räknas.
      const nara = Math.abs(Date.parse(`${u.searchParams.get('date')}T12:00:00Z`) - (Date.now() + 4 * 86400000)) <= 2.5 * 86400000
      return svara(200, { data: { rows: [
        ...(nara ? [{ symbol: 'LUGN', name: 'Lugn Tillväxt Corp', marketCap: '$4,000,000,000', time: 'time-after-hours' }] : []),
        { symbol: 'UPPAT', name: 'Stadig Uppåt Inc', marketCap: '$4,000,000,000', time: 'time-not-supplied' },
        { symbol: 'OKAND', name: 'Okänd', marketCap: '$9,100,000,000', time: 'time-pre-market' },
        { symbol: 'LITEN', name: 'Liten', marketCap: '$90,000,000', time: 'time-not-supplied' },
        { symbol: 'BRK/B', name: 'Berkshire', marketCap: 'N/A', time: 'time-not-supplied' },
        ...(nara ? [{ symbol: 'HOPPA', name: 'Hoppa Therapeutics', marketCap: '$900,000,000', time: 'time-after-hours' }] : []),
      ] }, status: { rCode: 200 } })
    }
    // Låtsas-Nasdaq: tidigare rapporter finns bara för HOPPA
    const historik = /^\/api\/company\/([^/]+)\/earnings-surprise$/.exec(u.pathname)
    if (historik) {
      if (server.nasdaqNere || historik[1] !== 'HOPPA') return svara(404, { data: null })
      return svara(200, { data: { symbol: 'HOPPA', earningsSurpriseTable: { rows: hoppaRapporter().map((dateReported) => ({ fiscalQtrEnd: 'Sep 2026', dateReported, eps: 0.1, consensusForecast: '0.1', percentageSurprise: '1' })) } } })
    }
    if (u.pathname === '/v1/finance/search') {
      const s = u.searchParams.get('q')
      return svara(200, { news: [
        { title: `${s} raises full-year guidance`, publisher: 'Testnytt', link: 'https://example.com/1', providerPublishTime: 1, relatedTickers: [s] },
        { title: 'Osäker länk', publisher: 'X', link: 'javascript:alert(1)', relatedTickers: [s] },
        { title: 'Om ett annat bolag', publisher: 'X', link: 'https://example.com/2', relatedTickers: ['ANNAT'] },
      ] })
    }
    if (u.pathname === '/v1/finance/screener/predefined/saved') {
      const l = LISTOR[u.searchParams.get('scrIds')] || ['UPPAT', 'LUGN', 'RAKET', 'NERAT']
      return svara(200, { finance: { result: [{ quotes: l.map(rad) }] } })
    }
    return svara(404, {})
  })
  return new Promise((klar) => server.listen(port, '127.0.0.1', () => klar(server)))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const s = await startaYahoo(Number(process.argv[2]) || 4599)
  s.troghet = 900 // så att man hinner se agenterna bli klara en i taget
  console.log(`låtsas-Yahoo på http://127.0.0.1:${s.address().port}`)
}
