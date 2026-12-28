// ---------- Hochrechnung ----------
// Eine "Abrechnung" ist eine Rechnung, die einmal im Jahr kommt, z. B. Strom oder
// Nebenkosten. Die App schätzt, ob die Abschläge dafür reichen:
//
//   Kosten im Jahr = feste Kosten + Verbrauch im Jahr × Preis
//   Ergebnis       = Kosten im Jahr − 12 Abschläge
//
// Abschlag und feste Kosten sind in Cent gespeichert. Preise sind in Tausendstel Cent
// gespeichert, weil z. B. 32,455 Cent je kWh vorkommen.

const MINDESTTAGE = 14; // darunter wäre die Schätzung nur Raten

// Wie viel Tausendstel der Heizwärme eines Jahres auf jeden Monat fallen, Januar zuerst.
// Das sind die "Gradtagszahlen", mit denen auch Heizkosten bei einem Umzug aufgeteilt werden.
const HEIZMONATE = [170, 150, 130, 80, 40, 40 / 3, 40 / 3, 40 / 3, 30, 80, 120, 160];

const abrechnungDialog = document.getElementById("abrechnung-dialog");
const abrechnungFormular = document.getElementById("abrechnung-formular");

let offeneAbrechnung; // die Abrechnung, die gerade im Formular steht
let abrechnungVorher; // damit wir merken, ob etwas geändert wurde

// ---------- Verbrauch aufs Jahr hochrechnen ----------

const EIN_TAG = 24 * 60 * 60 * 1000; // in Millisekunden

function alsZeit(datum) {
  return Date.parse(datum + "T00:00:00Z"); // Weltzeit, damit die Sommerzeit nicht stört
}

function tageZwischen(von, bis) {
  return Math.round((alsZeit(bis) - alsZeit(von)) / EIN_TAG);
}

// Welcher Teil eines Jahresverbrauchs üblicherweise in diese Zeit fällt, z. B. 0.16 für
// den Dezember beim Heizen. Bei allem anderen zählt jeder Tag gleich.
function jahresanteil(von, bis, heizt) {
  if (!heizt) return tageZwischen(von, bis) / 365;

  let anteil = 0;
  for (let zeit = alsZeit(von); zeit < alsZeit(bis); zeit += EIN_TAG) {
    const tag = new Date(zeit);
    const tageImMonat = new Date(Date.UTC(tag.getUTCFullYear(), tag.getUTCMonth() + 1, 0)).getUTCDate();
    anteil += HEIZMONATE[tag.getUTCMonth()] / 1000 / tageImMonat;
  }
  return anteil;
}

// Nimmt etwa das letzte Jahr: ab dem letzten Stand, der mindestens ein Jahr vor dem
// neuesten liegt. Gibt es keinen so alten, zählen alle Stände.
function staendeFuerSchaetzung(zaehler) {
  const staende = staendeVon(zaehler);
  if (staende.length === 0) return staende;
  const [jahr, ...rest] = staende.at(-1).datum.split("-");
  const vorEinemJahr = [Number(jahr) - 1, ...rest].join("-");
  const start = staende.findLastIndex((stand) => stand.datum <= vorEinemJahr);
  return staende.slice(Math.max(start, 0));
}

// Ergibt { proJahr, tage } oder, wenn es noch nicht geht, { grund }
function schaetzeVerbrauch(zaehler) {
  const { heizt } = ZAEHLERARTEN[zaehler.art];
  const staende = staendeFuerSchaetzung(zaehler);
  let verbraucht = 0;
  let tage = 0;
  let anteil = 0;

  for (let i = 1; i < staende.length; i++) {
    const verbrauch = verbrauchZwischen(staende[i - 1], staende[i]);
    if (verbrauch === null) continue; // Zähler getauscht, diese Zeit überspringen
    verbraucht += verbrauch;
    tage += tageZwischen(staende[i - 1].datum, staende[i].datum);
    anteil += jahresanteil(staende[i - 1].datum, staende[i].datum, heizt);
  }

  if (tage < MINDESTTAGE) return { grund: `braucht zwei Stände mit mindestens ${MINDESTTAGE} Tagen Abstand` };
  if (anteil < MINDESTTAGE / 365) return { grund: "lässt sich mit Ständen nur aus der warmen Zeit noch nicht schätzen" };
  return { proJahr: verbraucht / anteil, tage };
}

