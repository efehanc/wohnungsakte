// ---------- Offline ----------
// Diese Datei läuft im Hintergrund (ein "Service Worker"). Sie legt eine Kopie der
// App-Dateien auf dem Gerät ab, damit die App auch ohne Internet startet.
// Mit deinen Mängeln und Fotos hat sie nichts zu tun, die liegen in speicher.js.

const ABLAGE = "wohnungsakte-dateien";

// Kommt eine neue Datei zur App dazu, muss sie auch in diese Liste
const DATEIEN = [
  "./",
  "index.html",
  "style.css",
  "speicher.js",
  "app.js",
  "anmeldung.js",
  "abgleich.js",
  "fotos.js",
  "maengel.js",
  "chronik.js",
  "geld.js",
  "miete.js",
  "wg.js",
  "zaehler.js",
  "hochrechnung.js",
  "backup.js",
  "pdf.js",
  "manifest.webmanifest",
  "symbole/symbol.svg",
  "symbole/symbol-180.png",
  "symbole/symbol-192.png",
  "symbole/symbol-512.png",
];

// Beim ersten Besuch: alle Dateien einmal ablegen
self.addEventListener("install", (ereignis) => {
  self.skipWaiting();
  ereignis.waitUntil(
    caches.open(ABLAGE).then((ablage) =>
      ablage.addAll(DATEIEN.map((datei) => new Request(datei, { cache: "no-cache" })))
    )
  );
});

self.addEventListener("activate", (ereignis) => {
  ereignis.waitUntil(self.clients.claim());
});

// Bei jeder Datei: zuerst im Netz nach der neuesten Fassung fragen, sonst die Kopie nehmen
self.addEventListener("fetch", (ereignis) => {
  const { method, url } = ereignis.request;
  if (method !== "GET" || new URL(url).origin !== self.location.origin) return;
  ereignis.respondWith(holeDatei(url));
});

async function holeDatei(url) {
  const ablage = await caches.open(ABLAGE);
  try {
    const antwort = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(4000) });
    if (!antwort.ok) throw new Error(`Antwort ${antwort.status}`);
    await ablage.put(url, antwort.clone());
    return antwort;
  } catch (fehler) {
    const kopie = await ablage.match(url, { ignoreSearch: true });
    if (kopie) return kopie;
    throw fehler;
  }
}
