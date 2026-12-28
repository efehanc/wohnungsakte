// ---------- PDF-Export ----------
// Die App baut eine eigene Druckansicht (im Bereich "druck" in index.html).
// Man sieht sie nur beim Drucken. Das PDF macht dann das Gerät selbst.

const pdfDialog = document.getElementById("pdf-dialog");
const pdfFormular = document.getElementById("pdf-formular");
const druck = document.getElementById("druck");

// ---------- Was kommt ins PDF? ----------
// "auswahl" ist "alle", "offen" (ohne behobene) oder die Nummer eines Mangels

function waehleMaengel(auswahl) {
  if (auswahl === "alle") return alleMaengel;
  if (auswahl === "offen") return alleMaengel.filter((mangel) => mangel.status !== "behoben");
  return alleMaengel.filter((mangel) => mangel.id === auswahl);
}

function waehleEintraege(auswahl, maengel) {
  const nurEinMangel = auswahl !== "alle" && auswahl !== "offen";

  return alleEintraege
    .filter((eintrag) => {
      if (maengel.some((mangel) => mangel.id === eintrag.mangelId)) return true;
      // Einträge ohne Mangel kommen nur mit, wenn es nicht um einen einzelnen Mangel geht
      const ohneMangel = !alleMaengel.some((mangel) => mangel.id === eintrag.mangelId);
      return ohneMangel && !nurEinMangel;
    })
    .sort(neuesteZuerst)
    .reverse(); // im PDF liest man von alt nach neu
}

// ---------- Druckansicht bauen ----------

function baue(art, text, klasse = "") {
  const element = document.createElement(art);
  element.textContent = text;
  element.className = klasse;
  return element;
}

function baueMangel(mangel, nummer) {
  const kopf = baue("div", "", "druck-kopf");
  kopf.append(
    baue("h3", `${nummer + 1}. ${mangel.titel}`),
    baue("p", [
      mangel.raum,
      `Festgestellt am ${datumDeutsch(mangel.datum)}`,
      `Status: ${STATUS[mangel.status]}`,
    ].filter(Boolean).join(" · "), "druck-info")
  );

  const teil = baue("article", "", "druck-teil");
  teil.append(kopf);
  if (mangel.beschreibung) teil.append(baue("p", mangel.beschreibung, "druck-text"));

  for (const [stelle, foto] of (mangel.fotos ?? []).entries()) {
    const bild = document.createElement("img");
    bild.src = bildAdresse(foto);
    bild.alt = "";

    const datum = new Date(foto.hinzugefuegt).toLocaleDateString("de-DE", { dateStyle: "medium" });
    const rahmen = document.createElement("figure");
    rahmen.append(bild, baue("figcaption", `Foto ${stelle + 1}, hinzugefügt am ${datum}`));
    teil.append(rahmen);
  }
  return teil;
}

function baueEintrag(eintrag) {
  const mangel = alleMaengel.find((m) => m.id === eintrag.mangelId);

  const teil = baue("article", "", "druck-teil druck-kopf");
  teil.append(
    baue("p", `${zeitDeutsch(eintrag)} · ${artMitKontakt(eintrag)}`, "druck-info"),
    baue("h3", eintrag.titel)
  );
  if (eintrag.text) teil.append(baue("p", eintrag.text, "druck-text"));
  if (mangel) teil.append(baue("p", `Zu Mangel: ${mangel.titel}`, "druck-info"));
  return teil;
}

async function baueDruckansicht(maengel, eintraege, wohnung) {
  druck.replaceChildren(baue("h1", "Wohnungsakte"));
  if (wohnung) druck.append(baue("p", wohnung, "druck-wohnung"));
  druck.append(baue("p", `Erstellt am ${datumDeutsch(heute())}`, "druck-info"));

  if (maengel.length > 0) druck.append(baue("h2", "Mängel"), ...maengel.map(baueMangel));
  if (eintraege.length > 0) druck.append(baue("h2", "Chronik"), ...eintraege.map(baueEintrag));

  // Erst weitermachen, wenn alle Fotos bereit sind, sonst fehlen sie im PDF
  await Promise.all([...druck.querySelectorAll("img")].map((bild) => bild.decode()));
}

// ---------- Ablauf ----------

function druckHinweis() {
  if (/iPhone|iPad/.test(navigator.userAgent)) {
    return "Gleich öffnet sich die Druckansicht. Tippe dort auf das Teilen-Symbol und dann auf „In Dateien sichern“.";
  }
  if (/Android/.test(navigator.userAgent)) {
    return "Gleich öffnet sich die Druckansicht. Wähle dort als Drucker „Als PDF speichern“.";
  }
  return "Gleich öffnet sich das Druckfenster. Wähle dort „Als PDF sichern“ oder „Als PDF speichern“.";
}

async function oeffnePdfAuswahl() {
  if (alleMaengel.length + alleEintraege.length === 0) {
    await frage("Noch nichts zu exportieren", "Lege zuerst einen Mangel oder einen Chronik-Eintrag an.", "OK", "");
    return;
  }

  pdfFormular.elements.auswahl.replaceChildren(
    new Option("Alle Mängel", "alle"),
    new Option("Nur nicht behobene", "offen"),
    ...alleMaengel.map((mangel) => new Option("Nur: " + mangel.titel, mangel.id))
  );
  pdfFormular.elements.wohnung.value = localStorage.getItem("pdfWohnung") ?? "";
  pdfDialog.showModal();
}

async function exportierePdf(ereignis) {
  ereignis.preventDefault();

  const { auswahl, chronik, wohnung } = leseFormular(pdfFormular);
  localStorage.setItem("pdfWohnung", wohnung); // beim nächsten Mal schon ausgefüllt

  const maengel = waehleMaengel(auswahl);
  const eintraege = chronik === "mit" ? waehleEintraege(auswahl, maengel) : [];
  if (maengel.length + eintraege.length === 0) {
    await frage("Das PDF wäre leer", "Zu dieser Auswahl gibt es keine Einträge.", "OK", "");
    return;
  }

  try {
    await baueDruckansicht(maengel, eintraege, wohnung);
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Ein Foto konnte nicht geladen werden. Lade die App neu und versuche es noch einmal.");
    return;
  }

  const weiter = await frage("PDF ist bereit", druckHinweis(), "Druckansicht öffnen", "Abbrechen", false);
  if (!weiter) return;

  pdfDialog.close();
  document.title = `Wohnungsakte ${heute()}`; // daraus wird der Dateiname
  window.print();
}

window.addEventListener("afterprint", () => {
  document.title = "Wohnungsakte";
});

// ---------- Knöpfe verbinden ----------

document.getElementById("pdf-oeffnen").addEventListener("click", oeffnePdfAuswahl);
document.getElementById("pdf-abbrechen").addEventListener("click", () => pdfDialog.close());
pdfFormular.addEventListener("submit", exportierePdf);