// ---------- Kosten berechnen ----------

// Gas wird in m³ gemessen, aber nach kWh bezahlt
function brauchtUmrechnung(zaehler) {
  return ["gas", "kochgas"].includes(zaehler.art) && zaehler.einheit === "m³";
}

// Je kWh nennen Rechnungen den Preis in Cent, sonst in Euro
function preisInCent(zaehler) {
  return zaehler.einheit === "kWh" || brauchtUmrechnung(zaehler);
}

function rechneHoch(abrechnung) {
  const posten = [];
  const fehlt = [];
  let kosten = abrechnung.festkosten;
  let tage = Infinity; // der Zähler mit der kürzesten Messzeit bestimmt, wie grob es ist

  for (const { zaehlerId, preis, faktor } of abrechnung.preise) {
    const zaehler = alleZaehler.find((einer) => einer.id === zaehlerId);
    if (!zaehler) {
      // Ohne diesen Hinweis sähe es so aus, als würde weniger verbraucht
      fehlt.push("Ein Zähler dieser Abrechnung wurde gelöscht. Prüfe unter „Details“ die Preise und speichere neu.");
      continue;
    }

    const schaetzung = schaetzeVerbrauch(zaehler);
    if (schaetzung.grund) {
      fehlt.push(`${nameVomZaehler(zaehler)} ${schaetzung.grund}.`);
      continue;
    }

    // Verbrauch, Umrechnung und Preis sind alle in Tausendsteln gespeichert
    const cent = (schaetzung.proJahr / 1000) * (faktor / 1000) * (preis / 1000);
    posten.push({ zaehler, proJahr: schaetzung.proJahr, cent });
    kosten += cent;
    tage = Math.min(tage, schaetzung.tage);
  }

  const abschlaege = 12 * abrechnung.abschlag;
  return { posten, fehlt, kosten, abschlaege, ergebnis: kosten - abschlaege, tage };
}

// Schätzungen zeigen wir in ganzen Euro, Cent würden Genauigkeit nur vortäuschen
function rundeEuro(cent) {
  return Math.round(cent / 100).toLocaleString("de-DE") + "\u00a0€";
}

function ergebnisAlsText(ergebnis) {
  if (Math.round(ergebnis / 100) === 0) return "Abschlag passt";
  return `${rundeEuro(Math.abs(ergebnis))} ${ergebnis > 0 ? "Nachzahlung" : "Guthaben"}`;
}

// ---------- Liste ----------

function baueAbrechnungKarte(abrechnung) {
  const karte = document.getElementById("abrechnung-vorlage").content.cloneNode(true);
  const { posten, fehlt, kosten, abschlaege, ergebnis, tage } = rechneHoch(abrechnung);

  let info = fehlt.join(" ");
  if (fehlt.length === 0) {
    info = `Geschätzt für ein Jahr: ${rundeEuro(kosten)} Kosten, ${rundeEuro(abschlaege)} Abschläge.`;
    if (posten.length === 0) info += " Verbrauch ist nicht dabei, weil keine Preise eingetragen sind.";
    if (tage < 90) info += ` Noch sehr grob, gemessen sind erst ${tage} Tage.`;
  }

  karte.querySelector(".karte-titel").textContent = abrechnung.name;
  karte.querySelector(".stand-betrag").textContent = fehlt.length > 0 ? "Noch keine Schätzung" : ergebnisAlsText(ergebnis);
  karte.querySelector(".karte-info").textContent = info;

  const details = karte.querySelector(".text-knopf");
  details.setAttribute("aria-label", `Details zur Abrechnung ${abrechnung.name}`);
  details.addEventListener("click", () => oeffneAbrechnung(abrechnung));
  return karte;
}

function zeigeAbrechnungen() {
  const karten = [...alleAbrechnungen]
    .sort((a, b) => a.erstellt.localeCompare(b.erstellt))
    .map(baueAbrechnungKarte);

  document.getElementById("hochrechnung").hidden = alleZaehler.length + karten.length === 0;
  document.getElementById("abrechnung-liste").replaceChildren(...karten);
  document.getElementById("abrechnung-liste").hidden = karten.length === 0;
  document.getElementById("abrechnung-leer").hidden = karten.length > 0;
  document.getElementById("abrechnung-weitere").hidden = karten.length === 0;
}

