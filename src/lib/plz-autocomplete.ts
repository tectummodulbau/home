/**
 * Autovervollständigung für Postleitzahl und Ort (Anfrageformular).
 *
 * Die Daten liegen selbst gehostet in /data/plz-de.txt (OpenPLZ, siehe
 * scripts/plz-daten-erzeugen.mjs) und werden erst beim ersten Fokus ins Feld
 * geladen. Es gibt keinen Drittanbieter-Aufruf, also auch nichts, was unter
 * die Einwilligung fällt.
 *
 * Verhalten:
 *   * Zifferneingabe sucht über die Postleitzahl (45 → 45xxx).
 *   * Texteingabe sucht über den Ortsnamen (Anfang des Namens zuerst, danach
 *     Treffer mitten im Namen). Umlaute und ß werden gleichgesetzt.
 *   * „45894 Gel" kombiniert beides.
 *   * Die Auswahl schreibt „PLZ Ort" ins Feld. Freie Eingabe bleibt möglich,
 *     etwa für eine Region.
 */

interface Eintrag {
  plz: string;
  ort: string;
  land: string;
  /** Ortsname ohne Umlaute und in Kleinschreibung, nur für die Suche. */
  key: string;
}

const LAENDER: Record<string, string> = {
  BW: 'Baden-Württemberg',
  BY: 'Bayern',
  BE: 'Berlin',
  BB: 'Brandenburg',
  HB: 'Bremen',
  HH: 'Hamburg',
  HE: 'Hessen',
  MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen',
  RP: 'Rheinland-Pfalz',
  SL: 'Saarland',
  SN: 'Sachsen',
  ST: 'Sachsen-Anhalt',
  SH: 'Schleswig-Holstein',
  TH: 'Thüringen',
};

const DATEN_URL = '/data/plz-de.txt';
const MAX_TREFFER = 40;

export function normalisiere(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

let ladevorgang: Promise<{ nachPlz: Eintrag[]; nachOrt: Eintrag[] } | null> | null = null;

function ladeDaten() {
  ladevorgang ??= fetch(DATEN_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    })
    .then((text) => {
      const nachPlz: Eintrag[] = [];
      for (const zeile of text.split('\n')) {
        const [plz, land, ...orte] = zeile.split(';');
        if (!plz || orte.length === 0) continue;
        for (const ort of orte) nachPlz.push({ plz, ort, land, key: normalisiere(ort) });
      }
      const nachOrt = [...nachPlz].sort(
        (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.plz.localeCompare(b.plz))
      );
      return { nachPlz, nachOrt };
    })
    // Ohne Daten bleibt das Feld ein normales Textfeld.
    .catch(() => null);
  return ladevorgang;
}

/** Liefert die Vorschläge zu einer Eingabe, leer bei zu kurzer Eingabe. */
export function suche(
  daten: { nachPlz: Eintrag[]; nachOrt: Eintrag[] },
  eingabe: string
): Eintrag[] {
  const q = eingabe.trim();
  if (!q) return [];

  const ziffern = q.match(/^(\d{1,5})\s*(.*)$/);
  if (ziffern) {
    const [, plzTeil, rest] = ziffern;
    const restKey = normalisiere(rest);
    const treffer: Eintrag[] = [];
    for (const e of daten.nachPlz) {
      if (!e.plz.startsWith(plzTeil)) continue;
      if (restKey && !e.key.startsWith(restKey) && !e.key.includes(` ${restKey}`)) continue;
      treffer.push(e);
      if (treffer.length >= MAX_TREFFER) break;
    }
    return treffer;
  }

  const key = normalisiere(q);
  if (key.length < 2) return [];
  const anfang: Eintrag[] = [];
  const mitte: Eintrag[] = [];
  for (const e of daten.nachOrt) {
    if (e.key.startsWith(key)) {
      if (anfang.length < MAX_TREFFER) anfang.push(e);
    } else if (anfang.length + mitte.length < MAX_TREFFER && e.key.includes(key)) {
      mitte.push(e);
    }
  }
  return [...anfang, ...mitte].slice(0, MAX_TREFFER);
}

/**
 * Bindet die Vorschlagsliste an ein Textfeld. `liste` ist ein vorhandenes
 * <ul>, das direkt unter dem Feld sitzt (siehe LeadForm.astro).
 */
export function bindePlzAutocomplete(input: HTMLInputElement, liste: HTMLUListElement) {
  const huelle = input.parentElement as HTMLElement;
  let daten: Awaited<ReturnType<typeof ladeDaten>> = null;
  let treffer: Eintrag[] = [];
  let aktiv = -1;

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-haspopup', 'listbox');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', liste.id);

  function schliessen() {
    liste.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    aktiv = -1;
  }

  function markiere(index: number) {
    const optionen = liste.querySelectorAll<HTMLElement>('[role="option"]');
    optionen.forEach((o, i) => o.setAttribute('aria-selected', String(i === index)));
    aktiv = index;
    if (index >= 0 && optionen[index]) {
      input.setAttribute('aria-activedescendant', optionen[index].id);
      optionen[index].scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function waehle(index: number) {
    const e = treffer[index];
    if (!e) return;
    input.value = `${e.plz} ${e.ort}`;
    // Damit Validierung, „Weiter"-Button und Formularstatus mitziehen.
    input.dispatchEvent(new Event('input', { bubbles: true }));
    schliessen();
    input.focus();
  }

  function zeichne() {
    liste.replaceChildren(
      ...treffer.map((e, i) => {
        const li = document.createElement('li');
        li.id = `${liste.id}-${i}`;
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        li.tabIndex = -1;
        li.className = 'lf-ac__option';
        const plz = document.createElement('strong');
        plz.textContent = e.plz;
        const ort = document.createElement('span');
        ort.textContent = e.ort;
        li.appendChild(plz);
        li.appendChild(ort);
        const land = LAENDER[e.land];
        if (land) {
          const l = document.createElement('small');
          l.textContent = land;
          li.appendChild(l);
        }
        li.addEventListener('click', () => waehle(i));
        return li;
      })
    );
    liste.hidden = treffer.length === 0;
    input.setAttribute('aria-expanded', String(treffer.length > 0));
    aktiv = -1;
    input.removeAttribute('aria-activedescendant');
    liste.scrollTop = 0;
  }

  async function aktualisiere() {
    daten ??= await ladeDaten();
    if (!daten) return;
    treffer = suche(daten, input.value);
    zeichne();
  }

  input.addEventListener('focus', () => {
    // Daten schon beim Fokus holen, damit die erste Eingabe sofort Treffer hat.
    void ladeDaten().then((d) => {
      daten = d;
    });
  });

  input.addEventListener('input', () => void aktualisiere());

  input.addEventListener('keydown', (ev) => {
    if (liste.hidden) {
      if (ev.key === 'ArrowDown') void aktualisiere();
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      markiere(aktiv + 1 >= treffer.length ? 0 : aktiv + 1);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      markiere(aktiv <= 0 ? treffer.length - 1 : aktiv - 1);
    } else if (ev.key === 'Enter' && aktiv >= 0) {
      ev.preventDefault();
      waehle(aktiv);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      schliessen();
    }
  });

  // Liste schließen, sobald der Fokus weder im Feld noch in der Liste liegt.
  // Die kurze Verzögerung lässt einen Klick auf einen Eintrag noch durch.
  huelle.addEventListener('focusout', () => {
    setTimeout(() => {
      if (!huelle.contains(document.activeElement)) schliessen();
    }, 150);
  });
}
