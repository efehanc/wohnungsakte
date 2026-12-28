// ---------- WG-Konto ----------
// Von diesem Konto gehen Miete, Strom, Internet usw. ab. Beide Personen überweisen
// jeden Monat etwas darauf. Die App rechnet aus, ob das reicht:
//
//   übrig im Monat     = alle Überweisungen − alle Kosten
//   Stand in x Monaten = Stand heute + x × übrig
//
// Die beiden Personen heißen im Code nur "a" und "b", ihre Namen stehen in der Datenbank.
// Die Miete kommt aus miete.js, alle anderen Kosten liegen im Bereich "kosten".

// Wie oft etwas abgeht und wie viele Male das im Jahr sind
const TURNUS = {
  monat: { name: "jeden Monat", imJahr: 12 },
  quartal: { name: "alle 3 Monate", imJahr: 4 },
  halbjahr: { name: "alle 6 Monate", imJahr: 2 },
  jahr: { name: "einmal im Jahr", imJahr: 1 },
};

const VORSCHAU_MONATE = 6;

const wgDialog = document.getElementById("wg-dialog");
const wgAngabenDialog = document.getElementById("wg-angaben-dialog");
const wgFormular = document.getElementById("wg-formular");
const kostenDialog = document.getElementById("kosten-dialog");
const kostenFormular = document.getElementById("kosten-formular");

let wgBeimOeffnen; // damit wir merken, ob etwas geändert wurde
let offeneKosten; // die Kosten, die gerade im Formular stehen
let kostenBeimOeffnen;

// ---------- Rechnen ----------

// Verteilt einen Betrag auf den Monat. Ergibt { gesamt, a, b } in Cent.
function proMonat({ betrag, turnus, aufteilung, anteilA }) {
  const { imJahr } = TURNUS[turnus];
  const imMonat = (cent) => Math.round((cent * imJahr) / 12);

  let teilA = betrag / 2;
  if (aufteilung === "a") teilA = betrag;
  if (aufteilung === "b") teilA = 0;
  if (aufteilung === "eigen") teilA = Math.min(anteilA, betrag);

  const gesamt = imMonat(betrag);
  const a = imMonat(teilA);
  return { gesamt, a, b: gesamt - a }; // "b" bekommt den Rest, so geht kein Cent verloren
}

// Alles, was regelmäßig abgeht. Die Miete steht vorne, der Rest nach Betrag.
function alleWgKosten() {
  const uebrige = [...alleKosten].sort(
    (a, b) => proMonat(b).gesamt - proMonat(a).gesamt || a.name.localeCompare(b.name)
  );
  if (!monatsmiete) return uebrige;
  return [{ ...monatsmiete, name: "Miete", turnus: "monat" }, ...uebrige];
}

function berechneWgMonat(konto, liste) {
  const summe = { rein: konto.vonA + konto.vonB, raus: 0, a: 0, b: 0 };
  for (const kosten of liste) {
    const { gesamt, a, b } = proMonat(kosten);
    summe.raus += gesamt;
    summe.a += a;
    summe.b += b;
  }
  return { ...summe, uebrig: summe.rein - summe.raus };
}

// Geschätzter Kontostand am Ende eines Monats. Der Monat, aus dem der Stand ist, zählt nicht mehr mit.
function standAmEnde(konto, uebrig, jahrMonat) {
  const monate = Math.max(monateZwischen(konto.standDatum.slice(0, 7), jahrMonat), 0);
  return konto.stand + monate * uebrig;
}

// Die nächsten Monate: [{ jahrMonat: "2027-01", stand: 52000 }, ...]
function berechneWgVorschau(konto, uebrig, anzahl) {
  const dieserMonat = heute().slice(0, 7);
  const nachDemStand = monatPlus(konto.standDatum.slice(0, 7), 1);
  const erster = nachDemStand > dieserMonat ? nachDemStand : dieserMonat;
  return Array.from({ length: anzahl }, (_, i) => {
    const jahrMonat = monatPlus(erster, i);
    return { jahrMonat, stand: standAmEnde(konto, uebrig, jahrMonat) };
  });
}

// Reicht das Konto für die erwartete Nachzahlung? "fehlt" ist unter null, wenn etwas übrig bleibt.
function berechneNachzahlung(konto, uebrig) {
  const dazu = standAmEnde(konto, uebrig, konto.nachzahlungMonat) - konto.stand;
  const fehlt = konto.nachzahlung - konto.stand - dazu;
  const monate = monateZwischen(heute().slice(0, 7), konto.nachzahlungMonat);
  return { dazu, fehlt, mehrImMonat: fehlt > 0 && monate > 0 ? Math.ceil(fehlt / monate) : 0 };
}

