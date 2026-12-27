import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Köp, sålda aktier, följda aktier, facit och panelens senaste svar. Sparas i backend/data/aktier.json,
// som ligger i .gitignore och alltså aldrig hamnar på GitHub.

const DIR = process.env.AKTIER_DATA_DIR
  || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const FIL = path.join(DIR, 'aktier.json');

// veckor och lardomar hör till Veckans aktier
const TOM = { innehav: [], salda: [], foljer: [], avanza: {}, logg: [], panel: {}, veckor: [], lardomar: [] };

function las() {
  if (!fs.existsSync(FIL)) return structuredClone(TOM);
  try {
    return { ...structuredClone(TOM), ...JSON.parse(fs.readFileSync(FIL, 'utf8')) };
  } catch (err) {
    // Skriv aldrig över en trasig fil: lägg undan den så att köpen går att rädda.
    const undan = `${FIL}.trasig-${Date.now()}`;
    console.error(`[aktier] kunde inte läsa aktier.json, flyttar den till ${undan}:`, err.message);
    fs.renameSync(FIL, undan);
    return structuredClone(TOM);
  }
}

export const lager = las();

// Skriver till en ny fil och byter namn, så att ett strömavbrott inte ger en halv fil.
export function spara() {
  fs.mkdirSync(DIR, { recursive: true });
  const ny = `${FIL}.ny`;
  fs.writeFileSync(ny, JSON.stringify(lager, null, 2));
  fs.renameSync(ny, FIL);
}
