// ---------- Zähler ----------
// Ein Zähler hat viele Stände. Jeder Stand merkt sich in "zaehlerId", zu welchem
// Zähler er gehört.
//
// Stände werden wie Geld ohne Komma gespeichert, hier in Tausendsteln:
// 123,456 m³ sind 123456. Mehr als drei Nachkommastellen zeigt kein üblicher Zähler.

// "heizt" heißt: Im Winter wird viel mehr verbraucht, das beachtet die Hochrechnung
const ZAEHLERARTEN = {
  strom: { name: "Strom", einheit: "kWh" },
  heizung: { name: "Heizung", einheit: "kWh", heizt: true },
  gas: { name: "Gas zum Heizen", einheit: "m³", heizt: true },
  kochgas: { name: "Gas zum Kochen", einheit: "m³" },
  kaltwasser: { name: "Kaltwasser", einheit: "m³" },
  warmwasser: { name: "Warmwasser", einheit: "m³" },
};
const EINHEITEN = ["kWh", "MWh", "m³", "Einheiten"]; // "Einheiten" zeigen Heizkostenverteiler

const zaehlerDialog = document.getElementById("zaehler-dialog");
const zaehlerFormular = document.getElementById("zaehler-formular");
const standDialog = document.getElementById("stand-dialog");
const standFormular = document.getElementById("stand-formular");

let offenerZaehler; // der Zähler, der gerade im Formular steht
let zaehlerVorher; // damit wir merken, ob etwas geändert wurde
let offenerStand;
let standVorher;

// ---------- Zahlen ----------

// Macht aus "1234,5" die Zahl 1234500. Ergibt null, wenn es kein Zählerstand ist.
// "12.345" lehnen wir ab: Das könnte 12345 heißen oder 12,345.
function leseZahl(text) {
  const zahl = text.replace(/\s/g, "");
  if (!/^\d{1,8}([.,]\d{1,3})?$/.test(zahl) || /\.\d{3}$/.test(zahl)) return null;
  return Math.round(Number(zahl.replace(",", ".")) * 1000);
}

// 1234500 wird zu "1.234,5 kWh"
function mitEinheit(wert, zaehler) {
  return `${(wert / 1000).toLocaleString("de-DE", { maximumFractionDigits: 3 })}\u00a0${zaehler.einheit}`;
}

// ---------- Zähler und ihre Stände ----------

function nameVomZaehler(zaehler) {
  return [ZAEHLERARTEN[zaehler.art].name, zaehler.ort].filter(Boolean).join(" · ");
}

// Alle Stände eines Zählers, der älteste zuerst
function staendeVon(zaehler) {
  return alleStaende
    .filter((stand) => stand.zaehlerId === zaehler.id)
    .sort((a, b) => a.datum.localeCompare(b.datum));
}

// Was zwischen zwei Ständen verbraucht wurde. Ist der spätere Stand niedriger, wurde der
// Zähler getauscht oder zurückgesetzt. Dann wissen wir es nicht, und es kommt null heraus.
function verbrauchZwischen(frueher, spaeter) {
  return spaeter.wert >= frueher.wert ? spaeter.wert - frueher.wert : null;
}

// Ein Satz zum Verbrauch, z. B. "45 kWh seit 01.12.2026"
function verbrauchAlsText(frueher, spaeter, zaehler) {
  if (!frueher) return "Erster Stand";
  const verbrauch = verbrauchZwischen(frueher, spaeter);
  if (verbrauch === null) return "Zähler hat neu begonnen";
  return `${mitEinheit(verbrauch, zaehler)} seit ${datumDeutsch(frueher.datum)}`;
}

// ---------- Liste ----------