// ---------- Anzeige auf der Seite ----------

function monatsName(jahrMonat) {
  return monat(jahrMonat + "-01"); // "2027-01" wird zu "Januar 2027"
}

// Ist etwas übrig oder fehlt etwas? Ergibt eine Zeile, bei der das sofort zu sehen ist.
function baueUebrigZeile(uebrig) {
  return uebrig < 0
    ? baueRechenzeile("Fehlt im Monat", euro(-uebrig), "summe vorbei")
    : baueRechenzeile("Bleibt übrig", euro(uebrig), "summe");
}

function zeigeWg() {
  document.getElementById("wg-einrichten").hidden = Boolean(wgKonto);
  document.getElementById("wg-uebersicht").hidden = !wgKonto;
  if (!wgKonto) return;

  const { rein, raus, uebrig } = berechneWgMonat(wgKonto, alleWgKosten());
  const imMinus = berechneWgVorschau(wgKonto, uebrig, 12).find(({ stand }) => stand < 0);
  const veraltet = tageZwischen(wgKonto.standDatum, heute()) > 31;

  document.getElementById("wg-stand").textContent = euro(wgKonto.stand);
  document.getElementById("wg-datum").textContent =
    `Stand vom ${datumDeutsch(wgKonto.standDatum)}.` + (veraltet ? " Schau nach, ob er noch stimmt." : "");
  document.getElementById("wg-warnung").textContent =
    imMinus ? `Reicht im ${monatsName(imMinus.jahrMonat)} nicht mehr` : "";
  document.getElementById("wg-warnung").hidden = !imMinus;

  document.getElementById("wg-monat").replaceChildren(
    baueRechenzeile("Kommt im Monat rein", euro(rein)),
    baueRechenzeile("Geht im Monat ab", euro(raus)),
    baueUebrigZeile(uebrig)
  );
}

// ---------- Details ----------

function werTraegt(kosten) {
  if (kosten.aufteilung === "a") return `Nur ${wgKonto.nameA}`;
  if (kosten.aufteilung === "b") return `Nur ${wgKonto.nameB}`;
  const { a, b } = proMonat(kosten);
  return `${wgKonto.nameA} ${euro(a)}, ${wgKonto.nameB} ${euro(b)}`;
}

function baueKostenKarte(kosten) {
  const karte = document.getElementById("betrag-vorlage").content.cloneNode(true);
  const jeZahlung = kosten.turnus === "monat" ? "" : `${euro(kosten.betrag)} ${TURNUS[kosten.turnus].name}. `;
  karte.querySelector(".karte-titel").textContent = kosten.name;
  karte.querySelector(".karte-info").textContent = jeZahlung + werTraegt(kosten);
  karte.querySelector(".karte-betrag").textContent = euro(proMonat(kosten).gesamt);
  karte.querySelector("button").addEventListener("click", () =>
    kosten.id === "miete" ? oeffneMiete() : oeffneKosten(kosten)
  );
  return karte;
}

function zeigeNachzahlung(uebrig) {
  const { nachzahlung, nachzahlungMonat, stand, standDatum } = wgKonto;
  const zeilen = [];
  let hinweis = "";

  if (nachzahlung === 0) {
    hinweis = "Rechnet ihr mit einer Nachzahlung? Trage sie unter „Angaben ändern“ ein, dann siehst du, ob das Konto dafür reicht.";
  } else if (nachzahlungMonat < heute().slice(0, 7)) {
    hinweis = `Sie war für ${monatsName(nachzahlungMonat)} eingetragen. Trage unter „Angaben ändern“ die nächste ein.`;
  } else {
    const { dazu, fehlt, mehrImMonat } = berechneNachzahlung(wgKonto, uebrig);
    zeilen.push(
      baueRechenzeile(`Erwartet im ${monatsName(nachzahlungMonat)}`, euro(nachzahlung)),
      baueRechenzeile(`Auf dem Konto am ${datumDeutsch(standDatum)}`, euro(stand)),
      baueRechenzeile(dazu < 0 ? "Geht bis dahin ab" : "Kommt bis dahin dazu", euro(Math.abs(dazu))),
      fehlt > 0
        ? baueRechenzeile("Fehlt noch", euro(fehlt), "summe vorbei")
        : baueRechenzeile("Reicht, danach übrig", euro(-fehlt), "summe")
    );
    if (mehrImMonat > 0) hinweis = `Mit zusammen ${euro(mehrImMonat)} mehr im Monat würde es reichen.`;
  }

  document.getElementById("wg-nachzahlung").replaceChildren(...zeilen);
  document.getElementById("wg-nachzahlung").hidden = zeilen.length === 0;
  document.getElementById("wg-nachzahlung-hinweis").textContent = hinweis;
}

