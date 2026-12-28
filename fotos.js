// ---------- Fotos ----------
// Handyfotos sind oft mehrere Megabyte groß. Wir speichern eine kleinere Kopie:
// scharf genug für einen Nachweis, aber klein genug für Speicher und Backup.

const MAX_KANTE = 1600; // längste Seite in Pixeln
const QUALITAET = 0.8; // 1 = beste Qualität, größte Datei

async function verkleinere(datei) {
  const adresse = URL.createObjectURL(datei);
  try {
    const bild = new Image();
    bild.src = adresse;
    await bild.decode(); // wartet, bis das Bild gelesen ist, sonst Fehler

    const faktor = Math.min(1, MAX_KANTE / Math.max(bild.naturalWidth, bild.naturalHeight));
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

const fotoDialog = document.getElementById("foto-dialog");
const fotoStatus = document.getElementById("foto-status");

let formularFotos = []; // die Fotos des Mangels, der gerade offen ist
let fotosInArbeit = 0; // größer als 0, solange noch verkleinert wird
let gezeigtesFoto; // das Foto in der großen Ansicht

function setzeFormularFotos(fotos) {
  formularFotos = [...fotos];
  fotoStatus.textContent = "";
  zeigeFormularFotos();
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

  document.getElementById("foto-vorschau").replaceChildren(...vorschau);
  document.getElementById("foto-vorschau").hidden = vorschau.length === 0;

  // Erst speichern lassen, wenn alle Fotos fertig sind
  document.getElementById("mangel-speichern").disabled = fotosInArbeit > 0;
}

async function fuegeFotosHinzu(ereignis) {
  const dateien = [...ereignis.target.files];
  ereignis.target.value = ""; // damit man dasselbe Foto noch einmal wählen kann
  if (dateien.length === 0) return;

  const ziel = formularFotos; // merken, falls inzwischen ein anderer Mangel geöffnet wird
  let fehlgeschlagen = 0;

  fotosInArbeit++;
  fotoStatus.textContent = dateien.length === 1 ? "Foto wird verkleinert …" : "Fotos werden verkleinert …";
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
    fotoStatus.textContent = "";
  } else {
    const anzahl = fehlgeschlagen === 1 ? "Ein Foto konnte" : `${fehlgeschlagen} Fotos konnten`;
    fotoStatus.textContent = `${anzahl} nicht gelesen werden. Am besten klappt es mit JPEG oder PNG.`;
  }
}

// ---------- Große Ansicht ----------

function oeffneFoto(foto) {
  gezeigtesFoto = foto;
  document.getElementById("foto-gross").src = bildAdresse(foto);
  fotoDialog.showModal();
}

async function entferneFoto() {
  const sicher = await frage("Foto entfernen?", "Sobald du den Mangel speicherst, ist es endgültig weg.", "Entfernen");
  if (!sicher) return;

  formularFotos.splice(formularFotos.indexOf(gezeigtesFoto), 1);
  fotoDialog.close();
  zeigeFormularFotos();
}

// ---------- Knöpfe verbinden ----------

document.getElementById("foto-aufnehmen").addEventListener("change", fuegeFotosHinzu);
document.getElementById("foto-auswaehlen").addEventListener("change", fuegeFotosHinzu);
document.getElementById("foto-schliessen").addEventListener("click", () => fotoDialog.close());
document.getElementById("foto-entfernen").addEventListener("click", entferneFoto);
