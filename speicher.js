// ---------- Speicher ----------
// Alle Daten liegen in der Datenbank des Browsers (IndexedDB), also auf diesem Gerät.
// Der Rest der App lädt, speichert und löscht nur über die Funktionen unten. Wer angemeldet
// ist, teilt seine Daten: Dann vermerkt abgleich.js jede Änderung und lädt sie später hoch.

// Wie Schubladen in der Datenbank. Kommt eine dazu, muss unten bei open() die Zahl höher werden.
const BEREICHE = ["maengel", "chronik", "posten", "kosten", "zaehler", "staende", "abrechnungen", "einstellungen"];
// Dazu kommt "ausstehend": Änderungen, die noch nicht hochgeladen sind. Gehört nicht ins Backup.

let datenbank; // wird beim ersten Zugriff geöffnet

function oeffneDatenbank() {
  datenbank ??= new Promise((fertig, fehler) => {
    const anfrage = indexedDB.open("wohnungsakte", 8);

    // Läuft beim ersten Start und wenn die Zahl oben höher wird:
    // legt fehlende Bereiche an, vorhandene Daten bleiben erhalten
    anfrage.onupgradeneeded = () => {
      for (const bereich of [...BEREICHE, "ausstehend"]) {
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

function ladeEinen(bereich, id) {
  return fuehreAus(bereich, "readonly", (ablage) => ablage.get(id));
}

// Wartet auf die Antwort einer einzelnen Anfrage
function antwortAuf(anfrage) {
  return new Promise((fertig, fehler) => {
    anfrage.onsuccess = () => fertig(anfrage.result);
    anfrage.onerror = () => fehler(anfrage.error);
  });
}

// Ändert vieles auf einmal: entweder klappt alles oder, bei einem Fehler, ändert sich nichts.
// Die Aufgabe bekommt eine Funktion, mit der sie an jeden Bereich kommt, z. B. ablage("maengel").
async function aendere(aufgabe) {
  const db = await oeffneDatenbank();
  return new Promise((fertig, fehler) => {
    const vorgang = db.transaction([...BEREICHE, "ausstehend"], "readwrite");
    let grund;
    vorgang.oncomplete = () => fertig();
    vorgang.onabort = () => fehler(grund ?? vorgang.error);

    (async () => aufgabe((bereich) => vorgang.objectStore(bereich)))().catch((problem) => {
      grund = problem;
      try {
        vorgang.abort();
      } catch {
        fehler(problem); // war schon abgebrochen
      }
    });
  });
}

// Beispiel: speichereMehrere({ maengel: [...], chronik: [...] })
// "ausBackup" heißt: Die Einträge sollen auch dann zurückkommen, wenn sie jemand gelöscht hat.
async function speichereMehrere(eintraege, ausBackup = false) {
  await aendere(async (ablage) => {
    for (const [bereich, liste] of Object.entries(eintraege)) {
      for (const eintrag of liste) {
        if (istAngemeldet()) await vermerke(ablage, bereich, eintrag.id, eintrag, ausBackup); // für den Abgleich
        ablage(bereich).put(eintrag);
      }
    }
  });
  planeAbgleich();
}

// Beispiel: loescheMehrere({ zaehler: [id], staende: [id, id, id] })
async function loescheMehrere(ids) {
  await aendere(async (ablage) => {
    for (const [bereich, liste] of Object.entries(ids)) {
      for (const id of liste) {
        if (istAngemeldet()) await vermerke(ablage, bereich, id);
        ablage(bereich).delete(id);
      }
    }
  });
  planeAbgleich();
}

function speichere(bereich, eintrag) {
  return speichereMehrere({ [bereich]: [eintrag] });
}

function loesche(bereich, id) {
  return loescheMehrere({ [bereich]: [id] });
}