function zeigeWgDetails() {
  const { nameA, nameB, vonA, vonB } = wgKonto;
  const liste = alleWgKosten();
  const { rein, raus, a, b, uebrig } = berechneWgMonat(wgKonto, liste);

  document.getElementById("wg-ueberweisungen").replaceChildren(
    baueRechenzeile(nameA, euro(vonA)),
    baueRechenzeile(nameB, euro(vonB)),
    baueRechenzeile("Zusammen", euro(rein), "summe")
  );

  document.getElementById("wg-kosten").replaceChildren(...liste.map(baueKostenKarte));
  document.getElementById("wg-kosten").hidden = liste.length === 0;
  document.getElementById("wg-kosten-summe").replaceChildren(
    baueRechenzeile(`Anteil ${nameA}`, euro(a)),
    baueRechenzeile(`Anteil ${nameB}`, euro(b)),
    baueRechenzeile("Zusammen", euro(raus), "summe")
  );

  document.getElementById("wg-vorschau").replaceChildren(
    ...berechneWgVorschau(wgKonto, uebrig, VORSCHAU_MONATE).map(({ jahrMonat, stand }) =>
      baueRechenzeile(`Ende ${monatsName(jahrMonat)}`, euro(stand), stand < 0 ? "vorbei" : "")
    )
  );
  zeigeNachzahlung(uebrig);
}

function oeffneWgDetails() {
  zeigeWgDetails();
  wgDialog.showModal();
  wgDialog.scrollTop = 0;
}

// ---------- Aufteilung ----------
// Das Kosten- und das Mietformular haben dieselben Felder dafür.
// "vorsilbe" ist der Anfang der id im HTML, also "kosten" oder "miete".

function fuelleAufteilung(vorsilbe, formular, { aufteilung = "halb", anteilA = 0 } = {}) {
  const { nameA = "", nameB = "" } = wgKonto ?? {};
  const auswahl = formular.elements.aufteilung;
  auswahl.replaceChildren(
    new Option("Beide, halb und halb", "halb"),
    new Option(`Nur ${nameA}`, "a"),
    new Option(`Nur ${nameB}`, "b"),
    new Option("Beide, anders geteilt", "eigen")
  );
  auswahl.value = aufteilung;
  formular.elements.eigen.value = aufteilung === "eigen" ? alsEingabe(anteilA) : "";
  document.querySelector(`#${vorsilbe}-eigen > span`).textContent = `Anteil von ${nameA} in Euro`;
}

function pruefeAufteilung(vorsilbe, formular, betrag) {
  const { aufteilung, eigen } = formular.elements;
  zeigeFeld(`${vorsilbe}-eigen`, !aufteilung.disabled && aufteilung.value === "eigen");

  const anteil = leseBetrag(eigen.value);
  let fehler = "";
  if (anteil === null) fehler = "Bitte einen Betrag eingeben, z. B. 400,00";
  else if (betrag > 0 && anteil > betrag) fehler = "Der Anteil ist größer als der ganze Betrag";
  eigen.setCustomValidity(fehler);

  document.querySelector(`#${vorsilbe}-eigen .hinweis`).textContent =
    betrag > 0 && fehler === "" ? `${wgKonto?.nameB} trägt ${euro(betrag - anteil)}.` : "";
}

function leseAufteilung({ aufteilung, eigen }) {
  return { aufteilung, anteilA: aufteilung === "eigen" ? leseBetrag(eigen) : 0 };
}

// Das zusätzliche Feld läge sonst hinter dem Speichern-Knopf
for (const formular of [kostenFormular, mieteFormular]) {
  formular.elements.aufteilung.addEventListener("change", ({ target }) => {
    if (target.value === "eigen") formular.elements.eigen.scrollIntoView({ block: "center" });
  });
}

// ---------- Formular für die Kosten ----------

