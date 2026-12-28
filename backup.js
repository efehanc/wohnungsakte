// ---------- Backup ----------
// Ein Backup ist eine einzige Textdatei (JSON) mit allem, was in der Datenbank
// steht, auch den Fotos. ACHTUNG: Das sind echte Daten, sie gehören nie auf GitHub.

const BACKUP_VERSION = 2; // erhöhen, wenn sich der Aufbau der Datei ändert (2: Geld und Zähler)
const FOTO_MUSTER = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/; // so sieht jedes Foto als Text aus

const sichernKnopf = document.getElementById("backup-sichern");
const backupAuswahl = document.getElementById("backup-datei");

// Ergibt z. B. "1 Mangel, 3 Chronik-Einträge und 2 Posten". Was leer ist, fehlt.
function zaehle({ maengel, chronik, posten, kosten, zaehler, staende, abrechnungen, einstellungen }) {
  const teile = [];
  if (maengel.length > 0) teile.push(maengel.length === 1 ? "1 Mangel" : `${maengel.length} Mängel`);
  if (chronik.length > 0) teile.push(chronik.length === 1 ? "1 Chronik-Eintrag" : `${chronik.length} Chronik-Einträge`);
  if (posten.length > 0) teile.push(`${posten.length} Posten beim Geld`);
  if (kosten.length > 0) teile.push(`${kosten.length} regelmäßige Kosten`);
  if (zaehler.length > 0) teile.push(`${zaehler.length} Zähler`);
  if (staende.length > 0) teile.push(staende.length === 1 ? "1 Zählerstand" : `${staende.length} Zählerstände`);
  if (abrechnungen.length > 0) teile.push(abrechnungen.length === 1 ? "1 Abrechnung" : `${abrechnungen.length} Abrechnungen`);
  if (einstellungen.some(({ id }) => id === "miete")) teile.push("die monatliche Miete");
  if (einstellungen.some(({ id }) => id === "wg")) teile.push("das WG-Konto");
  return new Intl.ListFormat("de").format(teile);
}

// Alles, was gerade gespeichert ist, nach Bereichen: { maengel: [...], chronik: [...], ... }
async function ladeAlles() {
  const daten = {};
  for (const bereich of BEREICHE) daten[bereich] = await ladeAlle(bereich);
  return daten;
}

function groesseDeutsch(bytes) {
  const mb = bytes / 1_000_000;
  if (mb < 0.1) return "unter 0,1\u00a0MB"; // \u00a0 hält Zahl und MB in einer Zeile
  return mb.toLocaleString("de-DE", { maximumFractionDigits: 1 }) + "\u00a0MB";
}

function zeigeLetztesBackup() {
  const datum = localStorage.getItem("letztesBackup");
  document.getElementById("backup-stand").textContent =
    datum ? `Letztes Backup: ${datumDeutsch(datum)}` : "Noch kein Backup gemacht.";
}

// ---------- Sichern ----------

// In einer Textdatei kann kein Bild stecken, also wird es in Text umgewandelt
function fotoAlsText(bild) {
  return new Promise((fertig, fehler) => {
    const leser = new FileReader();
    leser.onload = () => fertig(leser.result);
    leser.onerror = () => fehler(leser.error);
    leser.readAsDataURL(bild);
  });
}

async function baueBackup() {
  const daten = await ladeAlles();

  for (const eintrag of [...daten.maengel, ...daten.staende]) {
    const fotos = [];
    for (const foto of eintrag.fotos ?? []) {
      fotos.push({ ...foto, bild: await fotoAlsText(foto.bild) });
    }
    eintrag.fotos = fotos;
  }

  const inhalt = {
    app: "wohnungsakte",
    version: BACKUP_VERSION,
    erstellt: new Date().toISOString(),
    ...daten,
  };
  return new File([JSON.stringify(inhalt)], `wohnungsakte-backup-${heute()}.json`, { type: "application/json" });
}

// Am Handy öffnet sich das Teilen-Menü (z. B. "In Dateien sichern"), sonst ein normaler Download.
// Ergibt false, wenn abgebrochen wurde.
async function gibDateiWeiter(datei) {
  const amHandy = matchMedia("(pointer: coarse)").matches;

  if (amHandy && navigator.canShare?.({ files: [datei] })) {
    try {
      await navigator.share({ files: [datei] });
      return true;
    } catch (fehler) {
      if (fehler.name === "AbortError") return false;
      console.warn("Teilen ging nicht, also Download:", fehler);
    }
  }

  const link = document.createElement("a");
  link.href = URL.createObjectURL(datei);
  link.download = datei.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return true;
}

