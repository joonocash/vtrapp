// Låtsas-Yahoo för testerna: samma svarsformat som Yahoos chart-, sök- och
// screener-adresser men med påhittade kurser. Går också att köra fristående för att
// titta på Aktier-fliken utan internet:
//   node frontend/tests/aktier-yahoo.mjs 4599
//   AKTIER_YAHOO_URL=http://127.0.0.1:4599 AKTIER_DATA_DIR=/tmp/aktier npm run dev:backend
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
}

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
    close.push(Math.round(k * 100) / 100)
  })
  const sista = tider[tider.length - 1]
  const kurs = close[close.length - 1]
  const stangd = nu >= sista + 6.5 * 3600
  return {
    chart: {
      result: [{
        meta: {
          symbol, currency: symbol === 'SEK=X' ? 'SEK' : 'USD', shortName: namn, instrumentType: symbol === 'SPY' ? 'ETF' : 'EQUITY',
          exchangeTimezoneName: 'America/New_York', regularMarketPrice: kurs, regularMarketTime: Math.round(stangd ? sista + 6.5 * 3600 : nu),
          regularMarketDayHigh: kurs * 1.02, regularMarketDayLow: kurs * 0.97, regularMarketVolume: Math.round(8e6 * volym),
          currentTradingPeriod: { regular: { start: sista, end: sista + 6.5 * 3600 } },
        },
        timestamp: tider,
        indicators: { quote: [{
          close, high: close.map((c) => c * 1.01), low: close.map((c) => c * 0.99),
          volume: close.map((_, i) => (i === close.length - 1 ? Math.round(8e6 * volym) : Math.round(8e6 * (0.8 + r() * 0.4)))),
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
const LISTOR = { day_gainers: ['RAKET', 'SMA', 'UPPAT'], day_losers: ['NERAT', 'QSX'] }

export function startaYahoo(port = 0) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    const svara = (kod, j) => res.writeHead(kod, { 'content-type': 'application/json' }).end(JSON.stringify(j))
    if (server.nere) return svara(500, {})
    if (u.pathname.startsWith('/v8/finance/chart/')) {
      const c = chart(decodeURIComponent(u.pathname.split('/').pop()))
      return c ? svara(200, c) : svara(404, { chart: { result: null, error: { code: 'Not Found', description: 'No data found' } } })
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
  console.log(`låtsas-Yahoo på http://127.0.0.1:${s.address().port}`)
}