for (const [turnus, { name }] of Object.entries(TURNUS)) {
  kostenFormular.elements.turnus.append(new Option(name[0].toUpperCase() + name.slice(1), turnus));
}

function pruefeKosten() {
  const { betrag, turnus } = kostenFormular.elements;
  const cent = leseBetrag(betrag.value);
  betrag.setCustomValidity(cent > 0 ? "" : "Bitte einen Betrag eingeben, z. B. 40,00");
  pruefeAufteilung("kosten", kostenFormular, cent);

  document.getElementById("kosten-monatlich").textContent =
    cent > 0 && turnus.value !== "monat"
      ? `Das sind ${euro(proMonat({ betrag: cent, turnus: turnus.value }).gesamt)} im Monat.`
      : "";
}

// Ohne Angabe werden neue Kosten angelegt, sonst die übergebenen bearbeitet
function oeffneKosten(kosten) {
  const neu = !kosten;
  offeneKosten = kosten ?? {
    id: neueId(),
    name: "",
    betrag: 0,
    turnus: "monat",
    aufteilung: "halb",
    anteilA: 0,
    erstellt: new Date().toISOString(),
  };

  const felder = kostenFormular.elements;
  felder.name.value = offeneKosten.name;
  felder.betrag.value = neu ? "" : alsEingabe(offeneKosten.betrag);
  felder.turnus.value = offeneKosten.turnus;
  fuelleAufteilung("kosten", kostenFormular, offeneKosten);
  pruefeKosten();

  document.getElementById("kosten-ueberschrift").textContent = neu ? "Neue Kosten" : "Kosten bearbeiten";
  document.getElementById("kosten-loeschen").hidden = neu;

  kostenBeimOeffnen = JSON.stringify(leseFormular(kostenFormular));
  kostenDialog.showModal();
  kostenDialog.scrollTop = 0;
}

async function schliesseKosten() {
  const geaendert = JSON.stringify(leseFormular(kostenFormular)) !== kostenBeimOeffnen;
  if (geaendert && !(await frageVerwerfen())) return;
  kostenDialog.close();
}

