/**
 * Erzeugt public/data/plz-de.txt: alle deutschen Postleitzahlen mit ihren
 * Orten für die Vorschlagsliste im Anfrageformular.
 *
 * Quelle: OpenPLZ API (https://www.openplzapi.org), Endpunkt
 * /de/FederalStates/{Schlüssel}/Localities. Im Gegensatz zu den GeoNames-Daten
 * enthält sie keine Firmen- und Behörden-Postleitzahlen.
 *
 * Aufruf:
 *   node scripts/plz-daten-erzeugen.mjs               lädt die Daten von der API
 *   node scripts/plz-daten-erzeugen.mjs datei.json    liest eine schon geladene
 *                                                     Sammlung (Array der Localities)
 *
 * Ausgabeformat, eine Zeile je Postleitzahl:  PLZ;Bundesland;Ort1;Ort2;...
 * Die Datei wird vom Formular erst beim ersten Fokus ins Feld nachgeladen.
 * Die Quelle steht im Impressum.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const API = 'https://openplzapi.org/de';
// Amtliche Länderschlüssel (01 bis 16) und die Kürzel der Anzeige.
const LAENDER = {
  '01': 'SH', '02': 'HH', '03': 'NI', '04': 'HB', '05': 'NW', '06': 'HE', '07': 'RP', '08': 'BW',
  '09': 'BY', '10': 'SL', '11': 'BE', '12': 'BB', '13': 'MV', '14': 'SN', '15': 'ST', '16': 'TH',
};

async function ladeLand(schluessel) {
  const alle = [];
  for (let seite = 1; ; seite++) {
    const url = `${API}/FederalStates/${schluessel}/Localities?page=${seite}&pageSize=50`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    alle.push(...(await res.json()));
    if (seite >= Number(res.headers.get('x-total-pages') ?? 1)) return alle;
  }
}

let localities;
if (process.argv[2]) {
  localities = JSON.parse(readFileSync(process.argv[2], 'utf8'));
} else {
  localities = [];
  for (const schluessel of Object.keys(LAENDER)) localities.push(...(await ladeLand(schluessel)));
}

const proPlz = new Map();
for (const l of localities) {
  const plz = l.postalCode;
  const ort = l.name?.trim();
  if (!/^\d{5}$/.test(plz) || !ort) continue;
  const eintrag = proPlz.get(plz) ?? { land: LAENDER[l.federalState?.key] ?? '', orte: new Set() };
  eintrag.orte.add(ort);
  proPlz.set(plz, eintrag);
}

const zeilen = [...proPlz.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([plz, { land, orte }]) => [plz, land, ...[...orte].sort((a, b) => a.localeCompare(b, 'de'))].join(';'));

writeFileSync(new URL('../public/data/plz-de.txt', import.meta.url), zeilen.join('\n') + '\n', 'utf8');
console.log(`${zeilen.length} Postleitzahlen geschrieben.`);