async function sichereBackup() {
  if (alleMaengel.length + alleEintraege.length + allePosten.length + alleZaehler.length + alleAbrechnungen.length === 0 && !monatsmiete && !wgKonto) {
    await frage("Noch nichts zu sichern", "Trage zuerst etwas ein, zum Beispiel einen Mangel.", "OK", "");
    return;
  }

  let datei, inhalt;
  sichernKnopf.disabled = true;
  zeigeMeldung("Backup wird vorbereitet …");
  try {
    datei = await baueBackup();
    inhalt = `${zaehle(await ladeAlles())}, ${groesseDeutsch(datei.size)}.`;
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Das Backup konnte nicht erstellt werden. Lade die App neu und versuche es noch einmal.");
    return;
  } finally {
    sichernKnopf.disabled = false;
  }

  const sichern = await frage(
    "Backup ist fertig",
    `${inhalt} Die Datei enthält deine Daten und Fotos lesbar. Bewahre sie privat auf.`,
    "Datei sichern", "Abbrechen", false
  );
  if (!sichern || !(await gibDateiWeiter(datei))) return;

  localStorage.setItem("letztesBackup", heute());
  zeigeLetztesBackup();
  zeigeMeldung("Backup-Datei erstellt");
}

// ---------- Datei prüfen ----------
// Es könnte eine falsche oder beschädigte Datei sein. Dann wird gar nichts übernommen.

function hatTexte(eintrag, textFelder) {
  return textFelder.every((feld) => typeof eintrag?.[feld] === "string");
}

const DATUM_MUSTER = /^\d{4}-\d{2}-\d{2}$/;
const MONAT_MUSTER = /^20\d{2}-(0[1-9]|1[0-2])$/;

function istGueltig(eintrag, textFelder) {
  return hatTexte(eintrag, textFelder) && DATUM_MUSTER.test(eintrag.datum);
}

function istGanzeZahl(zahl) {
  return Number.isInteger(zahl) && zahl >= 0;
}

function hatGueltigeFotos(eintrag) {
  return Array.isArray(eintrag.fotos) &&
    eintrag.fotos.every((foto) => typeof foto?.id === "string" && FOTO_MUSTER.test(foto.bild));
}

function istGueltigerMangel(mangel) {
  return istGueltig(mangel, ["id", "titel", "raum", "datum", "status", "beschreibung", "erstellt"]) &&
    Object.hasOwn(STATUS, mangel.status) &&
    hatGueltigeFotos(mangel);
}

function istGueltigerEintrag(eintrag) {
  return istGueltig(eintrag, ["id", "art", "titel", "kontakt", "datum", "uhrzeit", "mangelId", "text", "erstellt"]) &&
    Object.hasOwn(ARTEN, eintrag.art);
}

function istGueltigerPosten(posten) {
  return hatTexte(posten, ["id", "art", "titel", "faellig", "mangelId", "erstellt"]) &&
    Object.hasOwn(POSTENARTEN, posten.art) &&
    (posten.faellig === "" || DATUM_MUSTER.test(posten.faellig)) &&
    istGanzeZahl(posten.betrag) && posten.betrag > 0 &&
    istGanzeZahl(posten.minderung) && posten.minderung <= posten.betrag &&
    Array.isArray(posten.zahlungen) &&
    posten.zahlungen.every((zahlung) =>
      istGueltig(zahlung, ["id", "datum"]) && istGanzeZahl(zahlung.betrag) && zahlung.betrag > 0
    );
}

function istGueltigerZaehler(zaehler) {
  return hatTexte(zaehler, ["id", "art", "ort", "nummer", "einheit", "erstellt"]) &&
    Object.hasOwn(ZAEHLERARTEN, zaehler.art) &&
    EINHEITEN.includes(zaehler.einheit);
}

function istGueltigerStand(stand) {
  return istGueltig(stand, ["id", "zaehlerId", "datum", "erstellt"]) &&
    istGanzeZahl(stand.wert) &&
    hatGueltigeFotos(stand);
}

function istGueltigeAbrechnung(abrechnung) {
  return hatTexte(abrechnung, ["id", "name", "erstellt"]) &&
    istGanzeZahl(abrechnung.abschlag) && istGanzeZahl(abrechnung.festkosten) &&
    Array.isArray(abrechnung.preise) &&
    abrechnung.preise.every((eintrag) =>
      hatTexte(eintrag, ["zaehlerId"]) && istGanzeZahl(eintrag.preis) && istGanzeZahl(eintrag.faktor)
    );
}

function hatGueltigeAufteilung({ aufteilung, anteilA }) {
  return ["halb", "a", "b", "eigen"].includes(aufteilung) && istGanzeZahl(anteilA);
}

function sindGueltigeKosten(kosten) {
  return hatTexte(kosten, ["id", "name", "turnus", "erstellt"]) &&
    Object.hasOwn(TURNUS, kosten.turnus) &&
    istGanzeZahl(kosten.betrag) && kosten.betrag > 0 &&
    hatGueltigeAufteilung(kosten);
}

function istGueltigeMiete(miete) {
  return hatTexte(miete, ["naechster", "erstellt"]) && MONAT_MUSTER.test(miete.naechster) &&
    istGanzeZahl(miete.betrag) && miete.betrag > 0 &&
    istGanzeZahl(miete.tag) && miete.tag >= 1 && miete.tag <= 28 &&
    hatGueltigeAufteilung(miete);
}

