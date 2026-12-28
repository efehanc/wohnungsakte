// ---------- Abgleich ----------
// Jedes Gerät behält eine eigene Kopie aller Daten, deshalb geht die App auch ohne Internet.
// Der Abgleich hält die Kopien gleich:
//   1. Jede Änderung hier wird im Bereich "ausstehend" vermerkt.
//   2. Neues aus der gemeinsamen Datenbank wird geholt und eingearbeitet.
//   3. Was aussteht, wird hochgeladen, danach verschwindet der Vermerk.
// Haben zwei denselben Eintrag geändert, gilt die spätere Fassung. Fotos von beiden bleiben.

const ABLAGEORT = `projects/${FIREBASE.projekt}/databases/(default)/documents`;
const FIRESTORE = `https://firestore.googleapis.com/v1/${ABLAGEORT}`;
const MAX_FOTO = 1_000_000; // Bytes, mehr passt nicht in einen Eintrag bei Firestore
// So meldet Firestore, dass jemand anderes schneller war
const UEBERHOLT = ["FAILED_PRECONDITION", "ALREADY_EXISTS", "ABORTED"];
const ABSTAND = 60_000; // so oft wird nachgesehen, solange die App offen ist (Millisekunden)

let abgleichTimer;
let abgleichLaeuft = false;
let abgleichNochmal = false; // es kam etwas dazu, während er lief
let abgleichFehler = "";
const schonHochgeladen = new Set(); // Fotos, damit nach einem Abbruch keins doppelt hochgeht

// ---------- Vermerken, was sich geändert hat ----------
// Wird von speicher.js aufgerufen. "neu" fehlt, wenn der Eintrag gelöscht wird.

function fotosVon(eintrag) {
  return eintrag?.fotos ?? [];
}

function vermerkeFoto(ablage, foto, zu, geloescht) {
  ablage("ausstehend").put({ id: `fotos_${foto.id}`, bereich: "fotos", eintragId: foto.id, zu, geloescht, nr: neueId() });
}

async function vermerke(ablage, bereich, id, neu, ausBackup = false) {
  const bisher = await antwortAuf(ablage(bereich).get(id));
  const vorher = fotosVon(bisher);
  const nachher = fotosVon(neu);
  const zu = { bereich, id };
  const jetzt = new Date().toISOString();
  const zuletzt = bisher ? zuletztGeaendert(bisher) : "";

  ablage("ausstehend").put({
    id: `${bereich}_${id}`,
    bereich,
    eintragId: id,
    // Löschen gilt auch dann als später, wenn die Uhr des anderen Handys vorgeht
    zeit: neu ? zuletztGeaendert(neu) : zuletzt > jetzt ? zuletzt : jetzt,
    geloescht: !neu,
    ausBackup,
    nr: neueId(), // daran erkennen wir später, ob inzwischen noch etwas geändert wurde
  });
  for (const foto of nachher) if (!vorher.some(({ id }) => id === foto.id)) vermerkeFoto(ablage, foto, zu, false);
  for (const foto of vorher) if (!nachher.some(({ id }) => id === foto.id)) vermerkeFoto(ablage, foto, zu, true);
}

// ---------- Mit Firestore sprechen ----------

async function frageFirestore(pfad, inhalt, nochmal = true) {
  const antwort = await fetch(FIRESTORE + pfad, {
    method: inhalt ? "POST" : "GET",
    headers: { Authorization: `Bearer ${await holeAusweis()}`, "Content-Type": "application/json" },
    body: inhalt && JSON.stringify(inhalt),
    signal: AbortSignal.timeout(60_000),
  });
  if (antwort.ok) return antwort.json();
  if (antwort.status === 404) return undefined;
  if (antwort.status === 401 && nochmal) {
    ausweis = undefined; // abgelaufen, mit einem neuen klappt es
    return frageFirestore(pfad, inhalt, false);
  }
  if (antwort.status === 403) throw new VerstaendlicherFehler("Dein Zugang ist für die gemeinsame Datenbank nicht freigegeben.");
  if (antwort.status === 429) throw new VerstaendlicherFehler("Das kostenlose Tageslimit ist erreicht. Morgen geht es weiter.");

  const grund = (await antwort.json().catch(() => undefined))?.error?.status;
  if (UEBERHOLT.includes(grund)) abgleichNochmal = true; // gleich noch einmal mit dem neuesten Stand
  throw new Error(`Firestore: Antwort ${antwort.status} ${grund}`);
}