function baueZaehlerKarte(zaehler) {
  const karte = document.getElementById("zaehler-vorlage").content.cloneNode(true);
  const staende = staendeVon(zaehler);
  const letzter = staende.at(-1); // fehlt, wenn es noch keinen Stand gibt
  const frueher = staende.at(-2);
  const name = nameVomZaehler(zaehler);

  karte.querySelector(".karte-titel").textContent = name;
  karte.querySelector(".stand-betrag").textContent = letzter ? mitEinheit(letzter.wert, zaehler) : "Noch kein Stand";
  karte.querySelector(".karte-info").textContent = letzter
    ? `Abgelesen am ${datumDeutsch(letzter.datum)}. ${verbrauchAlsText(frueher, letzter, zaehler)}.`
    : "Lies den Zähler ab und trage den ersten Stand ein.";

  const details = karte.querySelector(".text-knopf");
  details.setAttribute("aria-label", `Details zu ${name}`);
  details.addEventListener("click", () => oeffneZaehler(zaehler));

  const eintragen = karte.querySelector(".knopf");
  eintragen.setAttribute("aria-label", `Stand eintragen für ${name}`);
  eintragen.addEventListener("click", () => oeffneStand(zaehler));
  return karte;
}

// Sortiert nach Art (wie oben in ZAEHLERARTEN), dann nach Ort
function zaehlerReihenfolge(a, b) {
  const arten = Object.keys(ZAEHLERARTEN);
  return (
    arten.indexOf(a.art) - arten.indexOf(b.art) ||
    a.ort.localeCompare(b.ort) ||
    a.erstellt.localeCompare(b.erstellt)
  );
}

function zeigeZaehler() {
  const karten = alleZaehler.map(baueZaehlerKarte);

  document.getElementById("zaehler-liste").replaceChildren(...karten);
  document.getElementById("zaehler-liste").hidden = karten.length === 0;
  document.getElementById("zaehler-leer").hidden = karten.length > 0;
}

// ---------- Formular für einen Zähler ----------

// In den Details eines Zählers: alle seine Stände, der neueste zuerst
function zeigeStaendeZumZaehler() {
  const staende = staendeVon(offenerZaehler);
  const knoepfe = staende.map((stand, stelle) => {
    const zusatz = document.createElement("span");
    zusatz.className = "hinweis";
    zusatz.textContent = verbrauchAlsText(staende[stelle - 1], stand, offenerZaehler) +
      (stand.fotos.length > 0 ? ", mit Foto" : "");

    const knopf = document.createElement("button");
    knopf.type = "button";
    knopf.append(`${datumDeutsch(stand.datum)} · ${mitEinheit(stand.wert, offenerZaehler)}`, zusatz);
    knopf.addEventListener("click", () => oeffneStand(offenerZaehler, stand));
    return knopf;
  });

  document.getElementById("zaehler-staende-liste").replaceChildren(...knoepfe.reverse());
  document.getElementById("zaehler-staende").hidden = knoepfe.length === 0;
}

// Ohne Angabe wird ein neuer Zähler angelegt, sonst der übergebene bearbeitet
function oeffneZaehler(zaehler) {
  const neu = !zaehler;

  offenerZaehler = zaehler ?? {
    id: neueId(),
    art: "strom",
    ort: "",
    nummer: "",
    einheit: ZAEHLERARTEN.strom.einheit,
    erstellt: new Date().toISOString(),
  };

  for (const feld of ["art", "ort", "nummer", "einheit"]) {
    zaehlerFormular.elements[feld].value = offenerZaehler[feld];
  }
  zeigeStaendeZumZaehler();

  document.getElementById("zaehler-ueberschrift").textContent = neu ? "Neuer Zähler" : "Zähler bearbeiten";
  document.getElementById("zaehler-loeschen").hidden = neu;

  zaehlerVorher = JSON.stringify(leseFormular(zaehlerFormular));
  zaehlerDialog.showModal();
  zaehlerDialog.scrollTop = 0;
}

async function schliesseZaehler() {
  const geaendert = JSON.stringify(leseFormular(zaehlerFormular)) !== zaehlerVorher;
  if (geaendert && !(await frageVerwerfen())) return;
  zaehlerDialog.close();
}

