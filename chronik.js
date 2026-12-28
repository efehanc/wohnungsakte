// ---------- Chronik ----------
// Nachrichten, Anrufe und Termine. Ein Eintrag kann zu einem Mangel gehören,
// dann steht dessen Nummer in "mangelId".

const ARTEN = {
  erhalten: { name: "Nachricht erhalten", mit: "von" },
  gesendet: { name: "Nachricht gesendet", mit: "an" },
  anruf: { name: "Anruf", mit: "mit" },
  termin: { name: "Termin", mit: "mit" },
};

const chronikDialog = document.getElementById("chronik-dialog");
const chronikFormular = document.getElementById("chronik-formular");

let offenerEintrag; // der Eintrag, der gerade im Formular steht
let eintragBeimOeffnen; // damit wir merken, ob etwas geändert wurde

// ---------- Sortieren und Gruppieren ----------

function zeitpunkt(eintrag) {
  return eintrag.datum + " " + eintrag.uhrzeit; // z. B. "2026-01-31 14:30"
}

function neuesteZuerst(a, b) {
  return zeitpunkt(b).localeCompare(zeitpunkt(a)) || b.erstellt.localeCompare(a.erstellt);
}

// Alles in der Zukunft steht an. Heute nur Termine, deren Uhrzeit noch nicht vorbei ist.
function stehtAn(eintrag) {
  if (eintrag.datum !== heute()) return eintrag.datum > heute();
  const jetzt = new Date().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return eintrag.art === "termin" && (eintrag.uhrzeit === "" || eintrag.uhrzeit > jetzt);
}

function monat(datum) {
  return new Date(datum + "T12:00").toLocaleDateString("de-DE", { month: "long", year: "numeric" });
}

// Ergibt z. B. { "Steht an": [...], "Dezember 2026": [...], "November 2026": [...] }
function gruppiere(eintraege) {
  const sortiert = [...eintraege].sort(neuesteZuerst);
  const gruppen = {};

  const anstehend = sortiert.filter(stehtAn).reverse(); // das Nächste zuerst
  if (anstehend.length > 0) gruppen["Steht an"] = anstehend;

  for (const eintrag of sortiert) {
    if (stehtAn(eintrag)) continue;
    const name = monat(eintrag.datum);
    gruppen[name] ??= [];
    gruppen[name].push(eintrag);
  }
  return gruppen;
}

// ---------- Liste ----------

function zeitDeutsch(eintrag) {
  return datumDeutsch(eintrag.datum) + (eintrag.uhrzeit ? `, ${eintrag.uhrzeit} Uhr` : "");
}

function artMitKontakt(eintrag) {
  const art = ARTEN[eintrag.art];
  return eintrag.kontakt ? `${art.name} ${art.mit} ${eintrag.kontakt}` : art.name;
}

function baueKarte(eintrag) {
  const karte = document.getElementById("chronik-vorlage").content.cloneNode(true);
  const mangel = alleMaengel.find((m) => m.id === eintrag.mangelId);

  karte.querySelector("use").setAttribute("href", "#symbol-" + eintrag.art);
  karte.querySelector(".karte-zeit").textContent = zeitDeutsch(eintrag);
  karte.querySelector(".karte-titel").textContent = eintrag.titel;
  karte.querySelector(".karte-info").textContent = artMitKontakt(eintrag);

  karte.querySelector(".karte-auszug").textContent = eintrag.text;
  karte.querySelector(".karte-auszug").hidden = eintrag.text === "";

  karte.querySelector(".karte-mangel").textContent = mangel ? "Zu: " + mangel.titel : "";
  karte.querySelector(".karte-mangel").hidden = !mangel;

  karte.querySelector("button").addEventListener("click", () => oeffneEintrag(eintrag));
  return karte;
}

function zeigeChronik() {
  const teile = [];

  for (const [name, eintraege] of Object.entries(gruppiere(alleEintraege))) {
    const ueberschrift = document.createElement("h2");
    ueberschrift.className = "gruppe";
    ueberschrift.textContent = name;

    const liste = document.createElement("ul");
    liste.className = "karten";
    liste.append(...eintraege.map(baueKarte));

    teile.push(ueberschrift, liste);
  }

  document.getElementById("chronik-liste").replaceChildren(...teile);
  document.getElementById("chronik-liste").hidden = teile.length === 0;
  document.getElementById("chronik-leer").hidden = teile.length > 0;
}

