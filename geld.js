// ---------- Geld ----------
// Was der Haushalt zahlen muss, was schon bezahlt ist und was er zurückbekommt.
//
// Alles ist ein "Posten": eine Miete, eine Nachzahlung, eine Rückforderung ...
// Jeder Posten hat eine Liste von Zahlungen. Was noch offen ist, wird nie gespeichert,
// sondern immer neu ausgerechnet:
//
//   offen = Betrag − Minderung − alle Zahlungen
//
// Geld wird in ganzen Cent gespeichert: 12,50 € sind 1250. Mit Kommazahlen
// verrechnet sich der Computer manchmal (0.1 + 0.2 ergibt 0.30000000000000004).

// "zahlen": Geld geht vom Haushalt weg. "bekommen": Geld kommt zurück.
const POSTENARTEN = {
  miete: { name: "Miete", richtung: "zahlen" },
  nebenkosten: { name: "Nebenkosten-Nachzahlung", richtung: "zahlen" },
  strom: { name: "Strom-Nachzahlung", richtung: "zahlen" },
  ausgabe: { name: "Sonstige Zahlung", richtung: "zahlen" },
  rueckforderung: { name: "Mietrückforderung", richtung: "bekommen" },
  guthaben: { name: "Guthaben", richtung: "bekommen" },
  einnahme: { name: "Sonstige Rückzahlung", richtung: "bekommen" },
};

// Wie dieselbe Sache in der jeweiligen Richtung heißt
const RICHTUNGEN = {
  zahlen: { auswahl: "Ihr müsst zahlen", offen: "Noch zu zahlen", erledigt: "Bezahlt", knopf: "Als bezahlt eintragen" },
  bekommen: { auswahl: "Ihr bekommt Geld", offen: "Bekommt ihr zurück", erledigt: "Erhalten", knopf: "Als erhalten eintragen" },
};

const postenDialog = document.getElementById("posten-dialog");
const postenFormular = document.getElementById("posten-formular");
const zahlungDialog = document.getElementById("zahlung-dialog");
const zahlungFormular = document.getElementById("zahlung-formular");

let offenerPosten; // der Posten, der gerade im Formular steht
let postenBeimOeffnen; // damit wir merken, ob etwas geändert wurde
let postenZurZahlung; // zu welchem Posten die offene Zahlung gehört
let offeneZahlung;
let zahlungBeimOeffnen;

// ---------- Beträge lesen und schreiben ----------

// Macht aus einer Eingabe Cent: "12,50", "12.5", "1.234,50 €". Ergibt null, wenn es kein Betrag ist.
function leseBetrag(text) {
  let zahl = text.replace(/[\s€]/g, "");
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(zahl)) zahl = zahl.replaceAll(".", ""); // Tausenderpunkte
  if (!/^\d{1,7}([.,]\d{1,2})?$/.test(zahl)) return null;
  return Math.round(Number(zahl.replace(",", ".")) * 100);
}