// Speichert alle Änderungen zusammen. Klappt eine nicht, wird keine gespeichert.
function schreibe(aenderungen) {
  return frageFirestore(":commit", { writes: aenderungen });
}

// ---------- Holen ----------

// Übersetzt Einträge aus der Schreibweise von Firestore in unsere
function leseDokumente(dokumente) {
  return dokumente
    .map(({ fields: { bereich, eintragId, geaendert, geloescht, inhalt } }) => ({
      bereich: bereich.stringValue,
      eintragId: eintragId.stringValue,
      zeit: geaendert.stringValue,
      eintrag: geloescht.booleanValue ? undefined : JSON.parse(inhalt.stringValue),
    }))
    .filter(({ bereich }) => BEREICHE.includes(bereich));
}

// Ergibt alles, was sich in der gemeinsamen Datenbank seit dem letzten Mal geändert hat
async function holeNeues() {
  const zeilen = await frageFirestore(":runQuery", {
    structuredQuery: {
      from: [{ collectionId: "eintraege" }],
      where: {
        fieldFilter: {
          field: { fieldPath: "stand" },
          op: "GREATER_THAN",
          value: { timestampValue: localStorage.getItem("abgleichSeit") ?? "2000-01-01T00:00:00Z" },
        },
      },
      orderBy: [{ field: { fieldPath: "stand" } }],
    },
  });

  // Gibt es nichts Neues, kommt nur die Uhrzeit zurück
  const neues = leseDokumente(zeilen.filter(({ document }) => document).map(({ document }) => document));

  // Zehn Sekunden Überlappung, falls gerade jemand anderes mitten im Speichern war
  const uhrzeit = new Date(zeilen.at(-1).readTime);
  return { neues, bis: new Date(uhrzeit - 10_000).toISOString() };
}

// Lädt die Bilder, die hier noch fehlen. In den Einträgen selbst stehen nur ihre Nummern.
async function holeBilder(neues) {
  const bilder = new Map();
  for (const { bereich, eintragId, eintrag } of neues) {
    if (fotosVon(eintrag).length === 0) continue;
    const hier = fotosVon(await ladeEinen(bereich, eintragId));
    for (const { id } of eintrag.fotos) {
      if (hier.some((foto) => foto.id === id)) continue;
      const antwort = await frageFirestore(`/fotos/${id}`);
      if (!antwort) continue; // wurde inzwischen gelöscht
      bilder.set(id, await (await fetch(`data:image/jpeg;base64,${antwort.fields.bild.bytesValue}`)).blob());
    }
  }
  return bilder;
}

// Fotos beider Seiten: alles, was dort steht oder hier neu ist, ohne das hier Gelöschte
async function vereineFotos(ablage, hier, dort, bilder) {
  const fotos = [];
  for (const foto of [...hier, ...dort.filter(({ id }) => !hier.some((eins) => eins.id === id))]) {
    const vermerk = await antwortAuf(ablage("ausstehend").get(`fotos_${foto.id}`));
    const istDort = dort.some(({ id }) => id === foto.id);
    if (vermerk?.geloescht || (!istDort && !vermerk)) continue;
    if (istDort && vermerk) ablage("ausstehend").delete(vermerk.id); // ist schon hochgeladen

    const bild = foto.bild ?? bilder.get(foto.id);
    if (bild) fotos.push({ ...foto, bild });
  }
  return fotos;
}

function gewinntDort(dort, vermerk, hier) {
  if (vermerk.ausBackup && !dort.eintrag) return false; // wurde bewusst zurückgeholt
  if (dort.zeit !== vermerk.zeit) return dort.zeit > vermerk.zeit;
  return (dort.eintrag?.naechster ?? "") > (hier?.naechster ?? ""); // nur bei der Miete: der weitere Monat
}

