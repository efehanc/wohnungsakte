// ---------- Monatliche Miete ----------
// Die Miete wird einmal eingerichtet. Bei jedem Start schaut die App nach, für welche
// Monate noch ein Posten fehlt, und legt ihn an. "naechster" merkt sich, welcher Monat
// als Nächstes dran ist, z. B. "2027-02". So kommt keiner doppelt, auch wenn man einen löscht.

const VORLAUF = 14; // so viele Tage vor der Fälligkeit taucht die Miete schon auf

const mieteDialog = document.getElementById("miete-dialog");
const mieteFormular = document.getElementById("miete-formular");

let mieteBeimOeffnen; // damit wir merken, ob etwas geändert wurde

// ---------- Monate ----------

// Verschiebt einen Monat: ("2026-12", 1) ergibt "2027-01"
function monatPlus(jahrMonat, anzahl) {
  const [jahr, nummer] = jahrMonat.split("-").map(Number);
  const gezaehlt = jahr * 12 + (nummer - 1) + anzahl;
  return `${Math.floor(gezaehlt / 12)}-${String((gezaehlt % 12) + 1).padStart(2, "0")}`;
}

// Wie viele Monate dazwischen liegen: ("2026-12", "2027-02") ergibt 2
function monateZwischen(von, bis) {
  const [jahrVon, monatVon] = von.split("-").map(Number);
  const [jahrBis, monatBis] = bis.split("-").map(Number);
  return (jahrBis - jahrVon) * 12 + monatBis - monatVon;
}

function mieteFaelligAm(jahrMonat, tag) {
  return `${jahrMonat}-${String(tag).padStart(2, "0")}`;
}

function inTagen(tage) {
  const datum = new Date();
  datum.setDate(datum.getDate() + tage);
  return datum.toLocaleDateString("sv-SE");
}

// ---------- Posten anlegen ----------

// Beim Einlesen eines Backups gewinnt der Posten, der zuletzt geändert wurde. Damit eine
// automatisch angelegte Miete nie eine von Hand geänderte verdrängt, steht bei "geaendert"
// kein Datum, sondern "" (offen) oder "0" (pauschal bezahlt). Beides gilt als älter.

// Ergibt die Posten, die jetzt dran sind, und den Monat, mit dem es später weitergeht.
// Bei "schonBezahlt" gelten alle Mieten bis heute als pünktlich bezahlt.
function baueMieten({ betrag, tag, naechster }, schonBezahlt = false) {
  const posten = [];
  for (; mieteFaelligAm(naechster, tag) <= inTagen(VORLAUF); naechster = monatPlus(naechster, 1)) {
    const faellig = mieteFaelligAm(naechster, tag);
    const bezahlt = schonBezahlt && faellig <= heute();
    posten.push({
      id: `miete-${naechster}`, // feste Nummer, damit es jeden Monat nur einmal gibt
      art: "miete",
      titel: monat(faellig),
      betrag,
      minderung: 0,
      mangelId: "",
      faellig,
      zahlungen: bezahlt ? [{ id: neueId(), datum: faellig, betrag }] : [],
      erstellt: new Date().toISOString(),
      geaendert: bezahlt ? "0" : "", // siehe oben
    });
  }
  return { posten, naechster };
}

async function speichereMitMieten(miete, schonBezahlt) {
  const { posten, naechster } = baueMieten(miete, schonBezahlt);
  const vorhanden = new Set((await ladeAlle("posten")).map((einer) => einer.id));
  await speichereMehrere({
    posten: posten.filter((einer) => !vorhanden.has(einer.id)), // nie etwas überschreiben
    einstellungen: [{ ...miete, naechster }],
  });
}

// Läuft bei jedem Laden der Daten, siehe aktualisiere() in app.js
async function legeFaelligeMietenAn() {
  const miete = await ladeEinstellung("miete");
  if (!miete || baueMieten(miete).posten.length === 0) return;
  try {
    await speichereMitMieten(miete);
  } catch (fehler) {
    console.error(fehler); // z. B. Speicher voll: die App soll trotzdem starten, beim nächsten Mal klappt es
  }
}

// ---------- Formular ----------

for (let tag = 1; tag <= 28; tag++) mieteFormular.elements.tag.append(new Option(`${tag}.`, tag));