function istGueltigesWgKonto(konto) {
  return hatTexte(konto, ["standDatum", "nameA", "nameB", "nachzahlungMonat", "erstellt"]) &&
    DATUM_MUSTER.test(konto.standDatum) &&
    (konto.nachzahlungMonat === "" ? konto.nachzahlung === 0 : MONAT_MUSTER.test(konto.nachzahlungMonat)) &&
    [konto.stand, konto.vonA, konto.vonB, konto.nachzahlung].every(istGanzeZahl);
}

function istGueltigeEinstellung(eintrag) {
  if (eintrag?.id === "miete") return istGueltigeMiete(eintrag);
  return eintrag?.id === "wg" && istGueltigesWgKonto(eintrag);
}

const PRUEFUNGEN = {
  maengel: istGueltigerMangel,
  chronik: istGueltigerEintrag,
  posten: istGueltigerPosten,
  kosten: sindGueltigeKosten,
  zaehler: istGueltigerZaehler,
  staende: istGueltigerStand,
  abrechnungen: istGueltigeAbrechnung,
  einstellungen: istGueltigeEinstellung,
};

async function leseBackup(datei) {
  let inhalt;
  try {
    inhalt = JSON.parse(await datei.text());
  } catch {
    throw new Error("Das ist keine lesbare Backup-Datei.");
  }

  if (inhalt?.app !== "wohnungsakte") {
    throw new Error("Diese Datei ist kein Backup der Wohnungsakte.");
  }
  if (inhalt.version > BACKUP_VERSION) {
    throw new Error("Das Backup stammt aus einer neueren Version der App. Lade die App neu und versuche es noch einmal.");
  }
  if (inhalt.version === 1) {
    // Backups aus Stufe 1 kennen diese Bereiche noch nicht
    for (const bereich of ["posten", "kosten", "zaehler", "staende", "abrechnungen", "einstellungen"]) inhalt[bereich] = [];
  }
  for (const bereich of BEREICHE) {
    if (!Array.isArray(inhalt[bereich]) || !inhalt[bereich].every(PRUEFUNGEN[bereich])) {
      throw new Error("Die Backup-Datei ist beschädigt. Es wurde nichts übernommen.");
    }
  }
  return inhalt;
}

// ---------- Einlesen ----------
// Es wird nur ergänzt, nie gelöscht. Gibt es einen Eintrag doppelt, gewinnt die neuere Fassung.

function zuletztGeaendert(eintrag) {
  return eintrag.geaendert ?? eintrag.erstellt;
}

function wasFehlt(ausBackup, vorhandene) {
  const bekannt = new Map(vorhandene.map((eintrag) => [eintrag.id, eintrag]));
  return ausBackup.filter((eintrag) => {
    const alt = bekannt.get(eintrag.id);
    return !alt || zuletztGeaendert(eintrag) > zuletztGeaendert(alt);
  });
}

async function textAlsFoto(text) {
  try {
    return await (await fetch(text)).blob();
  } catch {
    throw new Error("Ein Foto im Backup ist beschädigt. Es wurde nichts übernommen.");
  }
}

async function liesBackupEin() {
  const datei = backupAuswahl.files[0];
  if (!datei) return;

  try {
    const backup = await leseBackup(datei);
    const vorhanden = await ladeAlles();
    const neu = {};
    for (const bereich of BEREICHE) neu[bereich] = wasFehlt(backup[bereich], vorhanden[bereich]);

    if (BEREICHE.every((bereich) => neu[bereich].length === 0)) {
      await frage("Schon alles da", "Dieses Backup enthält nichts, was hier fehlt oder neuer ist.", "OK", "");
      return;
    }

    const einlesen = await frage(
      "Backup einlesen?",
      `Neu oder aktueller: ${zaehle(neu)}. Alles andere auf diesem Gerät bleibt, wie es ist.`,
      "Einlesen", "Abbrechen", false
    );
    if (!einlesen) return;

    for (const eintrag of [...neu.maengel, ...neu.staende]) {
      for (const foto of eintrag.fotos) foto.bild = await textAlsFoto(foto.bild);
    }
    await speichereMehrere(neu, true);
  } catch (fehler) {
    console.warn("Backup nicht eingelesen:", fehler);
    // Eigene Meldungen von oben sind verständlich, technische vom Browser nicht
    const verstaendlich = fehler.constructor === Error;
    await zeigeFehler(verstaendlich ? fehler.message : "Das Backup konnte nicht gespeichert werden. Vielleicht ist der Speicher auf dem Gerät voll.");
    return;
  } finally {
    backupAuswahl.value = ""; // damit man dieselbe Datei noch einmal wählen kann
  }

  await aktualisiere();
  zeigeMeldung("Backup eingelesen");
}

// ---------- Knöpfe verbinden ----------

sichernKnopf.addEventListener("click", sichereBackup);
document.getElementById("backup-einlesen").addEventListener("click", () => backupAuswahl.click());
backupAuswahl.addEventListener("change", liesBackupEin);
zeigeLetztesBackup();
