// ---------- Speicher ----------
// Alle Daten liegen in der Datenbank des Browsers (IndexedDB), also nur auf
// diesem Gerät. Der Rest der App benutzt nur die vier Funktionen ganz unten.
// Für Stufe 3 (gemeinsame Datenbank) muss später vor allem diese Datei geändert werden.

const BEREICHE = ["maengel", "chronik"]; // wie Schubladen in der Datenbank

let datenbank; // wird beim ersten Zugriff geöffnet

function oeffneDatenbank() {
  datenbank ??= new Promise((fertig, fehler) => {
    const anfrage = indexedDB.open("wohnungsakte", 2);

    // Läuft beim ersten Start und wenn die Zahl oben höher wird:
    // legt fehlende Bereiche an, vorhandene Daten bleiben erhalten
    anfrage.onupgradeneeded = () => {
      for (const bereich of BEREICHE) {
        if (!anfrage.result.objectStoreNames.contains(bereich)) {
          anfrage.result.createObjectStore(bereich, { keyPath: "id" });
        }
      }
    };

    anfrage.onsuccess = () => {
      const db = anfrage.result;
      db.onversionchange = () => db.close(); // macht Platz für spätere Updates der App
      fertig(db);
    };
    anfrage.onerror = () => fehler(anfrage.error);
  });
  return datenbank;
}

async function fuehreAus(bereich, modus, aufgabe) {
  const db = await oeffneDatenbank();
  return new Promise((fertig, fehler) => {
    const vorgang = db.transaction(bereich, modus);
    const anfrage = aufgabe(vorgang.objectStore(bereich));
    vorgang.oncomplete = () => fertig(anfrage.result);
    vorgang.onabort = () => fehler(vorgang.error);
  });
}

function ladeAlle(bereich) {
  return fuehreAus(bereich, "readonly", (ablage) => ablage.getAll());
}

function speichere(bereich, eintrag) {
  return fuehreAus(bereich, "readwrite", (ablage) => ablage.put(eintrag));
}

// Speichert viele Einträge auf einmal: entweder alle oder, bei einem Fehler, keinen.
// Beispiel: speichereMehrere({ maengel: [...], chronik: [...] })
async function speichereMehrere(neueEintraege) {
  const db = await oeffneDatenbank();
  return new Promise((fertig, fehler) => {
    const vorgang = db.transaction(BEREICHE, "readwrite");
    for (const [bereich, eintraege] of Object.entries(neueEintraege)) {
      for (const eintrag of eintraege) vorgang.objectStore(bereich).put(eintrag);
    }
    vorgang.oncomplete = () => fertig();
    vorgang.onabort = () => fehler(vorgang.error);
  });
}

function loesche(bereich, id) {
  return fuehreAus(bereich, "readwrite", (ablage) => ablage.delete(id));
}
