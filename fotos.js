// ---------- Fotos ----------
// Handyfotos sind oft mehrere Megabyte groß. Wir speichern eine kleinere Kopie:
// scharf genug für einen Nachweis, aber klein genug für Speicher und Backup.

const MAX_KANTE = 1600; // längste Seite in Pixeln
const QUALITAET = 0.8; // 1 = beste Qualität, größte Datei

async function verkleinere(datei, maxKante = MAX_KANTE) {
  const adresse = URL.createObjectURL(datei);
  try {
    const bild = new Image();
    bild.src = adresse;
    await bild.decode(); // wartet, bis das Bild gelesen ist, sonst Fehler

    const faktor = Math.min(1, maxKante / Math.max(bild.naturalWidth, bild.naturalHeight));
    const leinwand = document.createElement("canvas");
    leinwand.width = Math.round(bild.naturalWidth * faktor);
    leinwand.height = Math.round(bild.naturalHeight * faktor);

    const stift = leinwand.getContext("2d");
    stift.fillStyle = "#ffffff"; // JPEG kennt keine Transparenz
    stift.fillRect(0, 0, leinwand.width, leinwand.height);
    stift.drawImage(bild, 0, 0, leinwand.width, leinwand.height);

    const kopie = await new Promise((fertig) => leinwand.toBlob(fertig, "image/jpeg", QUALITAET));
    if (!kopie) throw new Error("Bild konnte nicht umgewandelt werden");
    return kopie;
  } finally {
    URL.revokeObjectURL(adresse);
  }
}

// Gibt jedem gespeicherten Foto eine Adresse, die ein <img> anzeigen kann
const bildAdressen = new Map();

function bildAdresse(foto) {
  if (!bildAdressen.has(foto.id)) {
    bildAdressen.set(foto.id, URL.createObjectURL(foto.bild));
  }
  return bildAdressen.get(foto.id);
}

// ---------- Fotos im Formular ----------
// Funktioniert mit jedem Formular, in dem es Elemente mit den Klassen
// "foto-vorschau", "foto-status" und "foto-eingabe" gibt (Mangel und Zählerstand).

const fotoDialog = document.getElementById("foto-dialog");

let fotoFormular; // das Formular, das gerade offen ist
let formularFotos = []; // die Fotos darin
let fotosInArbeit = 0; // größer als 0, solange noch verkleinert wird
let gezeigtesFoto; // das Foto in der großen Ansicht

function setzeFormularFotos(formular, fotos) {
  fotoFormular = formular;
  formularFotos = [...fotos];
  setzeFotoStatus("");
  zeigeFormularFotos();
}

function setzeFotoStatus(text) {
  fotoFormular.querySelector(".foto-status").textContent = text;
}

function zeigeFormularFotos() {
  const vorschau = formularFotos.map((foto, nummer) => {
    const knopf = document.createElement("button");
    knopf.type = "button";
    knopf.setAttribute("aria-label", `Foto ${nummer + 1} ansehen`);
    knopf.addEventListener("click", () => oeffneFoto(foto));

    const bild = document.createElement("img");
    bild.src = bildAdresse(foto);
    bild.alt = "";
    knopf.append(bild);
    return knopf;
  });

  fotoFormular.querySelector(".foto-vorschau").replaceChildren(...vorschau);
  fotoFormular.querySelector(".foto-vorschau").hidden = vorschau.length === 0;

  // Erst speichern lassen, wenn alle Fotos fertig sind
  fotoFormular.querySelector("[type=submit]").disabled = fotosInArbeit > 0;
}

async function fuegeFotosHinzu(ereignis) {
  const dateien = [...ereignis.target.files];
  ereignis.target.value = ""; // damit man dasselbe Foto noch einmal wählen kann
  if (dateien.length === 0) return;

  const ziel = formularFotos; // merken, falls inzwischen etwas anderes geöffnet wird
  let fehlgeschlagen = 0;

  fotosInArbeit++;
  setzeFotoStatus(dateien.length === 1 ? "Foto wird verkleinert …" : "Fotos werden verkleinert …");
  zeigeFormularFotos();

  for (const datei of dateien) {
    try {
      ziel.push({
        id: neueId(),
        bild: await verkleinere(datei),
        hinzugefuegt: new Date().toISOString(),
      });
    } catch (fehler) {
      console.warn("Foto nicht lesbar:", fehler);
      fehlgeschlagen++;
    }
    zeigeFormularFotos();
  }

  fotosInArbeit--;
  zeigeFormularFotos();

  if (ziel !== formularFotos) return;
  if (fehlgeschlagen === 0) {
    setzeFotoStatus("");
  } else {
    const anzahl = fehlgeschlagen === 1 ? "Ein Foto konnte" : `${fehlgeschlagen} Fotos konnten`;
    setzeFotoStatus(`${anzahl} nicht gelesen werden. Am besten klappt es mit JPEG oder PNG.`);
  }
}

// ---------- Große Ansicht ----------

function oeffneFoto(foto) {
  gezeigtesFoto = foto;
  document.getElementById("foto-gross").src = bildAdresse(foto);
  fotoDialog.showModal();
}

async function entferneFoto() {
  const sicher = await frage("Foto entfernen?", "Sobald du speicherst, ist es endgültig weg.", "Entfernen");
  if (!sicher) return;

  formularFotos.splice(formularFotos.indexOf(gezeigtesFoto), 1);
  fotoDialog.close();
  zeigeFormularFotos();
}

// ---------- Knöpfe verbinden ----------

for (const eingabe of document.querySelectorAll(".foto-eingabe")) {
  eingabe.addEventListener("change", fuegeFotosHinzu);
}
document.getElementById("foto-schliessen").addEventListener("click", () => fotoDialog.close());
document.getElementById("foto-entfernen").addEventListener("click", entferneFoto);