// Arbeitet einen Eintrag ein. Ergibt true, wenn sich hier dadurch etwas geändert hat.
async function arbeiteEin(ablage, dort, bilder) {
  const { bereich, eintragId, eintrag } = dort;
  const vermerkId = `${bereich}_${eintragId}`;
  const vermerk = await antwortAuf(ablage("ausstehend").get(vermerkId));
  const hier = await antwortAuf(ablage(bereich).get(eintragId));
  const dortNeuer = !vermerk || gewinntDort(dort, vermerk, hier);

  // Dort gelöscht
  if (!eintrag) {
    if (dortNeuer) {
      for (const foto of fotosVon(hier)) {
        // Neue Fotos von hier sind vielleicht schon oben: dort auch löschen
        const neuesFoto = await antwortAuf(ablage("ausstehend").get(`fotos_${foto.id}`));
        if (neuesFoto) vermerkeFoto(ablage, foto, { bereich, id: eintragId }, true);
      }
      ablage("ausstehend").delete(vermerkId);
      ablage(bereich).delete(eintragId);
      return Boolean(hier);
    }
    // Hier danach noch geändert: Er kommt zurück, also müssen auch seine Fotos wieder hoch
    for (const foto of fotosVon(hier)) {
      if (await antwortAuf(ablage("ausstehend").get(`fotos_${foto.id}`))) continue; // schon vermerkt
      schonHochgeladen.delete(foto.id);
      vermerkeFoto(ablage, foto, { bereich, id: eintragId }, false);
    }
    return false;
  }

  // Hier gelöscht
  if (vermerk?.geloescht) {
    if (!dortNeuer) {
      for (const foto of fotosVon(eintrag)) vermerkeFoto(ablage, foto, { bereich, id: eintragId }, true);
      return false;
    }
    for (const foto of fotosVon(eintrag)) ablage("ausstehend").delete(`fotos_${foto.id}`);
  }

  // Auf beiden Seiten vorhanden, oder hier noch unbekannt
  const ergebnis = { ...(dortNeuer ? eintrag : hier) };
  if (eintrag.fotos || hier?.fotos) {
    ergebnis.fotos = await vereineFotos(ablage, fotosVon(hier), fotosVon(eintrag), bilder);
  }
  const wieDort = ohneBilder(ergebnis) === ohneBilder(eintrag);
  if (vermerk && wieDort) ablage("ausstehend").delete(vermerkId);
  if (vermerk && !wieDort) {
    ablage("ausstehend").put({ ...vermerk, geloescht: false, zeit: zuletztGeaendert(ergebnis), nr: neueId() });
  }
  ablage(bereich).put(ergebnis);
  return !hier || ohneBilder(ergebnis) !== ohneBilder(hier);
}

// Ergibt false, wenn gerade ein Fenster offen ist. Dann würden wir dir beim Tippen dazwischenfunken.
async function uebernimm(neues) {
  const bilder = await holeBilder(neues);
  if (fensterOffen()) return false;

  let geaendert = false;
  await aendere(async (ablage) => {
    for (const eins of neues) if (await arbeiteEin(ablage, eins, bilder)) geaendert = true;
  });
  if (geaendert) await aktualisiere();
  return true;
}

async function hole() {
  const { neues, bis } = await holeNeues();
  if (!(await uebernimm(neues))) return false;
  localStorage.setItem("abgleichSeit", bis);
  return true;
}

// ---------- Hochladen ----------

// Der Eintrag als Text. Von Fotos bleibt nur die Nummer, die Bilder werden einzeln gespeichert.
function ohneBilder(eintrag) {
  if (!eintrag.fotos) return JSON.stringify(eintrag);
  return JSON.stringify({ ...eintrag, fotos: eintrag.fotos.map(({ bild, ...rest }) => rest) });
}

async function ladeFotoHoch({ eintragId, zu }) {
  const foto = fotosVon(await ladeEinen(zu.bereich, zu.id)).find(({ id }) => id === eintragId);
  if (!foto) {
    schonHochgeladen.add(eintragId); // inzwischen wieder entfernt, der Vermerk kann weg
    return;
  }

  let bild = foto.bild;
  for (const kante of [1600, 1200, 900, 600]) {
    if (bild.size > MAX_FOTO) bild = await verkleinere(bild, kante);
  }
  await schreibe([{
    update: {
      name: `${ABLAGEORT}/fotos/${eintragId}`,
      fields: { bild: { bytesValue: (await fotoAlsText(bild)).split(",")[1] } },
    },
  }]);
  schonHochgeladen.add(eintragId);
}

