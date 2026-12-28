// ---------- Reiter ----------
// Welche Seite offen ist, steht hinten in der Adresse, z. B. "#chronik".
// So bleibt der Reiter auch nach dem Neuladen erhalten.

const seiten = ["maengel", "chronik", "mehr"];

function zeigeSeite() {
  const gewuenscht = location.hash.slice(1); // "#chronik" wird zu "chronik"
  const aktiv = seiten.includes(gewuenscht) ? gewuenscht : "maengel";

  for (const name of seiten) {
    document.getElementById("seite-" + name).hidden = name !== aktiv;

    const reiter = document.querySelector(`.reiter a[href="#${name}"]`);
    if (name === aktiv) {
      reiter.setAttribute("aria-current", "page");
    } else {
      reiter.removeAttribute("aria-current");
    }
  }

  document.querySelector("main").scrollTop = 0;
}

window.addEventListener("hashchange", zeigeSeite);
zeigeSeite();

// ---------- Kurze Meldung ----------

const meldung = document.getElementById("meldung");
let meldungTimer;

function zeigeMeldung(text) {
  meldung.textContent = text;
  meldung.classList.add("sichtbar");
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(() => meldung.classList.remove("sichtbar"), 2500);
}

// ---------- Rückfrage ----------
// Öffnet ein kleines Fenster und wartet auf die Antwort: true heißt Ja.
// Ist der Text für "nein" leer, gibt es nur einen Knopf.
// Bei "gefahr" ist der Ja-Knopf rot, z. B. beim Löschen.

const frageDialog = document.getElementById("frage");

function frage(titel, text, ja, nein = "Abbrechen", gefahr = nein !== "") {
  document.getElementById("frage-titel").textContent = titel;
  document.getElementById("frage-text").textContent = text;
  document.getElementById("frage-ja").textContent = ja;
  document.getElementById("frage-ja").classList.toggle("gefahr", gefahr);
  document.getElementById("frage-nein").textContent = nein;
  document.getElementById("frage-nein").hidden = nein === "";

  frageDialog.returnValue = "";
  frageDialog.showModal();
  return new Promise((antwort) => {
    frageDialog.addEventListener("close", () => antwort(frageDialog.returnValue === "ja"), { once: true });
  });
}

function zeigeFehler(text) {
  return frage("Das hat nicht geklappt", text, "OK", "");
}

// ---------- Eindeutige Nummer ----------
// Jeder Mangel und jedes Foto bekommt eine zufällige Nummer, die es nur einmal gibt.
// (crypto.randomUUID() wäre kürzer, läuft aber nicht beim Testen übers WLAN.)

function neueId() {
  const zahlen = crypto.getRandomValues(new Uint8Array(16));
  return [...zahlen].map((zahl) => zahl.toString(16).padStart(2, "0")).join("");
}

// ---------- Datum ----------
// Gespeichert wird "2026-01-31" (lässt sich gut sortieren), angezeigt "31.01.2026".

function heute() {
  return new Date().toLocaleDateString("sv-SE"); // Schweden schreibt das Datum genau so
}

function datumDeutsch(datum) {
  return datum.split("-").reverse().join(".");
}

// ---------- Formulare ----------

function leseFormular(formular) {
  const daten = Object.fromEntries(new FormData(formular));
  for (const feld in daten) daten[feld] = daten[feld].trim();
  return daten;
}

function frageVerwerfen() {
  return frage("Änderungen verwerfen?", "Deine Eingaben sind noch nicht gespeichert.", "Verwerfen", "Weiter bearbeiten");
}

// ---------- Daten laden und anzeigen ----------
// Nach jeder Änderung wird alles neu geladen und neu gezeichnet. Das ist einfach und sicher.

let alleMaengel = [];
let alleEintraege = [];

async function aktualisiere() {
  try {
    alleMaengel = await ladeAlle("maengel");
    alleEintraege = await ladeAlle("chronik");
  } catch (fehler) {
    console.error(fehler);
    await zeigeFehler("Deine Daten konnten nicht geladen werden. Lade die App neu. Im privaten Modus kann das Speichern gesperrt sein.");
    return;
  }

  alleMaengel.sort(behobeneNachUnten);
  zeigeMaengel();
  zeigeChronik();
  if (mangelDialog.open) zeigeEintraegeZumMangel();
}

// Startet, sobald alle Dateien geladen sind
document.addEventListener("DOMContentLoaded", aktualisiere);

// ---------- Installieren und Offline ----------

// Startet den Helfer, der die App offline verfügbar macht (geht nur über https oder localhost)
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch((fehler) => console.warn("Offline geht nicht:", fehler));
}

// Bittet den Browser, die Daten nicht von selbst aufzuräumen, wenn der Platz knapp wird
navigator.storage?.persist?.();

// Auf dem Handy im Browser: zeigen, wie man die App installiert
function zeigeInstallationsTipp() {
  const installiert = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const iphone = /iPhone|iPad/.test(navigator.userAgent);
  const android = /Android/.test(navigator.userAgent);
  if (installiert || !isSecureContext || !(iphone || android)) return;

  const weg = iphone
    ? "Tippe in Safari auf „Teilen“ und dann auf „Zum Home-Bildschirm“."
    : "Tippe im Browsermenü auf „App installieren“ oder „Zum Startbildschirm hinzufügen“.";
  const tipp = document.getElementById("installieren");
  tipp.textContent = `Installiere die App, bevor du Daten einträgst. ${weg}`;
  tipp.hidden = false;
}

zeigeInstallationsTipp();
