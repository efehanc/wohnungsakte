// ---------- Anmeldung ----------
// Wer angemeldet ist, teilt seine Daten über eine Datenbank bei Google (Firebase).
// Ohne Anmeldung bleibt alles nur auf diesem Gerät.

// Beides darf öffentlich sein: Es sagt nur, WELCHE Datenbank gemeint ist. Wer hineindarf,
// entscheiden die Regeln in Firebase. Passwörter stehen nie im Code.
const FIREBASE = {
  projekt: "wohnungsakte-784dd",
  schluessel: "AIzaSyAChk50OWPFPmqGjUPeGuXMqAGP6T-kAaw",
};

// Fehler, deren Text man so anzeigen kann
class VerstaendlicherFehler extends Error {}

const ANMELDE_FEHLER = {
  INVALID_LOGIN_CREDENTIALS: "E-Mail-Adresse oder Passwort stimmt nicht.",
  INVALID_EMAIL: "Diese E-Mail-Adresse gibt es so nicht.",
  USER_DISABLED: "Dieser Zugang ist gesperrt.",
  TOO_MANY_ATTEMPTS_TRY_LATER: "Zu viele Versuche. Warte ein paar Minuten und versuche es dann noch einmal.",
};

const anmeldeDialog = document.getElementById("anmelde-dialog");
const anmeldeFormular = document.getElementById("anmelde-formular");
const anmeldeKnopf = anmeldeFormular.querySelector("[type=submit]");

// ---------- Sitzung ----------
// Nach dem Anmelden gibt Firebase uns zwei Dinge: einen Schlüssel, der lange gilt und auf dem
// Gerät bleibt, und einen Ausweis, der nur eine Stunde gilt und bei jeder Anfrage mitgeht.

let ausweis; // { text, bis }

function sitzung() {
  return JSON.parse(localStorage.getItem("sitzung")); // null, wenn niemand angemeldet ist
}

function istAngemeldet() {
  return sitzung() !== null;
}

function merkeAusweis(text, sekunden) {
  ausweis = { text, bis: Date.now() + (Number(sekunden) - 60) * 1000 }; // eine Minute Reserve
}

async function frageAnmeldedienst(adresse, inhalt) {
  const antwort = await fetch(`${adresse}?key=${FIREBASE.schluessel}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(inhalt),
    signal: AbortSignal.timeout(20_000),
  });
  const daten = await antwort.json();
  if (antwort.ok) return daten;

  const grund = String(daten.error?.message).split(" ")[0];
  throw new VerstaendlicherFehler(ANMELDE_FEHLER[grund] ?? "Die Anmeldung ist gerade nicht möglich. Versuche es später noch einmal.");
}

// Ergibt einen gültigen Ausweis und holt bei Bedarf einen neuen
async function holeAusweis() {
  if (ausweis && Date.now() < ausweis.bis) return ausweis.text;

  const antwort = await fetch(`https://securetoken.googleapis.com/v1/token?key=${FIREBASE.schluessel}`, {
    method: "POST",
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: sitzung()?.schluessel }),
    signal: AbortSignal.timeout(20_000),
  });
  if (antwort.status === 400) {
    // Passiert zum Beispiel, wenn das Passwort geändert wurde
    throw new VerstaendlicherFehler("Deine Anmeldung gilt nicht mehr. Melde dich ab und wieder an.");
  }
  if (!antwort.ok) throw new Error(`Ausweis: Antwort ${antwort.status}`);

  const daten = await antwort.json();
  if (istAngemeldet()) {
    localStorage.setItem("sitzung", JSON.stringify({ ...sitzung(), schluessel: daten.refresh_token }));
  }
  merkeAusweis(daten.id_token, daten.expires_in);
  return ausweis.text;
}

// ---------- Anmelden ----------

function oeffneAnmeldung() {
  anmeldeFormular.reset();
  setzeAnmeldeHinweis("");
  anmeldeDialog.showModal();
}

function setzeAnmeldeHinweis(text) {
  document.getElementById("anmelde-hinweis").textContent = text;
}

function textZumFehler(fehler) {
  if (fehler instanceof VerstaendlicherFehler) return fehler.message;
  return "Keine Verbindung. Prüfe dein Internet und versuche es noch einmal.";
}

async function meldeAn(ereignis) {
  ereignis.preventDefault();
  const { mail, passwort } = anmeldeFormular.elements;

  anmeldeKnopf.disabled = true;
  setzeAnmeldeHinweis("Einen Moment …");
  try {
    const daten = await frageAnmeldedienst("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword", {
      email: mail.value.trim(),
      password: passwort.value,
      returnSecureToken: true,
    });
    setzeAnmeldeHinweis("");
    if (!(await darfHochladen())) return;

    localStorage.setItem("sitzung", JSON.stringify({ mail: daten.email, schluessel: daten.refreshToken }));
    merkeAusweis(daten.idToken, daten.expiresIn);
    await beginneAbgleich(); // steht in abgleich.js
  } catch (fehler) {
    console.warn("Anmeldung:", fehler);
    setzeAnmeldeHinweis(textZumFehler(fehler));
    return;
  } finally {
    passwort.value = ""; // nie länger behalten als nötig
    anmeldeKnopf.disabled = false;
  }

  anmeldeDialog.close(); // danach startet der Abgleich von selbst
  zeigeMeldung("Angemeldet");
}

// Liegen hier schon Daten, soll niemand sie aus Versehen teilen
async function darfHochladen() {
  const daten = await ladeAlles();
  if (BEREICHE.every((bereich) => daten[bereich].length === 0)) return true;
  return frage(
    "Deine Daten teilen?",
    `Auf diesem Gerät: ${zaehle(daten)}. Das wird samt Fotos in eure gemeinsame Datenbank hochgeladen. Wer dort Zugang hat, kann alles sehen, ändern und löschen.`,
    "Hochladen und teilen", "Abbrechen", false
  );
}

async function setzePasswortZurueck() {
  const { mail } = anmeldeFormular.elements;
  if (!mail.reportValidity()) return;
  try {
    await frageAnmeldedienst("https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode", {
      requestType: "PASSWORD_RESET",
      email: mail.value.trim(),
    });
    setzeAnmeldeHinweis("Gibt es zu dieser Adresse einen Zugang, kommt gleich eine E-Mail. Schau auch im Spam-Ordner nach.");
  } catch (fehler) {
    console.warn("Passwort zurücksetzen:", fehler);
    setzeAnmeldeHinweis(textZumFehler(fehler));
  }
}

async function meldeAb() {
  const offen = (await ladeAlle("ausstehend")).length;
  const sicher = await frage(
    "Abmelden?",
    (offen > 0 ? "Achtung: Deine letzten Änderungen sind noch nicht hochgeladen. " : "") +
      "Die Daten bleiben auf diesem Gerät, werden aber nicht mehr abgeglichen.",
    "Abmelden", "Abbrechen", offen > 0
  );
  if (!sicher) return;

  localStorage.removeItem("sitzung");
  ausweis = undefined;
  await beendeAbgleich();
  zeigeMeldung("Abgemeldet");
}

// ---------- Knöpfe verbinden ----------

document.getElementById("anmelden").addEventListener("click", oeffneAnmeldung);
document.getElementById("abmelden").addEventListener("click", meldeAb);
document.getElementById("anmelde-abbrechen").addEventListener("click", () => anmeldeDialog.close());
document.getElementById("passwort-vergessen").addEventListener("click", setzePasswortZurueck);
anmeldeFormular.addEventListener("submit", meldeAn);
