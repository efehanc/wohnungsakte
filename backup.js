// ---------- Backup ----------
// Ein Backup ist eine einzige Textdatei (JSON) mit allen Mängeln, Fotos und
// Chronik-Einträgen. ACHTUNG: Darin stehen echte Daten, sie gehört nie auf GitHub.

const BACKUP_VERSION = 1; // erhöhen, wenn sich der Aufbau der Datei ändert
const FOTO_ANFANG = "data:image/jpeg;base64,"; // so beginnt jedes Foto als Text

const sichernKnopf = document.getElementById("backup-sichern");
const backupAuswahl = document.getElementById("backup-datei");

function zaehle(maengel, eintraege) {
  return (
    (maengel === 1 ? "1 Mangel" : `${maengel} Mängel`) + " und " +
    (eintraege === 1 ? "1 Chronik-Eintrag" : `${eintraege} Chronik-Einträge`)
  );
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
  const maengel = await ladeAlle("maengel");
  const chronik = await ladeAlle("chronik");

  for (const mangel of maengel) {
    const fotos = [];
    for (const foto of mangel.fotos ?? []) {
      fotos.push({ ...foto, bild: await fotoAlsText(foto.bild) });
    }
    mangel.fotos = fotos;
  }

  const inhalt = {
    app: "wohnungsakte",
    version: BACKUP_VERSION,
    erstellt: new Date().toISOString(),
    maengel,
    chronik,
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
  if (alleMaengel.length + alleEintraege.length === 0) {
    await frage("Noch nichts zu sichern", "Lege zuerst einen Mangel oder einen Chronik-Eintrag an.", "OK", "");
    return;
  }

  let datei;
  sichernKnopf.disabled = true;
  zeigeMeldung("Backup wird vorbereitet …");
  try {
    datei = await baueBackup();
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Das Backup konnte nicht erstellt werden. Lade die App neu und versuche es noch einmal.");
    return;
  } finally {
    sichernKnopf.disabled = false;
  }

  const inhalt = `${zaehle(alleMaengel.length, alleEintraege.length)}, ${groesseDeutsch(datei.size)}.`;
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

function istGueltig(eintrag, textFelder) {
  return textFelder.every((feld) => typeof eintrag?.[feld] === "string") &&
    /^\d{4}-\d{2}-\d{2}$/.test(eintrag.datum);
}

function istGueltigerMangel(mangel) {
  return istGueltig(mangel, ["id", "titel", "raum", "datum", "status", "beschreibung", "erstellt"]) &&
    Object.hasOwn(STATUS, mangel.status) &&
    Array.isArray(mangel.fotos) &&
    mangel.fotos.every((foto) => typeof foto?.id === "string" && String(foto.bild).startsWith(FOTO_ANFANG));
}

function istGueltigerEintrag(eintrag) {
  return istGueltig(eintrag, ["id", "art", "titel", "kontakt", "datum", "uhrzeit", "mangelId", "text", "erstellt"]) &&
    Object.hasOwn(ARTEN, eintrag.art);
}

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
  if (
    !Array.isArray(inhalt.maengel) || !inhalt.maengel.every(istGueltigerMangel) ||
    !Array.isArray(inhalt.chronik) || !inhalt.chronik.every(istGueltigerEintrag)
  ) {
    throw new Error("Die Backup-Datei ist beschädigt. Es wurde nichts übernommen.");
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
    const maengel = wasFehlt(backup.maengel, alleMaengel);
    const chronik = wasFehlt(backup.chronik, alleEintraege);

    if (maengel.length + chronik.length === 0) {
      await frage("Schon alles da", "Dieses Backup enthält nichts, was hier fehlt oder neuer ist.", "OK", "");
      return;
    }

    const einlesen = await frage(
      "Backup einlesen?",
      `Neu oder aktueller: ${zaehle(maengel.length, chronik.length)}. Alles andere auf diesem Gerät bleibt, wie es ist.`,
      "Einlesen", "Abbrechen", false
    );
    if (!einlesen) return;

    for (const mangel of maengel) {
      for (const foto of mangel.fotos) foto.bild = await textAlsFoto(foto.bild);
    }
    await speichereMehrere({ maengel, chronik });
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
