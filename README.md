# vtrapp

En självhostad sajt med avgångar i realtid för hållplatser i Göteborg (data från Trafiklab), en jobbflik, en samling rötspel och partyspel, kartverktyget Cassie, en WoW-flik och en aktieflik.

![Västtrafik](https://img.shields.io/badge/V%C3%A4sttrafik-API-0071BC)
![React](https://img.shields.io/badge/React-18.2.0-61DAFB?logo=react)
![Node.js](https://img.shields.io/badge/Node.js-Express-339933?logo=node.js)

## Appar

| Adress | App | Kod |
| --- | --- | --- |
| `#/avgangar` | Avgångar i realtid, hållplatssök, linjefilter | `frontend/src/components/DeparturesPage.jsx` |
| `#/jobb` | Jobb – tavla med jobbtips och ansökningar, brev och listan till aktivitetsrapporten (`#/jobb/rapport`, `#/jobb/<annons-id>`) | `frontend/src/jobb/`, `backend/src/routes/jobb.js`, `backend/src/jobb/` |
| `#/rotspel` | Rötspel – småspel med topplistor (`#/rotspel/<spel-id>`), och partyspelen Agenter (`frontend/src/components/agents/`) och Imposter (`frontend/src/components/ImpostorGame.jsx`) | `frontend/src/rotspel/` |
| `#/cassie` | Cassie – 3D-lastbil längs en riktig rutt, b-roll | `frontend/src/cassie/` |
| `#/wow` | WoW – gubben, guldet, AH-fynd, prisgrafer, affärer, farmtips, uppgraderingar, yrkesguide 1–300, crates och hotfixar från WoW-assistenten (`#/wow/marknad`, `#/wow/affarer`, `#/wow/farm`, `#/wow/gubben`, `#/wow/yrken`, `#/wow/crates`, `#/wow/ah`) | `frontend/src/wow/`, `backend/src/routes/wow.js` |
| `#/aktier` | Aktier – det du äger och följer, starka USA-aktier och facit (`#/aktier/usa`, `#/aktier/facit`) | `frontend/src/aktier/`, `backend/src/routes/aktier.js`, `backend/src/aktier/` |

Vilken app som visas ligger i adressens hash, så omladdning, bakåtknapp och
delade länkar landar rätt. Menyn (toppbar på dator, bottenmeny på mobil)
byggs från listan i `frontend/src/shell/appar.js` – ny app = ny rad där.
Nytt rötspel: se [LAGG-TILL-SPEL.md](LAGG-TILL-SPEL.md).

**Jobb-fliken** får sina tips från n8n, som söker på Platsbanken varje morgon och skickar hit dem
(`POST /api/jobb/tips`). Allt sparas i `backend/data/jobb.json`, som inte ligger i git.

- Ett jobb flyttas mellan Tips, Sökt, Intervju och Svar med knapparna eller genom att dra kortet.
- *Skriv brev* ber n8n skriva ett utkast. Webbläsaren anropar n8n direkt, så det går bara när man
  når n8n. Brevet kommer tillbaka via `PUT /api/jobb/<id>/brev`. Adressen till n8n följer med tipsen.
- *Rapporten* visar månadens sökta jobb med kopiera-knappar, i samma ordning som fälten på
  Arbetsförmedlingens sida. Bara jobb man själv markerat som sökta kommer med.
- n8n hämtar Discord-texten från `GET /api/jobb/discord?sajt=<sajtens adress>`.

**WoW-fliken** hämtar allt från WoW-assistenten (repot `wow-assistent`) som kör på samma
server. Backend skickar `/api/wow/*` vidare till `http://127.0.0.1:8080/api/wow/*` och läser
token och port från `~/wow-assistent/.env`, så inget behöver ställas in. Token når aldrig
webbläsaren. Ligger assistenten någon annanstans: sätt `WOW_ENV_FILE`, eller `WOW_API_URL` och
`WOW_API_TOKEN`, i `backend/.env`.

**Aktier-fliken** läser kurser från Yahoo Finance (inofficiellt API, samma som i n8n) och sparar
det du säger att du köpt i `backend/data/aktier.json`, som inte ligger i git. Den pratar aldrig
med Avanza: knapparna är vanliga länkar och köpen gör du själv. Avanza har ett eget nummer per aktie,
så första gången öppnas deras sök och du klistrar in aktiens länk. Den sparas och används sen överallt.

- *Jag köpte* sparar kursen just då, *Jag sålde* flyttar aktien till Facit. Båda går att ångra.
- *USA just nu* poängsätter runt hundra aktier på trend, styrka, närhet till årshögsta och volym.
  Reglerna ligger i `backend/src/aktier/analys.js` (`bedom`).
- Efter stängning sparas dagens fem bästa förslag. *Facit* visar hur de gått efter 5 och 20
  handelsdagar jämfört med S&P 500.
- n8n hämtar kvällens Discord-text från `GET /api/aktier/discord`.
- *Koll innan köp* (`#/aktier/koll/ASTS`) är en AI-panel som granskar en aktie. Nyhetsagenten,
  Bolagsagenten och Kursagenten ser varsitt underlag, Skeptikern letar skäl att låta bli och Chefen
  svarar för några veckor och för ett år eller mer. Sist kommer Vakten, vanlig kod som kan sänka
  svaret men aldrig höja det. Allt finns i `backend/src/aktier/panel.js`.
- Vakten säger alltid nej om aktien kostar under 1 dollar, om kassan räcker mindre än ett år eller
  om bolaget själv skriver att det är osäkert om det kan leva vidare. Det sista letas upp i
  bolagets senaste rapport hos SEC, USA:s finansinspektion (`backend/src/aktier/sec.js`). SEC
  kräver en mejladress till den som frågar: lägg den i `SEC_KONTAKT` i `backend/.env`.
- Panelen kräver `GROQ_API_KEY` i `backend/.env` (gratis hos Groq). Finns också `GEMINI_API_KEY`
  går alla på Gemini, med Groq som sista reserv (`backend/src/aktier/ai.js`). Längst ner i
  svaret står vilken modell det blev.
- Prova panelen på flera aktier och få allt som text, utan att något sparas på sajten:
  `cd ~/vtrapp/backend && node src/aktier/prov.js ASTI PANW ASTS`
- Panelen granskar kvällens fem förslag av sig själv, och *Facit* visar om dess ja är värda något.

Titta på fliken utan internet med låtsaskurser: se kommentaren överst i
`frontend/tests/aktier-yahoo.mjs`.

## Design

- Mörkt tema med färgtokens i `frontend/tailwind.config.js` (`ink`, `accent`
  och en omdefinierad `gray`-skala) och gemensamma klasser i
  `frontend/src/index.css` (`.panel`, `.tabular` m.fl.).
- Typsnitt: Inter (text) och Outfit (rubriker), självhostade via
  `@fontsource-variable`. Ikoner från `lucide-react`.
- Allt utom Avgångar laddas först när man går till appen, så startsidan
  hålls lätt.

## Funktioner (Avgångar)

- 🚊 **Realtidsavgångar** - Minuter kvar, förseningar och inställda turer
- 🔍 **Hållplatssökning** - Vald hållplats och de senaste sparas i webbläsaren
- 🔄 **Auto-uppdatering** - Var 45:e sekund, eller direkt med uppdatera-knappen
- 📱 **Responsiv design** - Fungerar på mobil, surfplatta och dator
- 🔒 **Säker** - API-nyckel skyddad på backend, redo för GitHub

## Tech Stack

### Frontend
- React 18
- Vite (build tool)
- Tailwind CSS (styling)

### Backend
- Node.js
- Express
- Axios (HTTP client)

### API
- Trafiklab Realtime APIs

## Installation

### Förutsättningar
- Node.js 16+ installerat
- En API-nyckel från [Trafiklab](https://www.trafiklab.se/)

### Steg 1: Klona projektet
```bash
git clone <repository-url>
cd vtrapp
```

### Steg 2: Installera dependencies
```bash
npm install
```

Detta installerar dependencies för både frontend och backend.

### Steg 3: Konfigurera miljövariabler
Skapa en `.env` fil i `backend/` katalogen:

```bash
cp .env.example backend/.env
```

Redigera `backend/.env` och lägg till din API-nyckel:
```env
TRAFIKLAB_API_KEY=din_api_nyckel_här
PORT=3001
FRONTEND_URL=http://localhost:5173
```

### Steg 4: Starta applikationen

#### Alternativ 1: Starta båda (rekommenderas)
```bash
npm run dev
```

Detta startar både backend (port 3001) och frontend (port 5173) samtidigt.

#### Alternativ 2: Starta separat

**Backend:**
```bash
npm run dev:backend
```

**Frontend (i ny terminal):**
```bash
npm run dev:frontend
```

### Steg 5: Öppna i webbläsare
Öppna [http://localhost:5173](http://localhost:5173) i din webbläsare.

## Användning

1. **Default hållplats**: Sidan visar Ullevi Norra när den laddas
2. **Byt hållplats**: Använd sökfältet för att hitta och välja en annan hållplats
3. **Avgångar**: Se kommande avgångar med linje, destination, tid och plattform
4. **Auto-uppdatering**: Avgångar uppdateras automatiskt var 45:e sekund
5. **Realtidsdata**: Grön "i tid" indikator eller förseningsinfo visas

## Säkerhet

- ✅ API-nyckel lagras endast i backend `.env` fil
- ✅ `.env` är gitignored och committas aldrig
- ✅ Frontend har ingen direkt åtkomst till API-nyckeln
- ✅ CORS konfigurerad för att endast acceptera requests från frontend
- ✅ Redo att pushas till GitHub utan att läcka secrets

## API Nyckel från Trafiklab

1. Gå till [trafiklab.se](https://www.trafiklab.se/)
2. Skapa ett konto
3. Logga in på [developer.trafiklab.se](https://developer.trafiklab.se/)
4. Skapa ett nytt projekt
5. Lägg till "Trafiklab Realtime APIs" till ditt projekt
6. Kopiera API-nyckeln och lägg till i `backend/.env`

## Deployment till Ubuntu Server

Vill du köra appen på en egen server med Tailscale för fjärråtkomst?

👉 **[Se fullständig deployment-guide här](DEPLOYMENT.md)**

Guiden täcker:
- Installation på Ubuntu Server (perfekt för TrueNAS Scale VMs)
- Automatisk uppstart med PM2 och systemd
- Automatisk deploy när något mergas till `main` (GitHub Actions)
- Nginx för produktion
- Tailscale-setup för säker fjärråtkomst
- Dela appen med vänner över Tailscale

### Snabbstart deployment:
```bash
git clone https://github.com/joonocash/vtrapp.git
cd vtrapp
chmod +x deploy.sh
./deploy.sh
```

## Framtida förbättringar

- [ ] Favoritmarkerade hållplatser (senaste sökta sparas redan)
- [ ] Browser notifications för specifika linjer
- [ ] PWA support för offline-funktionalitet
- [ ] Historisk förseningsdata och statistik

## Licens

MIT

## Data

Data från [Trafiklab](https://www.trafiklab.se/) / Västtrafik