// ---------- Rechenweg ----------

function baueRechenzeile(text, betrag, klasse = "") {
  const zeile = document.createElement("div");
  zeile.className = `rechenzeile ${klasse}`;
  for (const inhalt of [text, betrag]) {
    const teil = document.createElement("span");
    teil.textContent = inhalt;
    zeile.append(teil);
  }
  return zeile;
}

function zeigeRechenweg(abrechnung) {
  const { posten, fehlt, kosten, abschlaege, ergebnis } = rechneHoch(abrechnung);
  document.getElementById("abrechnung-rechnung").hidden = fehlt.length > 0;
  if (fehlt.length > 0) return;

  const zeilen = posten.map(({ zaehler, proJahr, cent }) => {
    const ganze = Math.round(proJahr / 1000) * 1000; // ohne Nachkommastellen, ist ja geschätzt
    return baueRechenzeile(`${nameVomZaehler(zaehler)}, etwa ${mitEinheit(ganze, zaehler)}`, rundeEuro(cent));
  });
  document.getElementById("abrechnung-rechnung-liste").replaceChildren(
    ...zeilen,
    baueRechenzeile("Feste Kosten", rundeEuro(abrechnung.festkosten)),
    baueRechenzeile("12 Abschläge", "−" + rundeEuro(abschlaege)),
    baueRechenzeile(ergebnis < 0 ? "Guthaben" : "Nachzahlung", rundeEuro(Math.abs(ergebnis)), "summe"),
    baueRechenzeile("Passender Abschlag im Monat", rundeEuro(kosten / 12))
  );
}

// ---------- Formular ----------

// Baut ein Feld nach der Vorlage. "wert" ist in Tausendsteln, undefined heißt leer.
function bauePreisfeld(name, beschriftung, beispiel, wert) {
  const feld = document.getElementById("preis-vorlage").content.cloneNode(true);
  const eingabe = feld.querySelector("input");
  feld.querySelector("span").textContent = beschriftung;
  eingabe.name = name;
  eingabe.placeholder = `z. B. ${beispiel}`;
  eingabe.value = wert === undefined ? "" : String(wert / 1000).replace(".", ",");
  return feld;
}

// Für jeden Zähler ein Preisfeld, bei Gas zusätzlich die Umrechnung in kWh
function zeigePreisfelder() {
  const felder = [];
  for (const zaehler of alleZaehler) {
    const gespeichert = offeneAbrechnung.preise.find((eintrag) => eintrag.zaehlerId === zaehler.id);
    const name = nameVomZaehler(zaehler);

    if (preisInCent(zaehler)) {
      felder.push(bauePreisfeld(`preis-${zaehler.id}`, `${name}: Cent je kWh`, "32,5", gespeichert?.preis));
    } else {
      const einheit = zaehler.einheit === "Einheiten" ? "Einheit" : zaehler.einheit;
      const inEuro = gespeichert && gespeichert.preis / 100;
      felder.push(bauePreisfeld(`preis-${zaehler.id}`, `${name}: Euro je ${einheit}`, "4,50", inEuro));
    }
    if (brauchtUmrechnung(zaehler)) {
      const beschriftung = `${name}: kWh je m³ (Brennwert mal Zustandszahl)`;
      felder.push(bauePreisfeld(`faktor-${zaehler.id}`, beschriftung, "10,5", gespeichert?.faktor));
    }
  }
  document.getElementById("abrechnung-preise-liste").replaceChildren(...felder);
  document.getElementById("abrechnung-preise").hidden = felder.length === 0;
}

function pruefeAbrechnung() {
  const felder = abrechnungFormular.elements;
  const { abschlag, festkosten } = felder;
  const leer = (feld) => feld.value.trim() === "";

  abschlag.setCustomValidity(leseBetrag(abschlag.value) === null ? "Bitte einen Betrag eingeben, z. B. 60,00" : "");
  festkosten.setCustomValidity(
    !leer(festkosten) && leseBetrag(festkosten.value) === null ? "Bitte einen Betrag eingeben, z. B. 120,00" : ""
  );

  for (const zaehler of alleZaehler) {
    const preis = felder[`preis-${zaehler.id}`];
    const faktor = felder[`faktor-${zaehler.id}`];
    preis.setCustomValidity(!leer(preis) && leseZahl(preis.value) === null ? "Bitte eine Zahl eingeben, z. B. 32,5" : "");
    if (faktor) {
      const noetig = !leer(preis) || !leer(faktor);
      faktor.setCustomValidity(noetig && !(leseZahl(faktor.value) > 0) ? "Bitte die Umrechnung eingeben, z. B. 10,5" : "");
    }
  }
}