// 1250 wird zu "12,50 €"
function euro(cent) {
  return (cent / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
}

// 1250 wird zu "12,50", so steht es im Eingabefeld
function alsEingabe(cent) {
  return (cent / 100).toFixed(2).replace(".", ",");
}

// ---------- Rechnen ----------

function richtungVon(posten) {
  return POSTENARTEN[posten.art].richtung;
}

function summeZahlungen(zahlungen) {
  return zahlungen.reduce((summe, zahlung) => summe + zahlung.betrag, 0);
}

// Wie viel Cent noch fehlen. Unter null heißt: es ist zu viel geflossen.
function restVon(posten) {
  return posten.betrag - posten.minderung - summeZahlungen(posten.zahlungen);
}

function istUeberfaellig(posten) {
  return restVon(posten) > 0 && posten.faellig !== "" && posten.faellig < heute();
}

// Die Zahlen für die Übersicht. Offen ist alles, geflossen nur, was in diesem Jahr war.
function berechneUebersicht(alle, jahr) {
  const summen = { zahlen: 0, bekommen: 0, ueberfaellig: 0, bezahlt: 0, erhalten: 0 };
  for (const posten of alle) {
    const richtung = richtungVon(posten);
    const rest = Math.max(restVon(posten), 0);
    summen[richtung] += rest;
    if (richtung === "zahlen" && istUeberfaellig(posten)) summen.ueberfaellig += rest;

    const inDiesemJahr = posten.zahlungen.filter((zahlung) => zahlung.datum.startsWith(jahr));
    summen[richtung === "zahlen" ? "bezahlt" : "erhalten"] += summeZahlungen(inDiesemJahr);
  }
  return summen;
}

// ---------- Texte ----------

// Ergibt z. B. "Miete · Januar 2027" oder nur "Guthaben". Bei Sonstigem reicht der eigene Titel.
function nameVomPosten({ art, titel }) {
  const { name } = POSTENARTEN[art];
  if (titel === "") return name;
  return ["ausgabe", "einnahme"].includes(art) ? titel : `${name}\u00a0· ${titel}`;
}

function fristAlsText(posten) {
  if (posten.faellig === "") return "";
  if (posten.faellig === heute()) return "Heute fällig";
  const datum = datumDeutsch(posten.faellig);
  return posten.faellig < heute() ? `Überfällig, Frist war der ${datum}` : `Fällig am ${datum}`;
}

// Alles, was erklärt, wie der offene Betrag zustande kommt
function infoZumPosten(posten) {
  const gezahlt = summeZahlungen(posten.zahlungen);
  const rest = restVon(posten);
  const geflossen = RICHTUNGEN[richtungVon(posten)].erledigt.toLowerCase();
  const mangel = alleMaengel.find((einer) => einer.id === posten.mangelId);

  const saetze = [];
  if (posten.minderung > 0) saetze.push(`Um ${euro(posten.minderung)} gemindert.`);
  if (rest > 0 && gezahlt > 0) saetze.push(`${euro(gezahlt)} schon ${geflossen}.`);
  if (rest < 0) saetze.push(`${euro(-rest)} zu viel ${geflossen}.`);
  if (mangel) saetze.push(`Wegen: ${mangel.titel}`);
  return saetze.join(" ");
}

// ---------- Übersicht ----------

function zeigeUebersicht() {
  const jahr = heute().slice(0, 4);
  const { zahlen, bekommen, ueberfaellig, bezahlt, erhalten } = berechneUebersicht(allePosten, jahr);

  const zeilen = [baueRechenzeile(RICHTUNGEN.zahlen.offen, euro(zahlen), "gross")];
  if (ueberfaellig > 0) zeilen.push(baueRechenzeile("davon überfällig", euro(ueberfaellig), "vorbei"));
  zeilen.push(baueRechenzeile(RICHTUNGEN.bekommen.offen, euro(bekommen), "gross"));
  zeilen.push(baueRechenzeile(`${jahr} bezahlt`, euro(bezahlt)));
  if (erhalten > 0) zeilen.push(baueRechenzeile(`${jahr} erhalten`, euro(erhalten)));

  document.getElementById("geld-uebersicht").replaceChildren(...zeilen);
  document.getElementById("geld-uebersicht").hidden = allePosten.length === 0;
  document.getElementById("geld-titel").hidden = allePosten.length === 0;
}

// ---------- Liste ----------

function baueOffeneKarte(posten) {
  const karte = document.getElementById("posten-offen-vorlage").content.cloneNode(true);
  const name = nameVomPosten(posten);
  const info = infoZumPosten(posten);

  karte.querySelector(".karte-titel").textContent = name;
  karte.querySelector(".stand-betrag").textContent = euro(restVon(posten));

  const frist = karte.querySelector(".karte-frist");
  frist.textContent = fristAlsText(posten);
  frist.hidden = posten.faellig === "";
  frist.classList.toggle("vorbei", istUeberfaellig(posten));

  karte.querySelector(".karte-info").textContent = info;
  karte.querySelector(".karte-info").hidden = info === "";

  const details = karte.querySelector(".text-knopf");
  details.setAttribute("aria-label", `Details zu ${name}`);
  details.addEventListener("click", () => oeffnePosten(posten));

  const erledigen = karte.querySelector(".knopf");
  erledigen.textContent = RICHTUNGEN[richtungVon(posten)].knopf;
  erledigen.setAttribute("aria-label", `${erledigen.textContent}: ${name}`);
  erledigen.addEventListener("click", () => oeffneZahlung(posten));
  return karte;
}

// Wann ein erledigter Posten erledigt wurde. Ohne Zahlung (ganz gemindert) zählt die Frist.
function erledigtAm(posten) {
  const tage = posten.zahlungen.map((zahlung) => zahlung.datum).sort();
  return tage.at(-1) ?? (posten.faellig || posten.erstellt.slice(0, 10));
}

function baueErledigteKarte(posten) {
  const karte = document.getElementById("betrag-vorlage").content.cloneNode(true);
  const richtung = richtungVon(posten);
  const wann = posten.zahlungen.length > 0
    ? `${RICHTUNGEN[richtung].erledigt} am ${datumDeutsch(erledigtAm(posten))}.`
    : "Nichts zu zahlen.";

  karte.querySelector(".karte-titel").textContent = nameVomPosten(posten);
  karte.querySelector(".karte-info").textContent = `${wann} ${infoZumPosten(posten)}`.trim();
  karte.querySelector(".karte-betrag").textContent =
    (richtung === "bekommen" ? "+" : "") + euro(summeZahlungen(posten.zahlungen));
  karte.querySelector("button").addEventListener("click", () => oeffnePosten(posten));
  return karte;
}

function baueGruppe(titel, karten) {
  const ueberschrift = document.createElement("h2");
  ueberschrift.className = "gruppe";
  ueberschrift.textContent = titel;

  const liste = document.createElement("ul");
  liste.className = "karten";
  liste.append(...karten);
  return [ueberschrift, liste];
}

// Was als Nächstes fällig ist, steht oben. Ohne Frist kommt es ans Ende.
function dringendesZuerst(a, b) {
  return (a.faellig || "9999").localeCompare(b.faellig || "9999") || a.erstellt.localeCompare(b.erstellt);
}

// Schätzungen aus hochrechnung.js: noch keine echten Schulden, deshalb nirgends mitgezählt
function baueSchaetzungen() {
  const zeilen = [];
  for (const abrechnung of alleAbrechnungen) {
    const { fehlt, ergebnis } = rechneHoch(abrechnung);
    if (fehlt.length === 0) zeilen.push(baueRechenzeile(abrechnung.name, ergebnisAlsText(ergebnis)));
  }
  if (zeilen.length === 0) return [];

  const ueberschrift = document.createElement("h2");
  ueberschrift.className = "gruppe";
  ueberschrift.textContent = "Geschätzt fürs ganze Jahr";

  const liste = document.createElement("div");
  liste.className = "liste";
  liste.append(...zeilen);

  const erklaerung = document.createElement("p");
  erklaerung.className = "fussnote";
  erklaerung.textContent = "Aus der Hochrechnung bei den Zählern. Zählt oben nicht mit, solange keine Rechnung da ist.";
  return [ueberschrift, liste, erklaerung];
}

function zeigeGeld() {
  zeigeUebersicht();

  const teile = [];
  const offene = allePosten.filter((posten) => restVon(posten) > 0).sort(dringendesZuerst);
  for (const [richtung, { offen }] of Object.entries(RICHTUNGEN)) {
    const karten = offene.filter((posten) => richtungVon(posten) === richtung).map(baueOffeneKarte);
    if (karten.length > 0) teile.push(...baueGruppe(offen, karten));
  }

  teile.push(...baueSchaetzungen());

  const erledigte = allePosten
    .filter((posten) => restVon(posten) <= 0)
    .sort((a, b) => erledigtAm(b).localeCompare(erledigtAm(a)) || b.faellig.localeCompare(a.faellig));
  const jahre = new Set(erledigte.map((posten) => erledigtAm(posten).slice(0, 4)));
  for (const jahr of jahre) {
    const ausDemJahr = erledigte.filter((posten) => erledigtAm(posten).startsWith(jahr));
    teile.push(...baueGruppe(`Erledigt ${jahr}`, ausDemJahr.map(baueErledigteKarte)));
  }

  document.getElementById("posten-liste").replaceChildren(...teile);
  document.getElementById("posten-leer").hidden = allePosten.length > 0;
  document.getElementById("miete-einrichten").hidden = Boolean(monatsmiete);
}

// ---------- Formular für einen Posten ----------

// Füllt die Auswahl "Was ist es?" einmal beim Start, sortiert nach Richtung
for (const [richtung, { auswahl }] of Object.entries(RICHTUNGEN)) {
  const gruppe = document.createElement("optgroup");
  gruppe.label = auswahl;
  for (const [art, eine] of Object.entries(POSTENARTEN)) {
    if (eine.richtung === richtung) gruppe.append(new Option(eine.name, art));
  }
  postenFormular.elements.art.append(gruppe);
}

// Blendet ein Feld ein oder aus. Ausgeblendete Felder dürfen das Speichern nicht blockieren.
function zeigeFeld(id, sichtbar) {
  const feld = document.getElementById(id);
  feld.hidden = !sichtbar;
  feld.querySelector("input, select").disabled = !sichtbar;
}

// Der Posten, wie er gerade gespeichert ist, denn seine Zahlungen ändern sich
// auch dann, wenn das Formular schon offen ist
function gespeicherterPosten(id) {
  return allePosten.find((posten) => posten.id === id);
}

// Prüft die Beträge und zeigt, was nach der Minderung übrig bleibt.
// Steht bei setCustomValidity ein Text, lässt der Browser das Speichern nicht zu und zeigt ihn an.
function pruefePosten() {
  const { art, betrag, minderung } = postenFormular.elements;
  const cent = leseBetrag(betrag.value);
  const istMiete = art.value === "miete";
  const weniger = minderung.value.trim() === "" ? 0 : leseBetrag(minderung.value);

  betrag.setCustomValidity(cent > 0 ? "" : "Bitte einen Betrag eingeben, z. B. 250,00");

  let hinweis = "";
  if (weniger === null) hinweis = "Bitte einen Betrag eingeben, z. B. 80,00";
  else if (cent > 0 && weniger > cent) hinweis = "Die Minderung ist größer als die Miete";
  minderung.setCustomValidity(hinweis);

  const grundMoeglich = art.value === "rueckforderung" || (istMiete && weniger > 0);
  zeigeFeld("posten-minderung", istMiete);
  zeigeFeld("posten-mangel", grundMoeglich && alleMaengel.length > 0);

  let rest = "";
  if (cent > 0 && weniger > 0 && weniger <= cent) {
    const gezahlt = summeZahlungen(gespeicherterPosten(offenerPosten.id)?.zahlungen ?? []);
    const zuViel = gezahlt - (cent - weniger);
    rest = `Statt ${euro(cent)} zahlt ihr ${euro(cent - weniger)}.`;
    if (zuViel > 0) {
      rest += ` Damit habt ihr ${euro(zuViel)} zu viel bezahlt. Fordert ihr das zurück, lege dafür eine Mietrückforderung an.`;
    }
  }
  document.getElementById("posten-rest").textContent = rest;
}

// Alle Zahlungen zum offenen Posten, antippen zum Ändern
function zeigeZahlungen() {
  const posten = gespeicherterPosten(offenerPosten.id);
  const knoepfe = [...(posten?.zahlungen ?? [])]
    .sort((a, b) => a.datum.localeCompare(b.datum))
    .map((zahlung) => {
      const knopf = document.createElement("button");
      knopf.type = "button";
      knopf.textContent = `${datumDeutsch(zahlung.datum)} · ${euro(zahlung.betrag)}`;
      knopf.addEventListener("click", () => oeffneZahlung(gespeicherterPosten(posten.id), zahlung));
      return knopf;
    });

  document.getElementById("posten-zahlungen-liste").replaceChildren(...knoepfe);
  document.getElementById("posten-zahlungen").hidden = knoepfe.length === 0;
  pruefePosten(); // der Hinweis zur Minderung hängt von den Zahlungen ab
}

// Ohne Angabe wird ein neuer Posten angelegt, sonst der übergebene bearbeitet
function oeffnePosten(posten) {
  const neu = !posten;

  offenerPosten = posten ?? {
    id: neueId(),
    art: "nebenkosten",
    titel: "",
    betrag: 0,
    minderung: 0,
    mangelId: "",
    faellig: "",
    zahlungen: [],
    erstellt: new Date().toISOString(),
  };

  const felder = postenFormular.elements;
  for (const feld of ["art", "titel", "faellig"]) felder[feld].value = offenerPosten[feld];
  felder.betrag.value = neu ? "" : alsEingabe(offenerPosten.betrag);
  felder.minderung.value = offenerPosten.minderung > 0 ? alsEingabe(offenerPosten.minderung) : "";
  fuelleMangelAuswahl(felder.mangelId, offenerPosten.mangelId);
  zeigeZahlungen();

  document.getElementById("posten-ueberschrift").textContent = neu ? "Neuer Posten" : "Posten bearbeiten";
  document.getElementById("posten-loeschen").hidden = neu;

  postenBeimOeffnen = JSON.stringify(leseFormular(postenFormular));
  postenDialog.showModal();
  postenDialog.scrollTop = 0;
}

async function schliessePosten() {
  const geaendert = JSON.stringify(leseFormular(postenFormular)) !== postenBeimOeffnen;
  if (geaendert && !(await frageVerwerfen())) return;
  postenDialog.close();
}

async function speicherePosten(ereignis) {
  ereignis.preventDefault();

  // Ausgeblendete Felder fehlen in den Daten, dann gilt der Wert hinter dem "="
  const { art, titel, betrag, faellig, minderung = "", mangelId = "" } = leseFormular(postenFormular);
  const posten = {
    ...offenerPosten,
    art,
    titel,
    faellig,
    mangelId,
    betrag: leseBetrag(betrag),
    minderung: leseBetrag(minderung) ?? 0,
    zahlungen: gespeicherterPosten(offenerPosten.id)?.zahlungen ?? [],
    geaendert: new Date().toISOString(),
  };

  try {
    await speichere("posten", posten);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Posten konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  postenDialog.close();
  await aktualisiere();
  zeigeMeldung("Gespeichert");
}

async function loeschePosten() {
  const anzahl = gespeicherterPosten(offenerPosten.id).zahlungen.length;
  const mitZahlungen = anzahl === 0 ? "" : anzahl === 1 ? " mit seiner Zahlung" : ` mit allen ${anzahl} Zahlungen`;
  const sicher = await frage(
    "Posten löschen?",
    `„${nameVomPosten(offenerPosten)}“ wird${mitZahlungen} endgültig gelöscht.`,
    "Löschen"
  );
  if (!sicher) return;

  try {
    await loesche("posten", offenerPosten.id);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Der Posten konnte nicht gelöscht werden.");
    return;
  }

  postenDialog.close();
  await aktualisiere();
  zeigeMeldung("Gelöscht");
}

// ---------- Formular für eine Zahlung ----------

// Was ohne die Zahlung im Formular offen wäre
function restOhneZahlung() {
  const andere = postenZurZahlung.zahlungen.filter((zahlung) => zahlung.id !== offeneZahlung.id);
  return restVon({ ...postenZurZahlung, zahlungen: andere });
}

function pruefeZahlung() {
  const { betrag } = zahlungFormular.elements;
  const cent = leseBetrag(betrag.value);
  betrag.setCustomValidity(cent > 0 ? "" : "Bitte einen Betrag eingeben, z. B. 100,00");

  let danach = "";
  if (cent > 0) {
    const rest = restOhneZahlung() - cent;
    if (rest > 0) danach = `Danach sind noch ${euro(rest)} offen.`;
    else if (rest === 0) danach = "Danach ist der Posten erledigt.";
    else danach = `Das sind ${euro(-rest)} mehr, als offen ist.`;
  }
  document.getElementById("zahlung-danach").textContent = danach;
}

// Ohne Zahlung wird eine neue über den ganzen offenen Betrag vorgeschlagen
function oeffneZahlung(posten, zahlung) {
  const neu = !zahlung;
  postenZurZahlung = posten;
  offeneZahlung = zahlung ?? { id: neueId(), datum: heute(), betrag: restVon(posten) };

  const { betrag, datum } = zahlungFormular.elements;
  betrag.value = alsEingabe(offeneZahlung.betrag);
  datum.value = offeneZahlung.datum;
  datum.max = heute(); // hier steht nur, was wirklich schon geflossen ist
  pruefeZahlung();

  document.getElementById("zahlung-ueberschrift").textContent =
    neu ? RICHTUNGEN[richtungVon(posten)].erledigt : "Zahlung bearbeiten";
  document.getElementById("zahlung-posten").textContent = nameVomPosten(posten);
  document.getElementById("zahlung-loeschen").hidden = neu;

  zahlungBeimOeffnen = JSON.stringify(leseFormular(zahlungFormular));
  zahlungDialog.showModal();
  zahlungDialog.scrollTop = 0;
}

async function schliesseZahlung() {
  const geaendert = JSON.stringify(leseFormular(zahlungFormular)) !== zahlungBeimOeffnen;
  if (geaendert && !(await frageVerwerfen())) return;
  zahlungDialog.close();
}

// Zahlungen stecken im Posten, gespeichert wird deshalb immer der ganze Posten
async function speichereZahlungen(zahlungen, erfolg) {
  try {
    await speichere("posten", { ...postenZurZahlung, zahlungen, geaendert: new Date().toISOString() });
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Die Zahlung konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  }

  zahlungDialog.close();
  await aktualisiere();
  zeigeMeldung(erfolg);
}

async function speichereZahlung(ereignis) {
  ereignis.preventDefault();

  const { betrag, datum } = leseFormular(zahlungFormular);
  const neue = { ...offeneZahlung, betrag: leseBetrag(betrag), datum };
  const andere = postenZurZahlung.zahlungen.filter((zahlung) => zahlung.id !== neue.id);
  await speichereZahlungen([...andere, neue], "Gespeichert");
}

async function loescheZahlung() {
  const was = `Die Zahlung über ${euro(offeneZahlung.betrag)} vom ${datumDeutsch(offeneZahlung.datum)}`;
  const sicher = await frage("Zahlung löschen?", `${was} wird gelöscht. Der Posten bleibt.`, "Löschen");
  if (!sicher) return;
  await speichereZahlungen(postenZurZahlung.zahlungen.filter((zahlung) => zahlung.id !== offeneZahlung.id), "Gelöscht");
}

// ---------- Knöpfe verbinden ----------

document.getElementById("posten-neu").addEventListener("click", () => oeffnePosten());
document.getElementById("posten-abbrechen").addEventListener("click", schliessePosten);
document.getElementById("posten-loeschen").addEventListener("click", loeschePosten);
postenFormular.addEventListener("input", pruefePosten);
postenFormular.addEventListener("submit", speicherePosten);
postenDialog.addEventListener("cancel", (ereignis) => {
  ereignis.preventDefault();
  schliessePosten();
});

document.getElementById("zahlung-abbrechen").addEventListener("click", schliesseZahlung);
document.getElementById("zahlung-loeschen").addEventListener("click", loescheZahlung);
zahlungFormular.addEventListener("input", pruefeZahlung);
zahlungFormular.addEventListener("submit", speichereZahlung);
zahlungDialog.addEventListener("cancel", (ereignis) => {
  ereignis.preventDefault();
  schliesseZahlung();
});