// Im Formular eines Mangels: alle Einträge, die zu ihm gehören
function zeigeEintraegeZumMangel() {
  const knoepfe = alleEintraege
    .filter((eintrag) => eintrag.mangelId === offenerMangel.id)
    .sort(neuesteZuerst)
    .map((eintrag) => {
      const knopf = document.createElement("button");
      knopf.type = "button";
      knopf.textContent = `${datumDeutsch(eintrag.datum)} · ${eintrag.titel}`;
      knopf.addEventListener("click", () => oeffneEintrag(eintrag));
      return knopf;
    });

  document.getElementById("mangel-chronik-liste").replaceChildren(...knoepfe);
  document.getElementById("mangel-chronik").hidden = knoepfe.length === 0;
}

// ---------- Formular ----------

// Füllt ein Auswahlfeld mit allen Mängeln, hier und beim Geld
function fuelleMangelAuswahl(auswahl, mangelId) {
  const moeglich = alleMaengel.map((mangel) => new Option(mangel.titel, mangel.id));
  auswahl.replaceChildren(new Option("Kein Mangel", ""), ...moeglich);
  auswahl.value = mangelId;
  // Wurde der verknüpfte Mangel inzwischen gelöscht, steht hier wieder "Kein Mangel"
  if (auswahl.selectedIndex === -1) auswahl.value = "";
}

// Ohne Angabe wird ein neuer Eintrag angelegt, sonst der übergebene bearbeitet
function oeffneEintrag(eintrag) {
  const neu = !eintrag;

  offenerEintrag = eintrag ?? {
    id: neueId(),
    art: "erhalten",
    titel: "",
    kontakt: "",
    datum: heute(),
    uhrzeit: "",
    mangelId: "",
    text: "",
    erstellt: new Date().toISOString(),
  };

  for (const feld of ["art", "titel", "kontakt", "datum", "uhrzeit", "text"]) {
    chronikFormular.elements[feld].value = offenerEintrag[feld];
  }
  fuelleMangelAuswahl(chronikFormular.elements.mangelId, offenerEintrag.mangelId);

  document.getElementById("chronik-ueberschrift").textContent = neu ? "Neuer Eintrag" : "Eintrag bearbeiten";
  document.getElementById("chronik-loeschen").hidden = neu;

  eintragBeimOeffnen = JSON.stringify(leseFormular(chronikFormular));
  chronikDialog.showModal();
  chronikDialog.scrollTop = 0;
}

async function schliesseEintrag() {
  const geaendert = JSON.stringify(leseFormular(chronikFormular)) !== eintragBeimOeffnen;
  if (geaendert && !(await frageVerwerfen())) return;
  chronikDialog.close();
}

async function speichereEintrag(ereignis) {
  ereignis.preventDefault();

  const eintrag = { ...offenerEintrag, ...leseFormular(chronikFormular), geaendert: new Date().toISOString() };
  try {
    await speichere("chronik", eintrag);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Eintrag konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  chronikDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
}

async function loescheEintrag() {
  const sicher = await frage("Eintrag löschen?", `„${offenerEintrag.titel}“ wird endgültig gelöscht.`, "Löschen");
  if (!sicher) return;

  try {
    await loesche("chronik", offenerEintrag.id);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Eintrag konnte nicht gelöscht werden.");
    return;
  }

  chronikDialog.close();
  await aktualisiere();
  zeigeMeldung("Gelöscht");
}

// ---------- Knöpfe verbinden ----------

document.getElementById("chronik-neu").addEventListener("click", () => oeffneEintrag());
document.getElementById("chronik-abbrechen").addEventListener("click", schliesseEintrag);
document.getElementById("chronik-loeschen").addEventListener("click", loescheEintrag);
chronikFormular.addEventListener("submit", speichereEintrag);

chronikDialog.addEventListener("cancel", (ereignis) => {
  ereignis.preventDefault();
  schliesseEintrag();
});