function lesePreise() {
  const preise = [];
  for (const zaehler of alleZaehler) {
    const preis = leseZahl(abrechnungFormular.elements[`preis-${zaehler.id}`].value);
    if (preis === null) continue; // leer gelassen, gehört nicht dazu
    preise.push({
      zaehlerId: zaehler.id,
      preis: preisInCent(zaehler) ? preis : preis * 100,
      faktor: brauchtUmrechnung(zaehler) ? leseZahl(abrechnungFormular.elements[`faktor-${zaehler.id}`].value) : 1000,
    });
  }
  return preise;
}

// Ohne Angabe wird eine neue Abrechnung angelegt, sonst die übergebene bearbeitet
function oeffneAbrechnung(abrechnung) {
  const neu = !abrechnung;

  offeneAbrechnung = abrechnung ?? {
    id: neueId(),
    name: "",
    abschlag: 0,
    festkosten: 0,
    preise: [],
    erstellt: new Date().toISOString(),
  };

  const { name, abschlag, festkosten } = abrechnungFormular.elements;
  name.value = offeneAbrechnung.name;
  abschlag.value = neu ? "" : alsEingabe(offeneAbrechnung.abschlag);
  festkosten.value = neu ? "" : alsEingabe(offeneAbrechnung.festkosten);
  zeigePreisfelder();
  pruefeAbrechnung();

  if (neu) document.getElementById("abrechnung-rechnung").hidden = true;
  else zeigeRechenweg(offeneAbrechnung);

  document.getElementById("abrechnung-ueberschrift").textContent = neu ? "Neue Abrechnung" : "Abrechnung";
  document.getElementById("abrechnung-loeschen").hidden = neu;

  abrechnungVorher = JSON.stringify(leseFormular(abrechnungFormular));
  abrechnungDialog.showModal();
  abrechnungDialog.scrollTop = 0;
}

async function schliesseAbrechnung() {
  const geaendert = JSON.stringify(leseFormular(abrechnungFormular)) !== abrechnungVorher;
  if (geaendert && !(await frageVerwerfen())) return;
  abrechnungDialog.close();
}

async function speichereAbrechnung(ereignis) {
  ereignis.preventDefault();

  const { name, abschlag, festkosten } = leseFormular(abrechnungFormular);
  try {
    await speichere("abrechnungen", {
      ...offeneAbrechnung,
      name,
      abschlag: leseBetrag(abschlag),
      festkosten: leseBetrag(festkosten) ?? 0,
      preise: lesePreise(),
      geaendert: new Date().toISOString(),
    });
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Die Abrechnung konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  abrechnungDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
}

async function loescheAbrechnung() {
  const sicher = await frage(
    "Abrechnung löschen?",
    `„${offeneAbrechnung.name}“ wird mit Preisen und Abschlag endgültig gelöscht. Deine Zähler bleiben erhalten.`,
    "Löschen"
  );
  if (!sicher) return;

  try {
    await loesche("abrechnungen", offeneAbrechnung.id);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Die Abrechnung konnte nicht gelöscht werden.");
    return;
  }

  abrechnungDialog.close();
  await aktualisiere();
  zeigeMeldung("Gelöscht");
}

// ---------- Knöpfe verbinden ----------

document.getElementById("abrechnung-erste").addEventListener("click", () => oeffneAbrechnung());
document.getElementById("abrechnung-weitere").addEventListener("click", () => oeffneAbrechnung());
document.getElementById("abrechnung-abbrechen").addEventListener("click", schliesseAbrechnung);
document.getElementById("abrechnung-loeschen").addEventListener("click", loescheAbrechnung);
abrechnungFormular.addEventListener("input", pruefeAbrechnung);
abrechnungFormular.addEventListener("submit", speichereAbrechnung);
abrechnungDialog.addEventListener("cancel", (ereignis) => {
  ereignis.preventDefault();
  schliesseAbrechnung();
});