function baueAenderung({ id, bereich, eintragId, zeit }, eintrag, bedingung) {
  if (bereich === "fotos") return { delete: `${ABLAGEORT}/fotos/${eintragId}` };
  return {
    update: {
      name: `${ABLAGEORT}/eintraege/${id}`,
      fields: {
        bereich: { stringValue: bereich },
        eintragId: { stringValue: eintragId },
        geaendert: { stringValue: eintrag ? zuletztGeaendert(eintrag) : zeit },
        geloescht: { booleanValue: !eintrag }, // der Eintrag bleibt als Notiz "gelöscht" stehen
        inhalt: { stringValue: eintrag ? ohneBilder(eintrag) : "" },
      },
    },
    // Die Uhrzeit setzt der Server, denn die Uhren zweier Handys gehen nie genau gleich
    updateTransforms: [{ fieldPath: "stand", setToServerValue: "REQUEST_TIME" }],
    currentDocument: bedingung,
  };
}

// Sammelt, was für diese Einträge hochmuss: { vermerke, aenderungen }
async function sammleAenderungen(ids, bedingungen) {
  const vermerke = [], aenderungen = [];
  await aendere(async (ablage) => {
    const alle = await antwortAuf(ablage("ausstehend").getAll());
    for (const id of ids) {
      const vermerk = alle.find((eins) => eins.id === id);
      const fotos = alle.filter(({ zu }) => zu && `${zu.bereich}_${zu.id}` === id);
      // Kam gerade erst ein Foto dazu, das noch nicht oben ist? Dann beim nächsten Mal.
      if (fotos.some((foto) => !foto.geloescht && !schonHochgeladen.has(foto.eintragId))) continue;

      for (const eins of [vermerk, ...fotos.filter((foto) => foto.geloescht)]) {
        if (!eins) continue;
        vermerke.push(eins);
        const eintrag = eins === vermerk && !eins.geloescht
          ? await antwortAuf(ablage(eins.bereich).get(eins.eintragId))
          : undefined;
        aenderungen.push(baueAenderung(eins, eintrag, bedingungen.get(id)));
      }
    }
  });
  return { vermerke, aenderungen };
}

async function ladeEintraegeHoch(ids) {
  // Den neuesten Stand lesen und einarbeiten
  const zeilen = await frageFirestore(":batchGet", {
    documents: ids.map((id) => `${ABLAGEORT}/eintraege/${id}`),
  });
  const dort = zeilen.filter(({ found }) => found).map(({ found }) => found);
  if (!(await uebernimm(leseDokumente(dort)))) return false;

  // Beim Schreiben schicken wir mit, welchen Stand wir gelesen haben. Hat inzwischen jemand anderes
  // denselben Eintrag gespeichert, lehnt der Server ab und wir fangen neu an.
  const bedingungen = new Map(ids.map((id) => {
    const dokument = dort.find(({ name }) => name === `${ABLAGEORT}/eintraege/${id}`);
    return [id, dokument ? { updateTime: dokument.updateTime } : { exists: false }];
  }));
  const { vermerke, aenderungen } = await sammleAenderungen(ids, bedingungen);
  if (aenderungen.length > 0) await schreibe(aenderungen);
  await streicheVermerke(vermerke);
  return true;
}

async function ladeHoch() {
  // Erst die Bilder, dann die Einträge. So verweist nie ein Eintrag auf ein Bild, das noch fehlt.
  const vorher = await ladeAlle("ausstehend");
  for (const vermerk of vorher) {
    const neuesFoto = vermerk.bereich === "fotos" && !vermerk.geloescht;
    if (neuesFoto && !schonHochgeladen.has(vermerk.eintragId)) await ladeFotoHoch(vermerk);
  }

  // Zu jedem Vermerk der Eintrag, auch wenn nur noch ein Foto davon zu löschen ist
  const ids = [...new Set(vorher.map(({ id, zu }) => (zu ? `${zu.bereich}_${zu.id}` : id)))];
  for (let i = 0; i < ids.length; i += 100) {
    if (!(await ladeEintraegeHoch(ids.slice(i, i + 100)))) return false;
  }
  await streicheVermerke(vorher.filter(({ eintragId }) => schonHochgeladen.has(eintragId)));
  schonHochgeladen.clear(); // alles angekommen
  return true;
}

// Nur streichen, wenn nicht gerade noch etwas dazugekommen ist
function streicheVermerke(vermerke) {
  return aendere(async (ablage) => {
    for (const { id, nr } of vermerke) {
      const jetzt = await antwortAuf(ablage("ausstehend").get(id));
      if (jetzt?.nr === nr) ablage("ausstehend").delete(id);
    }
  });
}

// ---------- Ablauf ----------

function fensterOffen() {
  return document.querySelector("dialog[open]") !== null;
}