async function speichereKosten(ereignis) {
  ereignis.preventDefault();

  const daten = leseFormular(kostenFormular);
  try {
    await speichere("kosten", {
      ...offeneKosten,
      name: daten.name,
      betrag: leseBetrag(daten.betrag),
      turnus: daten.turnus,
      ...leseAufteilung(daten),
      geaendert: new Date().toISOString(),
    });
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Die Kosten konnten nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  kostenDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
}

async function loescheKosten() {
  const sicher = await frage("Kosten löschen?", `„${offeneKosten.name}“ wird endgültig gelöscht.`, "Löschen");
  if (!sicher) return;

  try {
    await loesche("kosten", offeneKosten.id);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Die Kosten konnten nicht gelöscht werden.");
    return;
  }

  kostenDialog.close();
  await aktualisiere();
  zeigeMeldung("Gelöscht");
}

// ---------- Formular für die Angaben zum Konto ----------

function pruefeWg() {
  const { stand, nameA, nameB, vonA, vonB, nachzahlung } = wgFormular.elements;
  for (const feld of [stand, vonA, vonB]) {
    feld.setCustomValidity(leseBetrag(feld.value) === null ? "Bitte einen Betrag eingeben, z. B. 500,00" : "");
  }

  const gleich = nameA.value.trim().toLowerCase() === nameB.value.trim().toLowerCase();
  nameB.setCustomValidity(nameB.value.trim() !== "" && gleich ? "Bitte zwei verschiedene Namen eingeben" : "");

  const leer = nachzahlung.value.trim() === "";
  const cent = leseBetrag(nachzahlung.value);
  nachzahlung.setCustomValidity(!leer && cent === null ? "Bitte einen Betrag eingeben, z. B. 400,00" : "");
  zeigeFeld("wg-nachzahlung-monat", cent > 0);
}

// "neuerStand" setzt das Datum auf heute, denn dann geht es um den Kontostand von jetzt
function oeffneWgAngaben(neuerStand) {
  const neu = !wgKonto;
  const felder = wgFormular.elements;
  const betrag = (cent) => (neu ? "" : alsEingabe(cent));

  felder.stand.value = betrag(wgKonto?.stand);
  felder.standDatum.value = neu || neuerStand ? heute() : wgKonto.standDatum;
  felder.standDatum.max = heute();
  felder.nameA.value = wgKonto?.nameA ?? "";
  felder.nameB.value = wgKonto?.nameB ?? "";
  felder.vonA.value = betrag(wgKonto?.vonA);
  felder.vonB.value = betrag(wgKonto?.vonB);
  felder.nachzahlung.value = wgKonto?.nachzahlung > 0 ? alsEingabe(wgKonto.nachzahlung) : "";

  // Die nächsten zwei Jahre. Ein älterer gespeicherter Monat fehlt, dann muss man neu wählen.
  felder.nachzahlungMonat.replaceChildren(new Option("Bitte wählen", ""));
  for (let i = 0; i <= 24; i++) {
    const wert = monatPlus(heute().slice(0, 7), i);
    felder.nachzahlungMonat.append(new Option(monatsName(wert), wert));
  }
  felder.nachzahlungMonat.value = wgKonto?.nachzahlungMonat ?? "";
  if (felder.nachzahlungMonat.selectedIndex === -1) felder.nachzahlungMonat.value = "";
  pruefeWg();

  document.getElementById("wg-entfernen").hidden = neu;
  wgBeimOeffnen = JSON.stringify(leseFormular(wgFormular));
  wgAngabenDialog.showModal();
  wgAngabenDialog.scrollTop = 0;
}

async function schliesseWgAngaben() {
  const geaendert = JSON.stringify(leseFormular(wgFormular)) !== wgBeimOeffnen;
  if (geaendert && !(await frageVerwerfen())) return;
  wgAngabenDialog.close();
}

async function speichereWg(ereignis) {
  ereignis.preventDefault();

  const { stand, standDatum, nameA, nameB, vonA, vonB, nachzahlung, nachzahlungMonat = "" } = leseFormular(wgFormular);
  const jetzt = new Date().toISOString();
  try {
    await speichere("einstellungen", {
      id: "wg",
      stand: leseBetrag(stand),
      standDatum,
      nameA,
      nameB,
      vonA: leseBetrag(vonA),
      vonB: leseBetrag(vonB),
      nachzahlung: leseBetrag(nachzahlung) ?? 0,
      nachzahlungMonat,
      erstellt: wgKonto?.erstellt ?? jetzt,
      geaendert: jetzt,
    });
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Die Angaben konnten nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  const warNeu = !wgKonto;
  wgAngabenDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
  if (warNeu) oeffneWgDetails(); // als Nächstes fehlen die Kosten
}

async function entferneWg() {
  const sicher = await frage(
    "WG-Konto entfernen?",
    "Kontostand, Namen und Überweisungen werden gelöscht, ebenso alle Kosten außer der Miete. Deine Posten bleiben erhalten.",
    "Entfernen"
  );
  if (!sicher) return;

  try {
    await loescheMehrere({ einstellungen: ["wg"], kosten: alleKosten.map((kosten) => kosten.id) });
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Das WG-Konto konnte nicht entfernt werden.");
    return;
  }

  wgAngabenDialog.close();
  wgDialog.close();
  await aktualisiere();
  zeigeMeldung("Entfernt");
}

// ---------- Knöpfe verbinden ----------

document.getElementById("wg-neu").addEventListener("click", () => oeffneWgAngaben(true));
document.getElementById("wg-stand-neu").addEventListener("click", () => oeffneWgAngaben(true));
document.getElementById("wg-aendern").addEventListener("click", () => oeffneWgAngaben(false));
document.getElementById("wg-details").addEventListener("click", oeffneWgDetails);
document.getElementById("wg-schliessen").addEventListener("click", () => wgDialog.close());
document.getElementById("wg-abbrechen").addEventListener("click", schliesseWgAngaben);
document.getElementById("wg-entfernen").addEventListener("click", entferneWg);
wgFormular.addEventListener("input", pruefeWg);
wgFormular.addEventListener("submit", speichereWg);
wgAngabenDialog.addEventListener("cancel", (ereignis) => {
  ereignis.preventDefault();
  schliesseWgAngaben();
});

document.getElementById("kosten-neu").addEventListener("click", () => oeffneKosten());
document.getElementById("kosten-abbrechen").addEventListener("click", schliesseKosten);
document.getElementById("kosten-loeschen").addEventListener("click", loescheKosten);
kostenFormular.addEventListener("input", pruefeKosten);
kostenFormular.addEventListener("submit", speichereKosten);
kostenDialog.addEventListener("cancel", (ereignis) => {
  ereignis.preventDefault();
  schliesseKosten();
});
