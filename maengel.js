// ---------- Mängel ----------

const STATUS = {
  offen: "Offen",
  gemeldet: "Gemeldet",
  arbeit: "In Arbeit",
  behoben: "Behoben",
};

const mangelDialog = document.getElementById("mangel-dialog");
const mangelFormular = document.getElementById("mangel-formular");

let offenerMangel; // der Mangel, der gerade im Formular steht
let standBeimOeffnen; // damit wir merken, ob etwas geändert wurde

// ---------- Liste ----------

// Behobene nach unten, sonst das neueste Datum zuerst
function behobeneNachUnten(a, b) {
  return (
    (a.status === "behoben") - (b.status === "behoben") ||
    b.datum.localeCompare(a.datum) ||
    b.erstellt.localeCompare(a.erstellt)
  );
}

function zeigeMaengel() {
  const vorlage = document.getElementById("mangel-vorlage");
  const karten = alleMaengel.map((mangel) => {
    const karte = vorlage.content.cloneNode(true);
    karte.querySelector(".karte-titel").textContent = mangel.titel;
    karte.querySelector(".karte-info").textContent =
      [mangel.raum, datumDeutsch(mangel.datum)].filter(Boolean).join(" · ");

    if (mangel.fotos?.length > 0) {
      const bild = karte.querySelector(".karte-bild");
      bild.src = bildAdresse(mangel.fotos[0]);
      bild.hidden = false;
    }

    const status = karte.querySelector(".status");
    status.textContent = STATUS[mangel.status];
    status.dataset.status = mangel.status; // bestimmt die Farbe, siehe style.css

    karte.querySelector("button").addEventListener("click", () => oeffneMangel(mangel));
    return karte;
  });

  document.getElementById("mangel-liste").replaceChildren(...karten);
  document.getElementById("mangel-liste").hidden = karten.length === 0;
  document.getElementById("mangel-leer").hidden = karten.length > 0;
}

// ---------- Formular ----------

// Eine Momentaufnahme des Formulars als Text, zum Vergleichen
function mangelStand() {
  return JSON.stringify([leseFormular(mangelFormular), formularFotos.map((foto) => foto.id)]);
}

// Ohne Angabe wird ein neuer Mangel angelegt, sonst der übergebene bearbeitet
function oeffneMangel(mangel) {
  const neu = !mangel;

  offenerMangel = mangel ?? {
    id: neueId(), // eindeutige Nummer, wichtig für Stufe 3
    titel: "",
    raum: "",
    datum: heute(),
    status: "offen",
    beschreibung: "",
    fotos: [],
    erstellt: new Date().toISOString(),
  };

  for (const feld of ["titel", "raum", "datum", "status", "beschreibung"]) {
    mangelFormular.elements[feld].value = offenerMangel[feld];
  }
  setzeFormularFotos(mangelFormular, offenerMangel.fotos ?? []);
  zeigeEintraegeZumMangel(); // steht in chronik.js

  document.getElementById("mangel-ueberschrift").textContent = neu ? "Neuer Mangel" : "Mangel bearbeiten";
  document.getElementById("mangel-loeschen").hidden = neu;

  standBeimOeffnen = mangelStand();
  mangelDialog.showModal();
  mangelDialog.scrollTop = 0;
  if (neu) mangelFormular.elements.titel.focus();
}

async function schliesseMangel() {
  const geaendert = fotosInArbeit > 0 || mangelStand() !== standBeimOeffnen;
  if (geaendert && !(await frageVerwerfen())) return;
  mangelDialog.close();
}

async function speichereMangel(ereignis) {
  ereignis.preventDefault(); // sonst würde der Browser die Seite neu laden

  const mangel = {
    ...offenerMangel,
    ...leseFormular(mangelFormular),
    fotos: formularFotos,
    geaendert: new Date().toISOString(),
  };
  try {
    await speichere("maengel", mangel);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Mangel konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return; // Formular bleibt offen, damit nichts verloren geht
  }

  mangelDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
}

async function loescheMangel() {
  const mitFotos = offenerMangel.fotos?.length > 0 ? " mit allen Fotos" : "";
  const mitChronik = alleEintraege.some((eintrag) => eintrag.mangelId === offenerMangel.id)
    ? " Die Einträge in der Chronik bleiben erhalten."
    : "";
  const sicher = await frage("Mangel löschen?", `„${offenerMangel.titel}“ wird${mitFotos} endgültig gelöscht.${mitChronik}`, "Löschen");
  if (!sicher) return;

  try {
    await loesche("maengel", offenerMangel.id);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Mangel konnte nicht gelöscht werden.");
    return;
  }

  mangelDialog.close();
  await aktualisiere();
  zeigeMeldung("Gelöscht");
}

// ---------- Knöpfe verbinden ----------

document.getElementById("mangel-neu").addEventListener("click", () => oeffneMangel());
document.getElementById("mangel-abbrechen").addEventListener("click", schliesseMangel);
document.getElementById("mangel-loeschen").addEventListener("click", loescheMangel);
mangelFormular.addEventListener("submit", speichereMangel);

// Escape-Taste oder Zurück-Geste: erst nachfragen, dann schließen
mangelDialog.addEventListener("cancel", (ereignis) => {
  if (ereignis.target !== mangelDialog) return; // nur die Kamera oder Fotoauswahl wurde abgebrochen
  ereignis.preventDefault();
  schliesseMangel();
});