async function speichereZaehler(ereignis) {
  ereignis.preventDefault();

  const zaehler = { ...offenerZaehler, ...leseFormular(zaehlerFormular), geaendert: new Date().toISOString() };
  try {
    await speichere("zaehler", zaehler);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Zähler konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  zaehlerDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
}

async function loescheZaehler() {
  const staende = staendeVon(offenerZaehler);
  const mitStaenden =
    staende.length === 0 ? "" : staende.length === 1 ? " mit seinem Stand" : ` mit allen ${staende.length} Ständen`;
  const sicher = await frage(
    "Zähler löschen?",
    `„${nameVomZaehler(offenerZaehler)}“ wird${mitStaenden} endgültig gelöscht.`,
    "Löschen"
  );
  if (!sicher) return;

  try {
    await loescheMehrere({ zaehler: [offenerZaehler.id], staende: staende.map((stand) => stand.id) });
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Zähler konnte nicht gelöscht werden.");
    return;
  }

  zaehlerDialog.close();
  await aktualisiere();
  zeigeMeldung("Gelöscht");
}

// ---------- Formular für einen Stand ----------

let zaehlerZumStand; // zu welchem Zähler der offene Stand gehört

// Die Stände direkt vor und nach dem eingegebenen Datum
function nachbarStaende(datum) {
  const uebrige = staendeVon(zaehlerZumStand).filter((stand) => stand.id !== offenerStand.id);
  return {
    vorher: uebrige.filter((stand) => stand.datum < datum).at(-1),
    nachher: uebrige.find((stand) => stand.datum > datum),
    amSelbenTag: uebrige.some((stand) => stand.datum === datum),
  };
}

// Prüft die Eingaben und zeigt gleich den Verbrauch, damit Tippfehler auffallen
function pruefeStand() {
  const { wert, datum } = standFormular.elements;
  const zahl = leseZahl(wert.value);
  const { vorher, amSelbenTag } = nachbarStaende(datum.value);

  if (zahl !== null) wert.setCustomValidity("");
  else if (wert.value.trim() === "") wert.setCustomValidity("Bitte den Stand eingeben, z. B. 1234,5");
  else wert.setCustomValidity("Bitte ohne Tausenderpunkt eingeben, Nachkommastellen mit Komma, z. B. 1234,5");
  datum.setCustomValidity(amSelbenTag ? "Für diesen Tag gibt es schon einen Stand. Du findest ihn unter „Details“." : "");

  let hinweis = "";
  if (zahl !== null && vorher) {
    hinweis = zahl < vorher.wert
      ? `Niedriger als am ${datumDeutsch(vorher.datum)}, da waren es ${mitEinheit(vorher.wert, zaehlerZumStand)}.`
      : `${verbrauchAlsText(vorher, { wert: zahl }, zaehlerZumStand)}.`;
  }
  document.getElementById("stand-verbrauch").textContent = hinweis;
}

// Eine Momentaufnahme des Formulars als Text, zum Vergleichen
function standAlsText() {
  return JSON.stringify([leseFormular(standFormular), formularFotos.map((foto) => foto.id)]);
}

// Ohne Stand wird ein neuer angelegt, sonst der übergebene bearbeitet
function oeffneStand(zaehler, stand) {
  const neu = !stand;
  zaehlerZumStand = zaehler;

  offenerStand = stand ?? {
    id: neueId(),
    zaehlerId: zaehler.id,
    datum: heute(),
    wert: null,
    fotos: [],
    erstellt: new Date().toISOString(),
  };

  const { wert, datum } = standFormular.elements;
  wert.value = neu ? "" : String(offenerStand.wert / 1000).replace(".", ",");
  datum.value = offenerStand.datum;
  datum.max = heute(); // in der Zukunft kann man nichts ablesen
  setzeFormularFotos(standFormular, offenerStand.fotos);
  pruefeStand();

  document.getElementById("stand-ueberschrift").textContent = neu ? "Neuer Stand" : "Stand bearbeiten";
  document.getElementById("stand-zaehler").textContent =
    nameVomZaehler(zaehler) + (zaehler.nummer ? `, Nr. ${zaehler.nummer}` : "");
  document.getElementById("stand-einheit").textContent = zaehler.einheit;
  document.getElementById("stand-loeschen").hidden = neu;

  standVorher = standAlsText();
  standDialog.showModal();
  standDialog.scrollTop = 0;
}

async function schliesseStand() {
  const geaendert = fotosInArbeit > 0 || standAlsText() !== standVorher;
  if (geaendert && !(await frageVerwerfen())) return;
  standDialog.close();
}

// Ein Zähler läuft nur vorwärts. Passt der Stand nicht dazu, fragen wir lieber nach.
async function standIstPlausibel(wert, datum) {
  const { vorher, nachher } = nachbarStaende(datum);
  const zuNiedrig = vorher && wert < vorher.wert;
  const zuHoch = nachher && wert > nachher.wert;
  if (!zuNiedrig && !zuHoch) return true;

  const nachbar = zuNiedrig ? vorher : nachher;
  return frage(
    zuNiedrig ? "Niedriger als vorher?" : "Höher als danach?",
    `Am ${datumDeutsch(nachbar.datum)} waren es ${mitEinheit(nachbar.wert, zaehlerZumStand)}. ` +
      "Das passt nur, wenn der Zähler dazwischen getauscht oder zurückgesetzt wurde.",
    "Trotzdem speichern", "Weiter bearbeiten", false
  );
}

async function speichereStand(ereignis) {
  ereignis.preventDefault();

  const { datum, ...eingabe } = leseFormular(standFormular);
  const wert = leseZahl(eingabe.wert);
  if (!(await standIstPlausibel(wert, datum))) return;

  try {
    await speichere("staende", { ...offenerStand, datum, wert, fotos: formularFotos, geaendert: new Date().toISOString() });
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Stand konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  standDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
}

async function loescheStand() {
  const mitFotos = offenerStand.fotos.length > 0 ? " mit Foto" : "";
  const sicher = await frage(
    "Stand löschen?",
    `Der Stand vom ${datumDeutsch(offenerStand.datum)} wird${mitFotos} endgültig gelöscht.`,
    "Löschen"
  );
  if (!sicher) return;

  try {
    await loesche("staende", offenerStand.id);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Stand konnte nicht gelöscht werden.");
    return;
  }

  standDialog.close();
  await aktualisiere();
  zeigeMeldung("Gelöscht");
}

// ---------- Knöpfe verbinden ----------

zaehlerFormular.elements.einheit.append(...EINHEITEN.map((einheit) => new Option(einheit, einheit)));

document.getElementById("zaehler-neu").addEventListener("click", () => oeffneZaehler());
document.getElementById("zaehler-abbrechen").addEventListener("click", schliesseZaehler);
document.getElementById("zaehler-loeschen").addEventListener("click", loescheZaehler);
zaehlerFormular.addEventListener("submit", speichereZaehler);
zaehlerFormular.addEventListener("change", (ereignis) => {
  // Zur Art die übliche Einheit vorschlagen
  if (ereignis.target.name === "art") {
    zaehlerFormular.elements.einheit.value = ZAEHLERARTEN[ereignis.target.value].einheit;
  }
});
zaehlerDialog.addEventListener("cancel", (ereignis) => {
  ereignis.preventDefault();
  schliesseZaehler();
});

document.getElementById("stand-abbrechen").addEventListener("click", schliesseStand);
document.getElementById("stand-loeschen").addEventListener("click", loescheStand);
standFormular.addEventListener("input", pruefeStand);
standFormular.addEventListener("submit", speichereStand);
standDialog.addEventListener("cancel", (ereignis) => {
  if (ereignis.target !== standDialog) return; // nur die Kamera oder Fotoauswahl wurde abgebrochen
  ereignis.preventDefault();
  schliesseStand();
});