function pruefeMiete() {
  const { betrag, tag, ab } = mieteFormular.elements;
  const cent = leseBetrag(betrag.value);
  betrag.setCustomValidity(cent > 0 ? "" : "Bitte einen Betrag eingeben, z. B. 900,00");
  pruefeAufteilung("miete", mieteFormular, cent); // steht in wg.js

  // Nur fragen, wenn mindestens eine Miete schon fällig war
  zeigeFeld("miete-bezahlt", !monatsmiete && mieteFaelligAm(ab.value, tag.value) <= heute());
}

function oeffneMiete() {
  const neu = !monatsmiete;
  const dieserMonat = heute().slice(0, 7);
  const { betrag, tag, ab, bezahlt } = mieteFormular.elements;

  betrag.value = neu ? "" : alsEingabe(monatsmiete.betrag);
  tag.value = monatsmiete?.tag ?? 3;
  bezahlt.value = "";

  // Vom nächsten Monat bis zwei Jahre zurück
  ab.replaceChildren();
  for (let i = 1; i >= -24; i--) {
    const wert = monatPlus(dieserMonat, i);
    ab.append(new Option(monat(wert + "-01"), wert));
  }
  ab.value = dieserMonat;
  zeigeFeld("miete-ab", neu);
  zeigeFeld("miete-aufteilung", Boolean(wgKonto)); // zählt nur für das WG-Konto
  fuelleAufteilung("miete", mieteFormular, monatsmiete);
  pruefeMiete();

  document.getElementById("miete-hinweis").textContent = neu
    ? "Die App legt jeden Monat einen offenen Posten an, zwei Wochen vor der Fälligkeit."
    : `Änderungen gelten ab der Miete für ${monat(monatsmiete.naechster + "-01")}. Schon angelegte Posten änderst du einzeln.`;
  document.getElementById("miete-beenden").hidden = neu;

  mieteBeimOeffnen = JSON.stringify(leseFormular(mieteFormular));
  mieteDialog.showModal();
  mieteDialog.scrollTop = 0;
}

async function schliesseMiete() {
  const geaendert = JSON.stringify(leseFormular(mieteFormular)) !== mieteBeimOeffnen;
  if (geaendert && !(await frageVerwerfen())) return;
  mieteDialog.close();
}

async function speichereMiete(ereignis) {
  ereignis.preventDefault();

  const daten = leseFormular(mieteFormular);
  const { betrag, tag, ab, bezahlt } = daten;
  const jetzt = new Date().toISOString();
  const miete = {
    id: "miete",
    naechster: ab,
    aufteilung: "halb",
    anteilA: 0,
    erstellt: jetzt,
    ...monatsmiete, // gibt es schon eine, bleiben ihr Monat, ihre Aufteilung und ihr Anlegedatum
    ...(wgKonto && leseAufteilung(daten)),
    betrag: leseBetrag(betrag),
    tag: Number(tag),
    geaendert: jetzt,
  };

  try {
    await speichereMitMieten(miete, bezahlt === "ja");
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Die Miete konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  mieteDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
}

async function beendeMiete() {
  const sicher = await frage(
    "Monatliche Miete beenden?",
    "Es kommen keine neuen Mieten mehr dazu. Alle schon angelegten Posten bleiben erhalten.",
    "Beenden"
  );
  if (!sicher) return;

  try {
    await loesche("einstellungen", "miete");
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Die monatliche Miete konnte nicht beendet werden.");
    return;
  }

  mieteDialog.close();
  await aktualisiere();
  zeigeMeldung("Beendet");
}

// ---------- Knöpfe verbinden ----------

document.getElementById("miete-neu").addEventListener("click", oeffneMiete);
document.getElementById("miete-oeffnen").addEventListener("click", oeffneMiete);
document.getElementById("miete-abbrechen").addEventListener("click", schliesseMiete);
document.getElementById("miete-beenden").addEventListener("click", beendeMiete);
mieteFormular.addEventListener("input", pruefeMiete);
mieteFormular.addEventListener("submit", speichereMiete);
mieteDialog.addEventListener("cancel", (ereignis) => {
  ereignis.preventDefault();
  schliesseMiete();
});