function planeAbgleich(wartezeit = 500) {
  if (!istAngemeldet()) return;
  clearTimeout(abgleichTimer);
  abgleichTimer = setTimeout(gleicheAb, wartezeit);
}

async function gleicheAb() {
  if (!istAngemeldet() || fensterOffen()) return; // beim Schließen des Fensters geht es weiter
  if (abgleichLaeuft) {
    abgleichNochmal = true;
    return;
  }

  abgleichLaeuft = true;
  abgleichFehler = "";
  zeigeAbgleich();
  try {
    if ((await hole()) && (await ladeHoch())) localStorage.setItem("abgleichZuletzt", new Date().toISOString());
  } catch (fehler) {
    console.warn("Abgleich:", fehler);
    abgleichFehler = fehler instanceof VerstaendlicherFehler
      ? fehler.message
      : "Gerade keine Verbindung. Deine Änderungen sind auf diesem Gerät gespeichert und werden später abgeglichen.";
  }
  abgleichLaeuft = false;
  zeigeAbgleich();

  if (abgleichNochmal) planeAbgleich();
  abgleichNochmal = false;
}

// Nach dem Anmelden: alles, was hier schon liegt, gilt als ausstehend
async function beginneAbgleich() {
  localStorage.removeItem("abgleichSeit");
  localStorage.removeItem("abgleichZuletzt");
  const daten = await ladeAlles();
  await aendere((ablage) => {
    for (const bereich of BEREICHE) {
      for (const eintrag of daten[bereich]) {
        ablage("ausstehend").put({
          id: `${bereich}_${eintrag.id}`, bereich, eintragId: eintrag.id,
          zeit: zuletztGeaendert(eintrag), geloescht: false, nr: neueId(),
        });
        for (const foto of fotosVon(eintrag)) vermerkeFoto(ablage, foto, { bereich, id: eintrag.id }, false);
      }
    }
  });
  zeigeAbgleich();
}

async function beendeAbgleich() {
  clearTimeout(abgleichTimer);
  schonHochgeladen.clear();
  abgleichFehler = "";
  await fuehreAus("ausstehend", "readwrite", (ablage) => ablage.clear());
  zeigeAbgleich();
}

// ---------- Anzeige im Reiter "Mehr" ----------

function zeigeAbgleich() {
  const angemeldet = istAngemeldet();
  document.getElementById("anmelden").hidden = angemeldet;
  document.getElementById("abgleichen").hidden = !angemeldet;
  document.getElementById("abmelden").hidden = !angemeldet;
  document.getElementById("abgleichen").disabled = abgleichLaeuft;

  const zuletzt = localStorage.getItem("abgleichZuletzt");
  const stand = document.getElementById("abgleich-stand");
  stand.classList.toggle("warnung", abgleichFehler !== "");
  stand.textContent = !angemeldet
    ? "Angemeldet seht ihr beide dieselben Einträge und Fotos."
    : `Angemeldet als ${sitzung().mail}. ` + (abgleichFehler ||
        (abgleichLaeuft ? "Wird abgeglichen …" : zuletzt ? `Zuletzt abgeglichen: ${zeitpunktDeutsch(zuletzt)}.` : "Noch nicht abgeglichen."));

  document.getElementById("daten-hinweis").textContent = angemeldet
    ? "Deine Daten liegen auf diesem Gerät und in eurer gemeinsamen Datenbank. Löscht jemand etwas, ist es bei allen weg. Sichere deshalb weiter Backups."
    : "Deine Daten liegen nur auf diesem Gerät. Geht es verloren, hilft nur ein Backup.";
}

function zeitpunktDeutsch(zeitpunkt) {
  const zeit = new Date(zeitpunkt);
  const tag = zeit.toLocaleDateString("sv-SE");
  const uhr = zeit.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return `${tag === heute() ? "heute" : datumDeutsch(tag)}, ${uhr} Uhr`;
}

// ---------- Wann abgeglichen wird ----------

document.getElementById("abgleichen").addEventListener("click", () => planeAbgleich(0));
document.addEventListener("DOMContentLoaded", () => planeAbgleich());
window.addEventListener("online", () => planeAbgleich());
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) planeAbgleich();
});
document.addEventListener("close", () => planeAbgleich(), true); // ein Fenster wurde geschlossen
setInterval(() => {
  if (!document.hidden) planeAbgleich();
}, ABSTAND);
zeigeAbgleich();
